import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import {
  checkCustomerPaid,
  checkJobMargin,
  computePayoutPKR,
  MIN_JOB_MARGIN_PERCENT,
  PAYMENT_KINDS,
  OPEN_CHANGE_STATUSES,
  roundMoney,
  sumChangeLinesPKR,
  sumLinesPKR,
  type CatalogGroupDTO,
  type ChangeLineKind,
  type CustomerPaymentDTO,
  type LinkableQuoteDTO,
  type ProjectOptionsDTO,
  type SiteProjectDTO,
  type SiteProjectEventType,
  type SiteProjectStatus,
} from "@/lib/siteProjects/types";

/**
 * Site Projects (2026-10-07): the labour-head work-order workflow.
 *
 *   Super Admin creates the project + assigns a labour head -> ASSIGNED
 *   labour head enters the materials and their prices         -> SUBMITTED
 *   Super Admin reviews prices:
 *       approve (sets labour fee)           -> APPROVED
 *       send back with a note               -> REVISION_REQUESTED -> (edit) -> SUBMITTED
 *       edit the lines and counter-offer    -> COUNTER_OFFERED
 *           labour head accepts             -> APPROVED (prices fixed)
 *           labour head declines + note     -> REVISION_REQUESTED -> (edit) -> SUBMITTED
 *       reject / cancel                     -> REJECTED
 *   labour head starts the site             -> IN_PROGRESS
 *   labour head ends it with a report       -> COMPLETED
 *   Super Admin releases the payout         -> PAID
 *
 * The labour head never creates a project or edits its details; they only
 * pick the project assigned to them and enter materials. Details can be
 * corrected by the Super Admin until the project is approved.
 *
 * Public-schema client only (getDb): the prices here are the labour head's
 * own proposed purchase prices, never Solar Pixel's vendor cost or margin,
 * so it never needs (and never gets) the admin client. Every transition is a
 * conditional `updateMany` on the expected current status, so two
 * simultaneous taps/clicks can't both win.
 */

/** Thrown for expected business-rule failures; routes map it to a response. */
export class SiteProjectError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

const SUPER_ADMIN_LABEL = "Super Admin";

/** Statuses before the Super Admin has approved the prices: details are
 *  still correctable and the project can still be cancelled. */
const PRE_APPROVAL: SiteProjectStatus[] = ["ASSIGNED", "SUBMITTED", "REVISION_REQUESTED", "COUNTER_OFFERED"];

// ============================================================================
// Validation
// ============================================================================

const materialInputSchema = z.object({
  itemGroup: z.string().trim().min(1).max(40).nullish(),
  itemCode: z.string().trim().min(1).max(80).nullish(),
  name: z.string().trim().min(1, "Every material needs a name").max(120),
  unit: z.string().trim().min(1, "Every material needs a unit").max(20),
  quantity: z.coerce.number().positive("Quantity must be more than 0").max(1_000_000),
  unitPricePKR: z.coerce.number().positive("Price must be more than 0").max(100_000_000),
});

/** What the Super Admin enters when creating (or correcting) a project. */
export const projectDetailsSchema = z.object({
  labourHeadId: z.string().min(1, "Choose the labour head for this project"),
  quoteId: z.string().min(1).nullish(),
  clientName: z.string().trim().min(1, "Client name is required").max(120),
  siteAddress: z.string().trim().min(1, "Site address is required").max(300),
  city: z.string().trim().min(1, "City is required").max(80),
  systemSizeKw: z.coerce.number().positive().max(5000).nullish(),
  plannedStartDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid start date")
    .nullish(),
  crewSize: z.coerce.number().int().min(1).max(500).nullish(),
  estimatedDays: z.coerce.number().int().min(1).max(730).nullish(),
  scopeNotes: z.string().trim().max(4000).nullish(),
});
export type ProjectDetailsInput = z.infer<typeof projectDetailsSchema>;

/** What the labour head submits: only the materials and their prices. */
export const materialsInputSchema = z.object({
  materials: z.array(materialInputSchema).min(1, "Add at least one material").max(100),
  /** The labour head's own service fee, part of their quotation. */
  labourFeePKR: z.coerce.number().min(0, "Service fee can't be negative").max(100_000_000).default(0),
});
export type MaterialInput = z.infer<typeof materialInputSchema>;

export const reviewInputSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("APPROVE"),
    labourFeePKR: z.coerce.number().min(0, "Labour fee can't be negative").max(100_000_000),
    note: z.string().trim().max(1000).nullish(),
    /** The Super Admin chose to go ahead although the margin check failed. */
    confirmLowMargin: z.boolean().optional(),
    materials: z
      .array(
        z.object({
          id: z.string().min(1),
          approvedQuantity: z.coerce.number().min(0).max(1_000_000),
          approvedUnitPricePKR: z.coerce.number().min(0).max(100_000_000),
        }),
      )
      .min(1),
  }),
  z.object({
    decision: z.literal("COUNTER_OFFER"),
    labourFeePKR: z.coerce.number().min(0, "Labour fee can't be negative").max(100_000_000),
    note: z.string().trim().max(1000).nullish(),
    confirmLowMargin: z.boolean().optional(),
    materials: z
      .array(
        z.object({
          id: z.string().min(1),
          approvedQuantity: z.coerce.number().min(0).max(1_000_000),
          approvedUnitPricePKR: z.coerce.number().min(0).max(100_000_000),
        }),
      )
      .min(1),
  }),
  z.object({ decision: z.literal("REQUEST_REVISION"), note: z.string().trim().min(1, "Tell them what to change").max(1000) }),
  z.object({ decision: z.literal("REJECT"), note: z.string().trim().min(1, "Give a reason").max(1000) }),
]);
export type ReviewInput = z.infer<typeof reviewInputSchema>;

export const offerResponseSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("ACCEPT") }),
  z.object({ decision: z.literal("DECLINE"), note: z.string().trim().min(1, "Tell us what you want changed").max(1000) }),
]);
export type OfferResponseInput = z.infer<typeof offerResponseSchema>;

export const customerPriceSchema = z.object({
  /** Null clears it. */
  customerPricePKR: z.coerce.number().positive("Enter a price more than 0").max(1_000_000_000).nullable(),
});

export const completeInputSchema = z.object({
  completionNotes: z.string().trim().min(1, "Add a short completion report").max(4000),
});

export const paidInputSchema = z.object({
  paymentReference: z.string().trim().max(120).nullish(),
  /** The Super Admin chose to pay out although the customer hasn't paid in full. */
  confirmUnpaid: z.boolean().optional(),
});

export const customerPaymentSchema = z.object({
  kind: z.enum(PAYMENT_KINDS as [string, ...string[]]),
  amountPKR: z.coerce.number().positive("Enter an amount more than 0").max(1_000_000_000),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date"),
  reference: z.string().trim().max(120).nullish(),
  note: z.string().trim().max(500).nullish(),
});
export type CustomerPaymentInput = z.infer<typeof customerPaymentSchema>;

// ============================================================================
// Mapping
// ============================================================================

const projectInclude = {
  labourHead: { select: { id: true, name: true } },
  quote: { select: { id: true, quoteNumber: true } },
  materials: { orderBy: { sortOrder: "asc" } },
  events: { orderBy: { createdAt: "asc" } },
  changes: { orderBy: { number: "asc" }, include: { lines: { orderBy: { sortOrder: "asc" } } } },
} satisfies Prisma.SiteProjectInclude;

type ProjectRow = Prisma.SiteProjectGetPayload<{ include: typeof projectInclude }>;

const num = (d: Prisma.Decimal | null): number | null => (d === null ? null : d.toNumber());
const iso = (d: Date | null): string | null => (d === null ? null : d.toISOString());

/** Admin-only figures. Never passed for the labour head, so neither the
 *  customer price nor the customer quotation ever reaches them. */
interface AdminExtras {
  quotedBosPKR: number | null;
  payments: CustomerPaymentDTO[];
}

/** What the customer has paid: cancelled entries don't count. */
const sumPaid = (payments: { amountPKR: number; voided: boolean }[]) =>
  roundMoney(payments.filter((p) => !p.voided).reduce((sum, p) => sum + p.amountPKR, 0));

function toDTO(row: ProjectRow, admin?: AdminExtras): SiteProjectDTO {
  const materials = row.materials.map((m) => ({
    id: m.id,
    itemGroup: m.itemGroup,
    itemCode: m.itemCode,
    name: m.name,
    unit: m.unit,
    quantity: m.quantity.toNumber(),
    proposedUnitPricePKR: m.proposedUnitPricePKR.toNumber(),
    approvedQuantity: num(m.approvedQuantity),
    approvedUnitPricePKR: num(m.approvedUnitPricePKR),
  }));
  const changes = row.changes.map((c) => {
    const lines = c.lines.map((l) => ({
      id: l.id,
      kind: l.kind as ChangeLineKind,
      itemGroup: l.itemGroup,
      itemCode: l.itemCode,
      name: l.name,
      unit: l.unit,
      quantity: l.quantity.toNumber(),
      proposedUnitPricePKR: l.proposedUnitPricePKR.toNumber(),
      approvedQuantity: num(l.approvedQuantity),
      approvedUnitPricePKR: num(l.approvedUnitPricePKR),
    }));
    return {
      id: c.id,
      number: c.number,
      status: c.status,
      description: c.description,
      requestedBy: c.requestedBy as "ADMIN" | "LABOUR_HEAD",
      requestedByLabel: c.requestedByLabel,
      lines,
      proposedLabourFeePKR: c.proposedLabourFeePKR.toNumber(),
      proposedMaterialsDeltaPKR: sumChangeLinesPKR(
        lines.map((l) => ({ kind: l.kind, quantity: l.quantity, unitPricePKR: l.proposedUnitPricePKR })),
      ),
      reviewNote: c.reviewNote,
      labourFeePKR: num(c.labourFeePKR),
      approvedMaterialsDeltaPKR: num(c.approvedMaterialsDeltaPKR),
      payoutDeltaPKR: num(c.payoutDeltaPKR),
      customerExtraPKR: admin ? num(c.customerExtraPKR) : null,
      customerAgreed: c.customerAgreed,
      createdAt: c.createdAt.toISOString(),
      submittedAt: iso(c.submittedAt),
      reviewedAt: iso(c.reviewedAt),
    };
  });
  const approvedChangesPKR = roundMoney(changes.reduce((sum, c) => sum + (c.status === "APPROVED" ? (c.payoutDeltaPKR ?? 0) : 0), 0));
  return {
    id: row.id,
    projectNumber: row.projectNumber,
    status: row.status,
    labourHead: row.labourHead,
    quote: row.quote,
    clientName: row.clientName,
    siteAddress: row.siteAddress,
    city: row.city,
    systemSizeKw: num(row.systemSizeKw),
    plannedStartDate: row.plannedStartDate ? row.plannedStartDate.toISOString().slice(0, 10) : null,
    crewSize: row.crewSize,
    estimatedDays: row.estimatedDays,
    scopeNotes: row.scopeNotes,
    materials,
    proposedMaterialsTotalPKR: sumLinesPKR(materials.map((m) => ({ quantity: m.quantity, unitPricePKR: m.proposedUnitPricePKR }))),
    proposedLabourFeePKR: row.proposedLabourFeePKR.toNumber(),
    quotedBosPKR: admin ? admin.quotedBosPKR : null,
    customerPricePKR: admin ? num(row.customerPricePKR) : null,
    customerPayments: admin ? admin.payments : [],
    customerPaidPKR: admin ? sumPaid(admin.payments) : null,
    reviewNote: row.reviewNote,
    reviewedAt: iso(row.reviewedAt),
    labourFeePKR: num(row.labourFeePKR),
    approvedMaterialsTotalPKR: num(row.approvedMaterialsTotalPKR),
    payoutPKR: num(row.payoutPKR),
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
    completionNotes: row.completionNotes,
    paidAt: iso(row.paidAt),
    paymentReference: row.paymentReference,
    createdAt: row.createdAt.toISOString(),
    submittedAt: iso(row.submittedAt),
    events: row.events.map((e) => ({
      id: e.id,
      type: e.type,
      actorLabel: e.actorLabel,
      note: e.note,
      createdAt: e.createdAt.toISOString(),
    })),
    changes,
    originalPayoutPKR: row.payoutPKR === null ? null : roundMoney(row.payoutPKR.toNumber() - approvedChangesPKR),
  };
}

/** Everything the customer quotation charges except panels, inverters and
 *  batteries (cabling and protection, structure, installation, site works),
 *  read from the breakdown saved with the quote. */
function quotedBosFromSnapshot(snapshot: Prisma.JsonValue | null): number | null {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null;
  const b = snapshot as Record<string, unknown>;
  const n = (k: string) => (typeof b[k] === "number" ? (b[k] as number) : 0);
  const total = n("cablingAndProtectionPKR") + n("structurePKR") + n("installationPKR") + n("siteWorksPKR");
  return total > 0 ? roundMoney(total) : null;
}

function generateProjectNumber(): string {
  return `SITE-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function toMaterialCreate(input: MaterialInput[]) {
  return input.map((m, i) => ({
    sortOrder: i,
    itemGroup: m.itemGroup ?? null,
    itemCode: m.itemCode ?? null,
    name: m.name,
    unit: m.unit,
    quantity: m.quantity,
    proposedUnitPricePKR: m.unitPricePKR,
  }));
}

/** The detail columns shared by create and edit (labour head and quote are
 *  handled separately since they have their own rules). */
function toDetailFields(input: ProjectDetailsInput) {
  return {
    clientName: input.clientName,
    siteAddress: input.siteAddress,
    city: input.city,
    systemSizeKw: input.systemSizeKw ?? null,
    plannedStartDate: input.plannedStartDate ? new Date(`${input.plannedStartDate}T00:00:00.000Z`) : null,
    crewSize: input.crewSize ?? null,
    estimatedDays: input.estimatedDays ?? null,
    scopeNotes: input.scopeNotes || null,
  };
}

/** The admin's extra figures for a set of projects: the customer
 *  quotation's non-equipment lines, read from the quote's saved breakdown. */
async function adminExtrasFor(rows: ProjectRow[]): Promise<Map<string, AdminExtras>> {
  const prisma = await getDb();
  const quoteIds = rows.map((r) => r.quoteId).filter((id): id is string => id !== null);
  const quotes = quoteIds.length
    ? await prisma.quote.findMany({ where: { id: { in: quoteIds } }, select: { id: true, breakdownSnapshot: true } })
    : [];
  const bosByQuote = new Map(quotes.map((q) => [q.id, quotedBosFromSnapshot(q.breakdownSnapshot)]));

  const paymentRows = rows.length
    ? await prisma.customerPayment.findMany({
        where: { projectId: { in: rows.map((r) => r.id) } },
        orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }],
      })
    : [];
  const paymentsByProject = new Map<string, CustomerPaymentDTO[]>();
  for (const p of paymentRows) {
    const list = paymentsByProject.get(p.projectId) ?? [];
    list.push({
      id: p.id,
      kind: p.kind as CustomerPaymentDTO["kind"],
      amountPKR: p.amountPKR.toNumber(),
      receivedOn: p.receivedOn.toISOString().slice(0, 10),
      reference: p.reference,
      note: p.note,
      voided: p.voidedAt !== null,
    });
    paymentsByProject.set(p.projectId, list);
  }

  return new Map(
    rows.map((r) => [
      r.id,
      {
        quotedBosPKR: r.quoteId ? (bosByQuote.get(r.quoteId) ?? null) : null,
        payments: paymentsByProject.get(r.id) ?? [],
      },
    ]),
  );
}

/** `asAdmin` attaches the admin-only figures; the labour head's calls leave it
 *  off so they can never carry the customer price or quotation. */
async function fetchProject(projectId: string, asAdmin = false): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  const row = await prisma.siteProject.findUnique({ where: { id: projectId }, include: projectInclude });
  if (!row) throw new SiteProjectError("Project not found.", 404);
  return toDTO(row, asAdmin ? (await adminExtrasFor([row])).get(row.id) : undefined);
}

/** Why a conditional transition matched nothing: wrong owner / missing
 *  (404, deliberately indistinguishable so ids can't be probed) vs. wrong
 *  current status (409 naming the status). */
async function throwNotActionable(
  tx: Prisma.TransactionClient,
  projectId: string,
  engineerId: string | null,
  verb: string,
): Promise<never> {
  const row = await tx.siteProject.findFirst({
    where: engineerId ? { id: projectId, labourHeadId: engineerId } : { id: projectId },
    select: { status: true },
  });
  if (!row) throw new SiteProjectError("Project not found.", 404);
  throw new SiteProjectError(`This project can't ${verb} right now (status: ${row.status}).`, 409);
}

// ============================================================================
// Shared lookups
// ============================================================================

async function findActiveLabourHead(id: string): Promise<{ id: string; name: string } | null> {
  const prisma = await getDb();
  return prisma.user.findFirst({
    where: { id, role: "FIELD_ENGINEER", isActive: true },
    select: { id: true, name: true },
  });
}

/** Quotes a site project can be linked to: approved/dispatched, and not
 *  already tied to a live project (one site project per customer quote; a
 *  rejected one doesn't count). `exceptProjectId` lets an edit keep its own
 *  current link. */
async function assertQuoteLinkable(quoteId: string, exceptProjectId?: string): Promise<void> {
  const prisma = await getDb();
  const quote = await prisma.quote.findUnique({
    where: { id: quoteId },
    select: {
      status: true,
      siteProjects: {
        where: { status: { not: "REJECTED" }, ...(exceptProjectId ? { id: { not: exceptProjectId } } : {}) },
        select: { id: true },
      },
    },
  });
  if (!quote) throw new SiteProjectError("That quote wasn't found.", 404);
  if (quote.status !== "CHECKER_APPROVED" && quote.status !== "DISPATCHED") {
    throw new SiteProjectError("Only an approved quote can be linked to a site project.", 409);
  }
  if (quote.siteProjects.length > 0) throw new SiteProjectError("That quote already has a site project.", 409);
}

// ============================================================================
// Super Admin side
// ============================================================================

/** What the admin's New project form offers: active labour heads and the
 *  quotes that can still be linked. */
export async function getProjectOptions(): Promise<ProjectOptionsDTO> {
  const prisma = await getDb();
  const [labourHeads, quotes] = await Promise.all([
    prisma.user.findMany({
      where: { role: "FIELD_ENGINEER", isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.quote.findMany({
      where: {
        status: { in: ["CHECKER_APPROVED", "DISPATCHED"] },
        siteProjects: { none: { status: { not: "REJECTED" } } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: {
        id: true,
        quoteNumber: true,
        estimatedSystemSizeKw: true,
        finalSystemSizeKw: true,
        serviceType: true,
        lead: { select: { fullName: true, city: true, address: true } },
      },
    }),
  ]);
  const linkable: LinkableQuoteDTO[] = quotes.map((q) => ({
    id: q.id,
    quoteNumber: q.quoteNumber,
    clientName: q.lead.fullName,
    city: q.lead.city,
    address: q.lead.address,
    systemKw: (q.finalSystemSizeKw ?? q.estimatedSystemSizeKw).toNumber(),
    serviceType: q.serviceType,
  }));
  return { labourHeads, quotes: linkable };
}

export async function listProjectsForAdmin(): Promise<SiteProjectDTO[]> {
  const prisma = await getDb();
  const rows = await prisma.siteProject.findMany({
    include: projectInclude,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const extras = await adminExtrasFor(rows);
  return rows.map((r) => toDTO(r, extras.get(r.id)));
}

/** Create a project and assign it to a labour head; they then only need to
 *  enter its materials. */
export async function createProject(input: ProjectDetailsInput): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  const labourHead = await findActiveLabourHead(input.labourHeadId);
  if (!labourHead) throw new SiteProjectError("That labour head isn't valid or is deactivated.");
  if (input.quoteId) await assertQuoteLinkable(input.quoteId);

  const created = await prisma.siteProject.create({
    data: {
      projectNumber: generateProjectNumber(),
      quoteId: input.quoteId ?? null,
      labourHeadId: labourHead.id,
      status: "ASSIGNED",
      ...toDetailFields(input),
      events: { create: { type: "CREATED", actorLabel: SUPER_ADMIN_LABEL, note: `Assigned to ${labourHead.name}` } },
    },
    include: projectInclude,
  });
  return toDTO(created, (await adminExtrasFor([created])).get(created.id));
}

/** Correct a project's details. Allowed until the prices are approved; the
 *  labour head and the quote link can only change while no materials have
 *  been entered yet. */
export async function updateProjectDetails(projectId: string, input: ProjectDetailsInput): Promise<SiteProjectDTO> {
  const prisma = await getDb();

  const current = await prisma.siteProject.findUnique({
    where: { id: projectId },
    select: { status: true, labourHeadId: true, quoteId: true },
  });
  if (!current) throw new SiteProjectError("Project not found.", 404);
  if (!PRE_APPROVAL.includes(current.status)) {
    throw new SiteProjectError("Details can only be edited before the prices are approved.", 409);
  }

  const newQuoteId = input.quoteId ?? null;
  const reassigned = input.labourHeadId !== current.labourHeadId || newQuoteId !== current.quoteId;
  if (reassigned && current.status !== "ASSIGNED") {
    throw new SiteProjectError("The labour head and quote can't be changed once materials have been entered.", 409);
  }
  if (input.labourHeadId !== current.labourHeadId && !(await findActiveLabourHead(input.labourHeadId))) {
    throw new SiteProjectError("That labour head isn't valid or is deactivated.");
  }
  if (newQuoteId && newQuoteId !== current.quoteId) await assertQuoteLinkable(newQuoteId, projectId);

  const moved = await prisma.siteProject.updateMany({
    where: { id: projectId, status: current.status },
    data: { labourHeadId: input.labourHeadId, quoteId: newQuoteId, ...toDetailFields(input) },
  });
  if (moved.count === 0) throw new SiteProjectError("This project just changed. Reload and try again.", 409);
  return fetchProject(projectId, true);
}

const rupees = (n: number) => `Rs ${n.toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
const joinNotes = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ") || null;

/** Before a payout is committed (approving, or sending an offer the labour head
 *  can accept), check the job still makes money. A failed check stops the
 *  action unless the Super Admin confirmed it; a confirmed one is written into
 *  the project's history. Returns the history note, or null when all is well. */
async function enforceMargin(
  tx: Prisma.TransactionClient,
  projectId: string,
  payoutPKR: number,
  confirmed: boolean,
): Promise<string | null> {
  const row = await tx.siteProject.findUnique({ where: { id: projectId }, select: { customerPricePKR: true } });
  const check = checkJobMargin(row ? num(row.customerPricePKR) : null, payoutPKR);
  if (check.level === "OK") return null;

  const cost = rupees(payoutPKR);
  const detail =
    check.level === "NO_PRICE"
      ? { stop: "No customer price is set, so the margin can't be checked.", note: "Margin check skipped: no customer price set" }
      : check.level === "LOSS"
        ? {
            stop: `This job loses ${rupees(Math.abs(check.marginPKR ?? 0))}: the customer pays ${rupees(num(row?.customerPricePKR ?? null) ?? 0)} and the labour head costs ${cost}.`,
            note: `Accepted a loss of ${rupees(Math.abs(check.marginPKR ?? 0))}`,
          }
        : {
            stop: `The margin is ${check.marginPercent}%, below the ${MIN_JOB_MARGIN_PERCENT}% minimum.`,
            note: `Accepted a ${check.marginPercent}% margin (minimum ${MIN_JOB_MARGIN_PERCENT}%)`,
          };
  if (!confirmed) throw new SiteProjectError(`${detail.stop} Confirm to go ahead anyway.`, 409);
  return detail.note;
}

export async function reviewProject(projectId: string, input: ReviewInput): Promise<SiteProjectDTO> {
  const prisma = await getDb();

  await prisma.$transaction(async (tx) => {
    if (input.decision === "APPROVE") {
      const lines = await tx.siteProjectMaterial.findMany({ where: { projectId }, select: { id: true } });
      const submitted = new Map(input.materials.map((m) => [m.id, m]));
      // The review must cover exactly the project's own lines, so a stale
      // or tampered payload can't leave a line unpriced or price a stranger.
      if (lines.length !== submitted.size || lines.some((l) => !submitted.has(l.id))) {
        throw new SiteProjectError("The material list changed. Reload and review again.", 409);
      }
      const approvedTotal = sumLinesPKR(
        input.materials.map((m) => ({ quantity: m.approvedQuantity, unitPricePKR: m.approvedUnitPricePKR })),
      );
      const labourFee = roundMoney(input.labourFeePKR);
      const payout = computePayoutPKR(approvedTotal, labourFee);
      if (payout <= 0) throw new SiteProjectError("The payout can't be zero. Approve at least one material or add a labour fee.");
      const marginNote = await enforceMargin(tx, projectId, payout, input.confirmLowMargin === true);

      const moved = await tx.siteProject.updateMany({
        where: { id: projectId, status: "SUBMITTED" },
        data: {
          status: "APPROVED",
          reviewedAt: new Date(),
          reviewNote: null,
          labourFeePKR: labourFee,
          approvedMaterialsTotalPKR: approvedTotal,
          payoutPKR: payout,
        },
      });
      if (moved.count === 0) await throwNotActionable(tx, projectId, null, "be approved");
      for (const m of input.materials) {
        await tx.siteProjectMaterial.update({
          where: { id: m.id },
          data: { approvedQuantity: m.approvedQuantity, approvedUnitPricePKR: m.approvedUnitPricePKR },
        });
      }
      await tx.siteProjectEvent.create({
        data: { projectId, type: "APPROVED", actorLabel: SUPER_ADMIN_LABEL, note: joinNotes(input.note, marginNote) },
      });
      return;
    }

    if (input.decision === "COUNTER_OFFER") {
      const lines = await tx.siteProjectMaterial.findMany({ where: { projectId }, select: { id: true } });
      const submitted = new Map(input.materials.map((m) => [m.id, m]));
      if (lines.length !== submitted.size || lines.some((l) => !submitted.has(l.id))) {
        throw new SiteProjectError("The material list changed. Reload and review again.", 409);
      }
      const offerTotal = sumLinesPKR(
        input.materials.map((m) => ({ quantity: m.approvedQuantity, unitPricePKR: m.approvedUnitPricePKR })),
      );
      const labourFee = roundMoney(input.labourFeePKR);
      const offerPayout = computePayoutPKR(offerTotal, labourFee);
      if (offerPayout <= 0) {
        throw new SiteProjectError("The offer can't be zero. Keep at least one material or add a service fee.");
      }
      // The labour head can accept this offer on their own, which fixes the
      // payout, so it has to pass the same margin check as an approval.
      const marginNote = await enforceMargin(tx, projectId, offerPayout, input.confirmLowMargin === true);
      // Not frozen yet: payout stays null until the labour head accepts.
      const moved = await tx.siteProject.updateMany({
        where: { id: projectId, status: { in: ["SUBMITTED", "COUNTER_OFFERED"] } },
        data: {
          status: "COUNTER_OFFERED",
          reviewedAt: new Date(),
          reviewNote: input.note || null,
          labourFeePKR: labourFee,
          approvedMaterialsTotalPKR: offerTotal,
          payoutPKR: null,
        },
      });
      if (moved.count === 0) await throwNotActionable(tx, projectId, null, "take a counter-offer");
      for (const m of input.materials) {
        await tx.siteProjectMaterial.update({
          where: { id: m.id },
          data: { approvedQuantity: m.approvedQuantity, approvedUnitPricePKR: m.approvedUnitPricePKR },
        });
      }
      await tx.siteProjectEvent.create({
        data: { projectId, type: "COUNTER_OFFERED", actorLabel: SUPER_ADMIN_LABEL, note: joinNotes(input.note, marginNote) },
      });
      return;
    }

    // Asking for changes only makes sense once materials are submitted; a
    // project can be rejected/cancelled at any point before approval.
    const fromStatuses: SiteProjectStatus[] = input.decision === "REJECT" ? PRE_APPROVAL : ["SUBMITTED"];
    const toStatus = input.decision === "REJECT" ? "REJECTED" : "REVISION_REQUESTED";
    const eventType: SiteProjectEventType = input.decision === "REJECT" ? "REJECTED" : "REVISION_REQUESTED";
    const moved = await tx.siteProject.updateMany({
      where: { id: projectId, status: { in: fromStatuses } },
      data: { status: toStatus, reviewedAt: new Date(), reviewNote: input.note },
    });
    if (moved.count === 0) await throwNotActionable(tx, projectId, null, input.decision === "REJECT" ? "be cancelled" : "be sent back");
    await tx.siteProjectEvent.create({
      data: { projectId, type: eventType, actorLabel: SUPER_ADMIN_LABEL, note: input.note },
    });
  });
  return fetchProject(projectId, true);
}

/** Set (or clear) what the customer is charged for this job. Allowed at any
 *  stage: it is the Super Admin's own figure, not part of the negotiation. */
export async function setCustomerPrice(projectId: string, customerPricePKR: number | null): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  const moved = await prisma.siteProject.updateMany({
    where: { id: projectId },
    data: { customerPricePKR: customerPricePKR === null ? null : roundMoney(customerPricePKR) },
  });
  if (moved.count === 0) throw new SiteProjectError("Project not found.", 404);
  return fetchProject(projectId, true);
}

export async function markPaid(
  projectId: string,
  paymentReference: string | null | undefined,
  confirmUnpaid = false,
): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  await prisma.$transaction(async (tx) => {
    // Paying the labour head while the customer still owes money is risky:
    // stop and ask unless the Super Admin has confirmed it, and record it if so.
    const [row, paidAgg] = await Promise.all([
      tx.siteProject.findUnique({ where: { id: projectId }, select: { customerPricePKR: true } }),
      tx.customerPayment.aggregate({ where: { projectId, voidedAt: null }, _sum: { amountPKR: true } }),
    ]);
    const paid = roundMoney(paidAgg._sum.amountPKR?.toNumber() ?? 0);
    const check = checkCustomerPaid(row ? num(row.customerPricePKR) : null, paid);
    let unpaidNote: string | null = null;
    if (check.level !== "OK") {
      const stop =
        check.level === "NO_PRICE"
          ? "No customer price is set, so the customer's payments can't be checked."
          : `The customer has paid ${rupees(check.paidPKR)} of ${rupees(check.owedPKR ?? 0)} (${rupees(check.outstandingPKR ?? 0)} still to come).`;
      if (!confirmUnpaid) throw new SiteProjectError(`${stop} Confirm to pay the labour head anyway.`, 409);
      unpaidNote =
        check.level === "NO_PRICE"
          ? "Paid out without a customer price to check"
          : `Paid out while the customer still owed ${rupees(check.outstandingPKR ?? 0)}`;
    }

    const moved = await tx.siteProject.updateMany({
      where: { id: projectId, status: "COMPLETED" },
      data: { status: "PAID", paidAt: new Date(), paymentReference: paymentReference || null },
    });
    if (moved.count === 0) await throwNotActionable(tx, projectId, null, "be marked paid");
    await tx.siteProjectEvent.create({
      data: { projectId, type: "PAID", actorLabel: SUPER_ADMIN_LABEL, note: joinNotes(paymentReference, unpaidNote) },
    });
  });
  return fetchProject(projectId, true);
}

/** Record money received from the customer for this project. */
export async function addCustomerPayment(projectId: string, input: CustomerPaymentInput): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  const project = await prisma.siteProject.findUnique({ where: { id: projectId }, select: { status: true } });
  if (!project) throw new SiteProjectError("Project not found.", 404);
  if (project.status === "REJECTED") throw new SiteProjectError("This project was cancelled, so payments can't be added.", 409);
  await prisma.customerPayment.create({
    data: {
      projectId,
      kind: input.kind,
      amountPKR: roundMoney(input.amountPKR),
      receivedOn: new Date(`${input.receivedOn}T00:00:00.000Z`),
      reference: input.reference || null,
      note: input.note || null,
    },
  });
  return fetchProject(projectId, true);
}

/** Cancel a payment entered by mistake. It stays on record but stops counting. */
export async function voidCustomerPayment(projectId: string, paymentId: string): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  const done = await prisma.customerPayment.updateMany({
    where: { id: paymentId, projectId, voidedAt: null },
    data: { voidedAt: new Date() },
  });
  if (done.count === 0) throw new SiteProjectError("That payment wasn't found or is already cancelled.", 404);
  return fetchProject(projectId, true);
}

// ============================================================================
// Labour head (Field Engineer account) side
// ============================================================================

/** The labour head is just a real, active Field Engineer account — the
 *  shared maker token can't prove which one is calling, so every labour-head
 *  function below re-checks the supplied id against the DB and scopes every
 *  read/write to it. */
async function assertLabourHead(engineerId: string): Promise<void> {
  if (!(await findActiveLabourHead(engineerId))) {
    throw new SiteProjectError("That labour head account isn't valid or is deactivated.", 403);
  }
}

async function labourHeadName(engineerId: string): Promise<string> {
  const prisma = await getDb();
  const u = await prisma.user.findUnique({ where: { id: engineerId }, select: { name: true } });
  return u?.name ?? "Labour head";
}

export async function listProjectsForLabourHead(engineerId: string): Promise<SiteProjectDTO[]> {
  await assertLabourHead(engineerId);
  const prisma = await getDb();
  const rows = await prisma.siteProject.findMany({
    where: { labourHeadId: engineerId },
    include: projectInclude,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((r) => toDTO(r));
}

/** Enter (or, after the Super Admin asked for changes, correct) the
 *  materials and prices, and send them for approval. */
export async function submitMaterials(
  engineerId: string,
  projectId: string,
  materials: MaterialInput[],
  labourFeePKR: number,
): Promise<SiteProjectDTO> {
  await assertLabourHead(engineerId);
  const prisma = await getDb();
  const actorLabel = await labourHeadName(engineerId);

  await prisma.$transaction(async (tx) => {
    const current = await tx.siteProject.findFirst({
      where: { id: projectId, labourHeadId: engineerId },
      select: { status: true },
    });
    if (!current) throw new SiteProjectError("Project not found.", 404);
    if (current.status !== "ASSIGNED" && current.status !== "REVISION_REQUESTED") {
      throw new SiteProjectError(`Materials can't be changed right now (status: ${current.status}).`, 409);
    }

    const moved = await tx.siteProject.updateMany({
      where: { id: projectId, labourHeadId: engineerId, status: current.status },
      data: {
        status: "SUBMITTED",
        submittedAt: new Date(),
        reviewNote: null,
        reviewedAt: null,
        proposedLabourFeePKR: roundMoney(labourFeePKR),
        labourFeePKR: null,
        approvedMaterialsTotalPKR: null,
      },
    });
    if (moved.count === 0) await throwNotActionable(tx, projectId, engineerId, "take materials");

    await tx.siteProjectMaterial.deleteMany({ where: { projectId } });
    await tx.siteProjectMaterial.createMany({ data: toMaterialCreate(materials).map((m) => ({ ...m, projectId })) });
    await tx.siteProjectEvent.create({
      data: { projectId, type: current.status === "ASSIGNED" ? "SUBMITTED" : "RESUBMITTED", actorLabel },
    });
  });
  return fetchProject(projectId);
}

/** The labour head's answer to a counter-offer: accepting fixes the prices
 *  (the payout is frozen from the offered lines + fee); declining sends it
 *  back to them to edit and resubmit, with their note on the timeline. */
export async function respondToOffer(engineerId: string, projectId: string, input: OfferResponseInput): Promise<SiteProjectDTO> {
  await assertLabourHead(engineerId);
  const prisma = await getDb();
  const actorLabel = await labourHeadName(engineerId);

  await prisma.$transaction(async (tx) => {
    if (input.decision === "DECLINE") {
      const moved = await tx.siteProject.updateMany({
        where: { id: projectId, labourHeadId: engineerId, status: "COUNTER_OFFERED" },
        data: { status: "REVISION_REQUESTED", reviewNote: input.note },
      });
      if (moved.count === 0) await throwNotActionable(tx, projectId, engineerId, "decline the offer");
      await tx.siteProjectEvent.create({ data: { projectId, type: "DECLINED", actorLabel, note: input.note } });
      return;
    }

    const row = await tx.siteProject.findFirst({
      where: { id: projectId, labourHeadId: engineerId, status: "COUNTER_OFFERED" },
      select: { labourFeePKR: true, approvedMaterialsTotalPKR: true },
    });
    if (!row || row.labourFeePKR === null || row.approvedMaterialsTotalPKR === null) {
      return throwNotActionable(tx, projectId, engineerId, "accept the offer");
    }
    const payout = computePayoutPKR(row.approvedMaterialsTotalPKR.toNumber(), row.labourFeePKR.toNumber());
    const moved = await tx.siteProject.updateMany({
      where: { id: projectId, labourHeadId: engineerId, status: "COUNTER_OFFERED" },
      data: { status: "APPROVED", reviewNote: null, payoutPKR: payout },
    });
    if (moved.count === 0) await throwNotActionable(tx, projectId, engineerId, "accept the offer");
    await tx.siteProjectEvent.create({ data: { projectId, type: "ACCEPTED", actorLabel } });
  });
  return fetchProject(projectId);
}

export async function startSite(engineerId: string, projectId: string): Promise<SiteProjectDTO> {
  await assertLabourHead(engineerId);
  const prisma = await getDb();
  const actorLabel = await labourHeadName(engineerId);

  await prisma.$transaction(async (tx) => {
    const moved = await tx.siteProject.updateMany({
      where: { id: projectId, labourHeadId: engineerId, status: "APPROVED" },
      data: { status: "IN_PROGRESS", startedAt: new Date() },
    });
    if (moved.count === 0) await throwNotActionable(tx, projectId, engineerId, "start");
    await tx.siteProjectEvent.create({ data: { projectId, type: "STARTED", actorLabel } });
  });
  return fetchProject(projectId);
}

export async function endSite(engineerId: string, projectId: string, completionNotes: string): Promise<SiteProjectDTO> {
  await assertLabourHead(engineerId);
  const prisma = await getDb();
  const actorLabel = await labourHeadName(engineerId);

  await prisma.$transaction(async (tx) => {
    const open = await tx.siteProjectChange.count({
      where: { projectId, project: { labourHeadId: engineerId }, status: { in: OPEN_CHANGE_STATUSES } },
    });
    if (open > 0) {
      throw new SiteProjectError("A customer change request is still open on this project. Get it approved or rejected before ending the site.", 409);
    }
    const moved = await tx.siteProject.updateMany({
      where: { id: projectId, labourHeadId: engineerId, status: "IN_PROGRESS" },
      data: { status: "COMPLETED", completedAt: new Date(), completionNotes },
    });
    if (moved.count === 0) await throwNotActionable(tx, projectId, engineerId, "end");
    await tx.siteProjectEvent.create({ data: { projectId, type: "COMPLETED", actorLabel, note: completionNotes } });
  });
  return fetchProject(projectId);
}

// ============================================================================
// Change requests: a customer customisation on an already approved project.
// The original approved quotation is never edited. A change is its own
// maker-checker round (labour head prices it, Super Admin approves it) and an
// approved change adds its value to the frozen payout in the same transaction.
// ============================================================================

const changeLineSchema = z.object({
  kind: z.enum(["ADD", "REMOVE"]),
  itemGroup: z.string().trim().min(1).max(40).nullish(),
  itemCode: z.string().trim().min(1).max(80).nullish(),
  name: z.string().trim().min(1, "Every item needs a name").max(120),
  unit: z.string().trim().min(1, "Every item needs a unit").max(20),
  quantity: z.coerce.number().positive("Quantity must be more than 0").max(1_000_000),
  unitPricePKR: z.coerce.number().positive("Price must be more than 0").max(100_000_000),
});

const changeItemsSchema = z.object({
  lines: z.array(changeLineSchema).max(100),
  /** The labour head's own extra service fee for this change. */
  labourFeePKR: z.coerce.number().min(0, "Service fee can't be negative").max(100_000_000).default(0),
});
export type ChangeItemsInput = z.infer<typeof changeItemsSchema>;

/** Labour head raises a change straight from site. */
export const raiseChangeSchema = changeItemsSchema.extend({
  description: z.string().trim().min(3, "Describe what the customer wants").max(2000),
});
export type RaiseChangeInput = z.infer<typeof raiseChangeSchema>;

/** Super Admin opens a change: only the customer's request, no prices yet. */
export const adminChangeSchema = z.object({
  description: z.string().trim().min(3, "Describe what the customer wants").max(2000),
  /** Items the Super Admin already knows. When given, the change goes straight
   *  to review; otherwise the labour head is asked to enter them. */
  lines: z.array(changeLineSchema).max(100).default([]),
  labourFeePKR: z.coerce.number().min(0, "Service fee can't be negative").max(100_000_000).default(0),
});
export type AdminChangeInput = z.infer<typeof adminChangeSchema>;

export const changeItemsInputSchema = changeItemsSchema.refine((v) => v.lines.length > 0, {
  message: "Add at least one item",
  path: ["lines"],
});

const reviewLineSchema = z.object({
  id: z.string().min(1),
  approvedQuantity: z.coerce.number().min(0).max(1_000_000),
  approvedUnitPricePKR: z.coerce.number().min(0).max(100_000_000),
});

export const changeReviewSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("APPROVE"),
    lines: z.array(reviewLineSchema).max(100),
    labourFeePKR: z.coerce.number().min(0, "Labour fee can't be negative").max(100_000_000),
    /** Lines the Super Admin adds while reviewing (priced as entered). */
    newLines: z.array(changeLineSchema).max(100).default([]),
    /** What the customer pays extra; may be 0 when the change is free. */
    customerExtraPKR: z.coerce.number().min(0, "Customer price can't be negative").max(1_000_000_000),
    /** The Super Admin confirms the customer agreed to the change and its price. */
    customerAgreed: z.literal(true, { message: "Confirm the customer has agreed to this change first" }),
    note: z.string().trim().max(1000).nullish(),
  }),
  z.object({ decision: z.literal("REVISION"), note: z.string().trim().min(1, "Tell the labour head what to change").max(1000) }),
  z.object({ decision: z.literal("REJECT"), note: z.string().trim().min(1, "Give a reason for the rejection").max(1000) }),
]);
export type ChangeReviewInput = z.infer<typeof changeReviewSchema>;

function toChangeLineCreate(lines: ChangeItemsInput["lines"]) {
  return lines.map((l, i) => ({
    sortOrder: i,
    kind: l.kind,
    itemGroup: l.itemGroup ?? null,
    itemCode: l.itemCode ?? null,
    name: l.name,
    unit: l.unit,
    quantity: l.quantity,
    proposedUnitPricePKR: l.unitPricePKR,
  }));
}

/** A change can only be raised on a project that is approved (or running) and
 *  not yet finished. */
const CHANGE_ALLOWED_STATUSES: SiteProjectStatus[] = ["APPROVED", "IN_PROGRESS"];

/** Next change number for a project, inside the caller's transaction. The
 *  (projectId, number) unique index turns a rare simultaneous double-raise
 *  into a clean 409 instead of two "Change 3" rows. */
async function nextChangeNumber(tx: Prisma.TransactionClient, projectId: string): Promise<number> {
  const last = await tx.siteProjectChange.aggregate({ where: { projectId }, _max: { number: true } });
  return (last._max.number ?? 0) + 1;
}

async function assertChangeAllowed(tx: Prisma.TransactionClient, projectId: string, engineerId: string | null): Promise<void> {
  const row = await tx.siteProject.findFirst({
    where: engineerId ? { id: projectId, labourHeadId: engineerId } : { id: projectId },
    select: { status: true },
  });
  if (!row) throw new SiteProjectError("Project not found.", 404);
  if (!CHANGE_ALLOWED_STATUSES.includes(row.status)) {
    throw new SiteProjectError(
      `Changes can only be raised while the project is approved or in progress (status: ${row.status}). After completion, make a new project.`,
      409,
    );
  }
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/** Super Admin records the customer's request; the labour head then prices it. */
export async function openChangeRequest(projectId: string, input: AdminChangeInput): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  const withItems = input.lines.length > 0;
  try {
    await prisma.$transaction(async (tx) => {
      await assertChangeAllowed(tx, projectId, null);
      const number = await nextChangeNumber(tx, projectId);
      await tx.siteProjectChange.create({
        data: {
          projectId,
          number,
          status: withItems ? "SUBMITTED" : "REQUESTED",
          description: input.description,
          requestedBy: "ADMIN",
          requestedByLabel: SUPER_ADMIN_LABEL,
          proposedLabourFeePKR: roundMoney(input.labourFeePKR),
          submittedAt: withItems ? new Date() : null,
          lines: withItems ? { create: toChangeLineCreate(input.lines) } : undefined,
        },
      });
      await tx.siteProjectEvent.create({
        data: {
          projectId,
          type: "CHANGE_REQUESTED",
          actorLabel: SUPER_ADMIN_LABEL,
          note: `Change ${number}: ${input.description}${withItems ? " (items entered by the Super Admin)" : ""}`,
        },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new SiteProjectError("Another change was just raised. Reload and try again.", 409);
    throw err;
  }
  return fetchProject(projectId, true);
}

/** Labour head raises a change from site, with its items, for approval. */
export async function raiseChangeAsLabourHead(engineerId: string, projectId: string, input: RaiseChangeInput): Promise<SiteProjectDTO> {
  await assertLabourHead(engineerId);
  if (input.lines.length === 0) throw new SiteProjectError("Add at least one item");
  const prisma = await getDb();
  const actorLabel = await labourHeadName(engineerId);
  try {
    await prisma.$transaction(async (tx) => {
      await assertChangeAllowed(tx, projectId, engineerId);
      const number = await nextChangeNumber(tx, projectId);
      await tx.siteProjectChange.create({
        data: {
          projectId,
          number,
          status: "SUBMITTED",
          description: input.description,
          requestedBy: "LABOUR_HEAD",
          requestedByLabel: actorLabel,
          proposedLabourFeePKR: roundMoney(input.labourFeePKR),
          submittedAt: new Date(),
          lines: { create: toChangeLineCreate(input.lines) },
        },
      });
      await tx.siteProjectEvent.create({
        data: { projectId, type: "CHANGE_SUBMITTED", actorLabel, note: `Change ${number}: ${input.description}` },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new SiteProjectError("Another change was just raised. Reload and try again.", 409);
    throw err;
  }
  return fetchProject(projectId);
}

/** Labour head enters (or, after the Super Admin sent it back, corrects) the
 *  items and prices of a change and sends it for approval. */
export async function submitChangeItems(
  engineerId: string,
  projectId: string,
  changeId: string,
  input: ChangeItemsInput,
): Promise<SiteProjectDTO> {
  await assertLabourHead(engineerId);
  if (input.lines.length === 0) throw new SiteProjectError("Add at least one item");
  const prisma = await getDb();
  const actorLabel = await labourHeadName(engineerId);
  await prisma.$transaction(async (tx) => {
    const current = await tx.siteProjectChange.findFirst({
      where: { id: changeId, projectId, project: { labourHeadId: engineerId } },
      select: { status: true, number: true },
    });
    if (!current) throw new SiteProjectError("Change not found.", 404);
    if (current.status !== "REQUESTED" && current.status !== "REVISION_REQUESTED") {
      throw new SiteProjectError(`This change can't take items right now (status: ${current.status}).`, 409);
    }
    const moved = await tx.siteProjectChange.updateMany({
      where: { id: changeId, status: current.status },
      data: { status: "SUBMITTED", submittedAt: new Date(), reviewNote: null, proposedLabourFeePKR: roundMoney(input.labourFeePKR) },
    });
    if (moved.count === 0) throw new SiteProjectError("This change was just updated. Reload and try again.", 409);
    await tx.siteProjectChangeLine.deleteMany({ where: { changeId } });
    await tx.siteProjectChangeLine.createMany({ data: toChangeLineCreate(input.lines).map((l) => ({ ...l, changeId })) });
    await tx.siteProjectEvent.create({
      data: { projectId, type: "CHANGE_SUBMITTED", actorLabel, note: `Change ${current.number}` },
    });
  });
  return fetchProject(projectId);
}

/** Super Admin decides a submitted change. Approval adds the change's value
 *  to the frozen payout (and the customer's extra to the customer price) in
 *  the same transaction, so the totals can never disagree with the changes. */
export async function reviewChange(projectId: string, changeId: string, input: ChangeReviewInput): Promise<SiteProjectDTO> {
  const prisma = await getDb();
  await prisma.$transaction(async (tx) => {
    const change = await tx.siteProjectChange.findFirst({
      where: { id: changeId, projectId },
      select: { status: true, number: true, lines: { select: { id: true, kind: true } } },
    });
    if (!change) throw new SiteProjectError("Change not found.", 404);
    if (change.status !== "SUBMITTED") {
      throw new SiteProjectError(`This change can't be reviewed right now (status: ${change.status}).`, 409);
    }

    if (input.decision === "REVISION" || input.decision === "REJECT") {
      const revision = input.decision === "REVISION";
      const moved = await tx.siteProjectChange.updateMany({
        where: { id: changeId, status: "SUBMITTED" },
        data: { status: revision ? "REVISION_REQUESTED" : "REJECTED", reviewNote: input.note, reviewedAt: new Date() },
      });
      if (moved.count === 0) throw new SiteProjectError("This change was just updated. Reload and try again.", 409);
      await tx.siteProjectEvent.create({
        data: {
          projectId,
          type: revision ? "CHANGE_REVISION_REQUESTED" : "CHANGE_REJECTED",
          actorLabel: SUPER_ADMIN_LABEL,
          note: `Change ${change.number}: ${input.note}`,
        },
      });
      return;
    }

    const project = await tx.siteProject.findUnique({
      where: { id: projectId },
      select: { status: true, payoutPKR: true, customerPricePKR: true },
    });
    if (!project) throw new SiteProjectError("Project not found.", 404);
    if (!CHANGE_ALLOWED_STATUSES.includes(project.status) || project.payoutPKR === null) {
      throw new SiteProjectError(`This project can't take a change right now (status: ${project.status}).`, 409);
    }
    const submitted = new Map(input.lines.map((l) => [l.id, l]));
    if (change.lines.length !== submitted.size || change.lines.some((l) => !submitted.has(l.id))) {
      throw new SiteProjectError("The item list changed. Reload and review again.", 409);
    }
    const materialsDelta = sumChangeLinesPKR([
      ...change.lines.map((l) => {
        const a = submitted.get(l.id)!;
        return { kind: l.kind as ChangeLineKind, quantity: a.approvedQuantity, unitPricePKR: a.approvedUnitPricePKR };
      }),
      ...input.newLines.map((l) => ({ kind: l.kind, quantity: l.quantity, unitPricePKR: l.unitPricePKR })),
    ]);
    const labourFee = roundMoney(input.labourFeePKR);
    const payoutDelta = roundMoney(materialsDelta + labourFee);
    const newPayout = roundMoney(project.payoutPKR.toNumber() + payoutDelta);
    if (newPayout <= 0) throw new SiteProjectError("This change would take the payout to zero or below.");

    const moved = await tx.siteProjectChange.updateMany({
      where: { id: changeId, status: "SUBMITTED" },
      data: {
        status: "APPROVED",
        reviewedAt: new Date(),
        reviewNote: input.note || null,
        labourFeePKR: labourFee,
        approvedMaterialsDeltaPKR: materialsDelta,
        payoutDeltaPKR: payoutDelta,
        customerExtraPKR: roundMoney(input.customerExtraPKR),
        customerAgreed: true,
      },
    });
    if (moved.count === 0) throw new SiteProjectError("This change was just updated. Reload and try again.", 409);
    for (const l of input.lines) {
      await tx.siteProjectChangeLine.update({
        where: { id: l.id },
        data: { approvedQuantity: l.approvedQuantity, approvedUnitPricePKR: l.approvedUnitPricePKR },
      });
    }
    if (input.newLines.length > 0) {
      const start = change.lines.length;
      await tx.siteProjectChangeLine.createMany({
        data: toChangeLineCreate(input.newLines).map((l, i) => ({
          ...l,
          sortOrder: start + i,
          changeId,
          approvedQuantity: l.quantity,
          approvedUnitPricePKR: l.proposedUnitPricePKR,
        })),
      });
    }
    await tx.siteProject.update({
      where: { id: projectId },
      data: {
        payoutPKR: newPayout,
        // Only add to a customer price that was already set: an extra on its
        // own would be taken for the whole job's price.
        ...(input.customerExtraPKR > 0 && project.customerPricePKR !== null
          ? { customerPricePKR: roundMoney(project.customerPricePKR.toNumber() + input.customerExtraPKR) }
          : {}),
      },
    });
    await tx.siteProjectEvent.create({
      data: {
        projectId,
        type: "CHANGE_APPROVED",
        actorLabel: SUPER_ADMIN_LABEL,
        note: joinNotes(
          `Change ${change.number}: payout ${payoutDelta >= 0 ? "+" : "-"}${rupees(Math.abs(payoutDelta))}`,
          input.newLines.length > 0 ? `${input.newLines.length} line(s) added by the Super Admin` : null,
          input.note,
        ),
      },
    });
  });
  return fetchProject(projectId, true);
}

// ============================================================================
// Item catalog for the labour head's quotation picker
// ============================================================================

/** Groups the labour head can pick from, in display order. Panels, inverters,
 *  batteries and EV chargers are deliberately absent: Solar Pixel supplies those. */
const PICKER_GROUPS: { group: string; label: string; defaultUnit: string }[] = [
  { group: "DC_CABLE", label: "DC cabling", defaultUnit: "m" },
  { group: "AC_CABLE", label: "AC cabling", defaultUnit: "m" },
  { group: "BREAKERS", label: "Protection and breakers", defaultUnit: "set" },
  { group: "MOUNTING_STRUCTURE", label: "Mounting structure", defaultUnit: "set" },
  { group: "LABOR", label: "Installation and labour", defaultUnit: "job" },
];

/** Site works are priced from flat admin rates, not catalog rows, so they are
 *  listed here by name. */
const SITE_WORKS_GROUP: CatalogGroupDTO = {
  group: "SITE_WORKS",
  label: "Site works",
  defaultUnit: "pcs",
  items: [
    { code: "CIVIL_BLOCK", label: "Civil blocks" },
    { code: "EARTHING_BORE", label: "Earthing and boring" },
    { code: "LIGHTNING_ARRESTOR", label: "Lightning arrestor" },
  ],
};

/** Names only, never a price: the picker shows the same items as the admin
 *  pricing catalog, and the labour head types their own rate for each. */
export async function getItemCatalog(): Promise<CatalogGroupDTO[]> {
  const prisma = await getDb();
  const options = await prisma.equipmentOption.findMany({
    where: {
      isActive: true,
      isOtherOption: false,
      componentType: { in: PICKER_GROUPS.map((g) => g.group) as never[] },
    },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { componentType: true, code: true, label: true },
  });
  const groups: CatalogGroupDTO[] = PICKER_GROUPS.map((g) => {
    const seen = new Set<string>();
    const items = options
      .filter((o) => o.componentType === g.group && !seen.has(o.code) && seen.add(o.code))
      .map((o) => ({ code: o.code, label: o.label }));
    return { ...g, items };
  }).filter((g) => g.items.length > 0);
  return [...groups, SITE_WORKS_GROUP];
}
