import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db/client";
import { saveInspectionMedia, UploadValidationError } from "@/lib/storage/local";
import { scoreInspection } from "@/lib/inspections/scoring";
import {
  CHECKLIST_ITEMS,
  READING_FIELDS,
  PHOTO_REQUIRED_ITEMS,
  VOLTAGE_PHOTO_POINT,
  BATTERY_CHECKS,
  INVERTER_CHECKS,
  type BatteryUnit,
  type Recommendation,
  type InverterUnit,
  type ChecklistEntry,
  type InspectionDTO,
  type InspectionMedia,
  type MediaKind,
  type OverallStatus,
  type PublicInspectionDTO,
  type Readings,
} from "@/lib/inspections/checklist";

export class InspectionError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

// Ambiguity-free alphabet (no 0/O/1/I/L) so a code read out over the phone
// or typed on a small screen is hard to get wrong. 10 characters from 31
// symbols is far too many to guess, and the code is the only key to the form.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function generateTicketCode(): string {
  let out = "";
  for (let i = 0; i < 10; i += 1) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `INS-${out}`;
}

export function generateReportToken(): string {
  return randomBytes(18).toString("base64url"); // 24 URL-safe characters, 144 bits
}

/** People paste codes in lower case or with spaces; accept those. */
export function normalizeTicketCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export const createInspectionSchema = z.object({
  customerName: z.string().trim().min(2, "Enter the customer name").max(120),
  siteAddress: z.string().trim().min(5, "Enter the site address").max(300),
  systemSizeKw: z.coerce.number().positive("Enter the system size in kW").max(5000),
  inverterModel: z.string().trim().min(2, "Enter the inverter model").max(120),
  scheduledDate: z.string().min(1, "Choose the scheduled date").refine((v) => !Number.isNaN(Date.parse(v)), "Choose a valid date"),
  installerName: z.string().trim().max(120).optional().or(z.literal("")),
  panelBrand: z.string().trim().max(80).optional().or(z.literal("")),
  panelWattageW: z.coerce.number().int().positive().max(2000).optional().or(z.literal("").transform(() => undefined)),
  panelCount: z.coerce.number().int().positive().max(5000).optional().or(z.literal("").transform(() => undefined)),
});

type Row = Prisma.InspectionGetPayload<object>;

function toDTO(r: Row): InspectionDTO {
  const dto = baseDTO(r);
  // Rating and overall status are always derived from the results, so a change
  // to the scoring rules is reflected in every report, old and new.
  if (dto.status === "COMPLETED" && dto.checklist) {
    const sc = scoreInspection(dto);
    dto.rating = sc.stars;
    dto.overallStatus = sc.status;
  }
  return dto;
}

function baseDTO(r: Row): InspectionDTO {
  return {
    id: r.id,
    ticketCode: r.ticketCode,
    reportToken: r.reportToken,
    status: r.status,
    customerName: r.customerName,
    siteAddress: r.siteAddress,
    systemSizeKw: Number(r.systemSizeKw),
    inverterModel: r.inverterModel,
    scheduledDate: r.scheduledDate.toISOString(),
    installerName: r.installerName,
    panelBrand: r.panelBrand,
    panelWattageW: r.panelWattageW,
    panelCount: r.panelCount,
    checklist: (r.checklist as unknown as ChecklistEntry[] | null) ?? null,
    readings: (r.readings as unknown as Partial<Readings> | null) ?? null,
    rating: r.rating,
    overallStatus: (r.overallStatus as OverallStatus | null) ?? null,
    inspectorName: r.inspectorName,
    notes: r.notes,
    media: (r.media as unknown as InspectionMedia[] | null) ?? null,
    inverters: (r.inverters as unknown as InverterUnit[] | null) ?? null,
    batteries: (r.batteries as unknown as BatteryUnit[] | null) ?? null,
    recommendations: (r.recommendations as unknown as Recommendation[] | null) ?? null,
    completedAt: r.completedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function createInspection(input: z.infer<typeof createInspectionSchema>): Promise<InspectionDTO> {
  const db = await getDb();
  // A clash is astronomically unlikely, but the unique index would reject it,
  // so retry rather than fail the admin's request.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const row = await db.inspection.create({
        data: {
          ticketCode: generateTicketCode(),
          reportToken: generateReportToken(),
          customerName: input.customerName,
          siteAddress: input.siteAddress,
          systemSizeKw: input.systemSizeKw,
          inverterModel: input.inverterModel,
          scheduledDate: new Date(input.scheduledDate),
          installerName: input.installerName || null,
          panelBrand: input.panelBrand || null,
          panelWattageW: input.panelWattageW ?? null,
          panelCount: input.panelCount ?? null,
        },
      });
      return toDTO(row);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "P2002" || attempt === 3) throw err;
    }
  }
  throw new InspectionError("Could not create the ticket. Please try again.");
}

export async function listInspections(): Promise<InspectionDTO[]> {
  const rows = await (await getDb()).inspection.findMany({ orderBy: [{ createdAt: "desc" }], take: 300 });
  return rows.map(toDTO);
}

export async function getInspection(id: string): Promise<InspectionDTO> {
  const row = await (await getDb()).inspection.findUnique({ where: { id } });
  if (!row) throw new InspectionError("Inspection not found.", 404);
  return toDTO(row);
}

/** Public customer report: only a Completed inspection, found by its share token. */
export async function getInspectionByReportToken(token: string): Promise<InspectionDTO | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const row = await (await getDb()).inspection.findUnique({ where: { reportToken: token } });
  return row && row.status === "COMPLETED" ? toDTO(row) : null;
}

export async function getPublicInspection(rawCode: string): Promise<PublicInspectionDTO> {
  const row = await (await getDb()).inspection.findUnique({ where: { ticketCode: normalizeTicketCode(rawCode) } });
  if (!row) throw new InspectionError("We could not find that ticket code. Check it and try again.", 404);
  return {
    ticketCode: row.ticketCode,
    status: row.status,
    customerName: row.customerName,
    siteAddress: row.siteAddress,
    systemSizeKw: Number(row.systemSizeKw),
    inverterModel: row.inverterModel,
    scheduledDate: row.scheduledDate.toISOString(),
    installerName: row.installerName,
    panelBrand: row.panelBrand,
    panelWattageW: row.panelWattageW,
    panelCount: row.panelCount,
  };
}

const READING_KEYS = READING_FIELDS.map((f) => f.key) as [string, ...string[]];

const unitCheckSchema = z.object({
  id: z.string(),
  result: z.enum(["OK", "ISSUE", "NA"]),
  remark: z.string().trim().max(300).default(""),
});
const short = z.string().trim().max(60).default("");

const submitPayloadSchema = z.object({
  inverters: z
    .array(z.object({ label: short, model: short, serial: short, ratedKw: short, outputKw: short, checks: z.array(unitCheckSchema) }))
    .min(1, "Add at least one inverter")
    .max(12, "Too many inverters"),
  // Empty list = the team confirmed there is no battery.
  batteries: z
    .array(z.object({ label: short, model: short, capacityKwh: short, voltageV: short, socPercent: short, tempC: short, checks: z.array(unitCheckSchema) }))
    .max(24, "Too many batteries"),
  checklist: z
    .array(
      z.object({
        id: z.string(),
        result: z.enum(["OK", "ISSUE", "NA"]),
        remark: z.string().trim().max(300).default(""),
      }),
    )
    .length(CHECKLIST_ITEMS.length, "Answer every checklist item"),
  readings: z.partialRecord(z.enum(READING_KEYS), z.string().trim().max(40)).default({}),
  inspectorName: z.string().trim().min(2, "Enter your name").max(80),
  notes: z.string().trim().max(2000).default(""),
  // Each entry points at a file part named by `field` in the same form.
  media: z
    .array(
      z.object({
        kind: z.enum(["walkthrough", "inverter", "dbBox", "defect", "evidence"]),
        // Which check the photo belongs to, for example "site:earthing" or "inv0:screen".
        point: z.string().regex(/^[A-Za-z0-9:_-]{1,40}$/).optional(),
        // Either a file part in this same form (local dev) or a Blob URL the phone already uploaded.
        field: z.string().optional(),
        url: z.string().url().optional(),
        isVideo: z.boolean().optional(),
        caption: z.string().trim().max(160).default(""),
      }),
    )
    .max(80, "Too many files in one go")
    .default([]),
});

/** Parses the multipart form the field page sends: one `payload` JSON part
 *  plus the files it names. Saves the files, then marks the ticket Completed. */
export async function submitInspection(rawCode: string, form: FormData): Promise<void> {
  const db = await getDb();
  const code = normalizeTicketCode(rawCode);
  const existing = await db.inspection.findUnique({ where: { ticketCode: code }, select: { id: true, status: true } });
  if (!existing) throw new InspectionError("We could not find that ticket code.", 404);
  if (existing.status === "COMPLETED") throw new InspectionError("This inspection has already been submitted.", 409);

  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(String(form.get("payload") ?? "{}"));
  } catch {
    throw new InspectionError("The form could not be read. Please try again.");
  }
  const payload = submitPayloadSchema.parse(rawPayload);

  const known = new Set<string>(CHECKLIST_ITEMS.map((i) => i.id));
  const seen = new Set<string>();
  const checklist: ChecklistEntry[] = payload.checklist.map((entry) => {
    if (!known.has(entry.id) || seen.has(entry.id)) throw new InspectionError("The checklist does not match. Reload and try again.");
    seen.add(entry.id);
    const def = CHECKLIST_ITEMS.find((i) => i.id === entry.id)!;
    return { id: def.id, label: def.label, result: entry.result, remark: entry.remark };
  });
  // Keep the report in the checklist's own order whatever order the phone sent.
  checklist.sort((a, b) => CHECKLIST_ITEMS.findIndex((i) => i.id === a.id) - CHECKLIST_ITEMS.findIndex((i) => i.id === b.id));

  // Every unit must answer every one of its checks, exactly once.
  const fixUnit = <T extends { checks: { id: string; result: "OK" | "ISSUE" | "NA"; remark: string }[] }>(
    u: T,
    defs: readonly { id: string }[],
    name: string,
  ): T => {
    const ids = u.checks.map((c) => c.id).sort().join();
    if (ids !== defs.map((d) => d.id).sort().join()) throw new InspectionError(`Answer every check for ${name}.`);
    return { ...u, checks: defs.map((d) => u.checks.find((c) => c.id === d.id)!) };
  };
  const inverters = payload.inverters.map((u, i) => ({ ...fixUnit(u, INVERTER_CHECKS, `inverter ${i + 1}`), label: u.label || `Inverter ${i + 1}` }));
  const batteries = payload.batteries.map((u, i) => ({ ...fixUnit(u, BATTERY_CHECKS, `battery ${i + 1}`), label: u.label || `Battery ${i + 1}` }));

  const media: InspectionMedia[] = [];
  for (const m of payload.media) {
    if (m.url) {
      // Only accept files this ticket's own upload token could have produced.
      const u = new URL(m.url);
      if (u.protocol !== "https:" || !u.hostname.endsWith(".public.blob.vercel-storage.com") || !u.pathname.startsWith(`/inspections/${code}/`)) {
        throw new InspectionError("One of the uploaded files was not accepted. Please upload it again.");
      }
      media.push({ kind: m.kind as MediaKind, point: m.point, url: m.url, caption: m.caption, isVideo: Boolean(m.isVideo) });
      continue;
    }
    if (!m.field) continue;
    const file = form.get(m.field);
    if (!(file instanceof File) || file.size === 0) continue;
    try {
      const saved = await saveInspectionMedia(file, `inspections/${existing.id}`);
      media.push({ kind: m.kind as MediaKind, point: m.point, url: saved.url, caption: m.caption, isVideo: saved.isVideo });
    } catch (err) {
      if (err instanceof UploadValidationError) throw new InspectionError(err.message);
      throw err;
    }
  }

  // Required evidence: the same rule the field form shows, enforced here too.
  const hasPhoto = (point: string) => media.some((m) => m.point === point && !m.isVideo);
  for (const c of checklist) {
    if (PHOTO_REQUIRED_ITEMS.includes(c.id) && c.result !== "NA" && !hasPhoto(`site:${c.id}`)) {
      throw new InspectionError(`Add a photo for: ${c.label}.`);
    }
  }
  if (!hasPhoto(VOLTAGE_PHOTO_POINT)) throw new InspectionError("Add a photo of the voltage reading.");

  // Conditional update so two phones submitting the same ticket can't both win.
  const planned = await db.inspection.findUnique({ where: { id: existing.id }, select: { panelCount: true, panelWattageW: true, systemSizeKw: true } });
  const computed = scoreInspection({
    checklist,
    inverters,
    batteries,
    readings: payload.readings as Partial<Readings>,
    panelCount: planned?.panelCount ?? null,
    panelWattageW: planned?.panelWattageW ?? null,
    systemSizeKw: planned ? Number(planned.systemSizeKw) : undefined,
  });
  const res = await db.inspection.updateMany({
    where: { id: existing.id, status: "PLANNED" },
    data: {
      status: "COMPLETED",
      checklist: checklist as unknown as Prisma.InputJsonValue,
      readings: payload.readings as unknown as Prisma.InputJsonValue,
      rating: computed.stars,
      overallStatus: computed.status,
      inspectorName: payload.inspectorName,
      notes: payload.notes || null,
      media: media as unknown as Prisma.InputJsonValue,
      inverters: inverters as unknown as Prisma.InputJsonValue,
      batteries: batteries as unknown as Prisma.InputJsonValue,
      completedAt: new Date(),
    },
  });
  if (res.count === 0) throw new InspectionError("This inspection has already been submitted.", 409);
}

// ---- Super Admin edit ----

const unitFieldsSchema = z.object({ label: short, model: short, serial: short, ratedKw: short, outputKw: short, checks: z.array(unitCheckSchema) });
const batteryFieldsSchema = z.object({ label: short, model: short, capacityKwh: short, voltageV: short, socPercent: short, tempC: short, checks: z.array(unitCheckSchema) });

/** Everything a Super Admin may correct. Ticket details apply to any ticket; the rest only to a submitted one. */
export const updateInspectionSchema = createInspectionSchema.partial().extend({
  checklist: z.array(unitCheckSchema).optional(),
  inverters: z.array(unitFieldsSchema).min(1, "Keep at least one inverter").max(12).optional(),
  batteries: z.array(batteryFieldsSchema).max(24).optional(),
  readings: z.partialRecord(z.enum(READING_KEYS), z.string().trim().max(40)).optional(),
  inspectorName: z.string().trim().min(2, "Enter the inspector name").max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
  recommendations: z
    .array(z.object({ category: z.enum(["WIRING", "SYSTEM", "SAFETY", "UPGRADE", "OTHER"]), title: z.string().trim().min(2, "Give each recommendation a title").max(120), detail: z.string().trim().max(600).default("") }))
    .max(20, "Too many recommendations")
    .optional(),
  /** Photo URLs to take off the report (the files stay in storage). */
  removeMedia: z.array(z.string()).max(80).optional(),
});

export async function updateInspection(id: string, input: z.infer<typeof updateInspectionSchema>): Promise<InspectionDTO> {
  const db = await getDb();
  const existing = await db.inspection.findUnique({ where: { id } });
  if (!existing) throw new InspectionError("Inspection not found.", 404);
  const completed = existing.status === "COMPLETED";
  const reportFields = [input.checklist, input.inverters, input.batteries, input.readings, input.inspectorName, input.notes, input.removeMedia, input.recommendations];
  if (!completed && reportFields.some((f) => f !== undefined)) throw new InspectionError("This ticket has not been submitted yet, so only its details can be edited.");

  const data: Prisma.InspectionUpdateInput = {};
  if (input.customerName !== undefined) data.customerName = input.customerName;
  if (input.siteAddress !== undefined) data.siteAddress = input.siteAddress;
  if (input.systemSizeKw !== undefined) data.systemSizeKw = input.systemSizeKw;
  if (input.inverterModel !== undefined) data.inverterModel = input.inverterModel;
  if (input.scheduledDate !== undefined) data.scheduledDate = new Date(input.scheduledDate);
  if (input.installerName !== undefined) data.installerName = input.installerName || null;
  if (input.panelBrand !== undefined) data.panelBrand = input.panelBrand || null;
  if ("panelWattageW" in input) data.panelWattageW = input.panelWattageW ?? null;
  if ("panelCount" in input) data.panelCount = input.panelCount ?? null;

  if (completed) {
    const current = baseDTO(existing);
    let checklist = current.checklist ?? [];
    if (input.checklist) {
      const known = new Set<string>(CHECKLIST_ITEMS.map((c) => c.id));
      if (input.checklist.some((c) => !known.has(c.id))) throw new InspectionError("The checklist does not match. Reload and try again.");
      // Reports from before the design checks existed simply do not have those rows until someone answers them.
      checklist = CHECKLIST_ITEMS.flatMap((def) => {
        const e = input.checklist!.find((c) => c.id === def.id) ?? current.checklist?.find((c) => c.id === def.id);
        return e ? [{ id: def.id, label: def.label, result: e.result, remark: e.remark }] : [];
      });
      data.checklist = checklist as unknown as Prisma.InputJsonValue;
    }
    const fix = <T extends { checks: { id: string; result: "OK" | "ISSUE" | "NA"; remark: string }[] }>(u: T, defs: readonly { id: string }[], name: string): T => {
      if (u.checks.map((c) => c.id).sort().join() !== defs.map((d) => d.id).sort().join()) throw new InspectionError(`Answer every check for ${name}.`);
      return { ...u, checks: defs.map((d) => u.checks.find((c) => c.id === d.id)!) };
    };
    const inverters = input.inverters ? input.inverters.map((u, i) => ({ ...fix(u, INVERTER_CHECKS, `inverter ${i + 1}`), label: u.label || `Inverter ${i + 1}` })) : current.inverters ?? [];
    const batteries = input.batteries ? input.batteries.map((u, i) => ({ ...fix(u, BATTERY_CHECKS, `battery ${i + 1}`), label: u.label || `Battery ${i + 1}` })) : current.batteries ?? [];
    if (input.inverters) data.inverters = inverters as unknown as Prisma.InputJsonValue;
    if (input.batteries) data.batteries = batteries as unknown as Prisma.InputJsonValue;
    const readings = (input.readings ?? current.readings ?? {}) as Partial<Readings>;
    if (input.readings) data.readings = readings as unknown as Prisma.InputJsonValue;
    if (input.recommendations) data.recommendations = input.recommendations as unknown as Prisma.InputJsonValue;
    if (input.inspectorName !== undefined) data.inspectorName = input.inspectorName;
    if (input.notes !== undefined) data.notes = input.notes || null;
    if (input.removeMedia?.length) {
      const drop = new Set(input.removeMedia);
      data.media = (current.media ?? []).filter((m) => !drop.has(m.url)) as unknown as Prisma.InputJsonValue;
    }
    // Score and status follow whatever the results now say.
    const sc = scoreInspection({
      checklist,
      inverters,
      batteries,
      readings,
      panelCount: input.panelCount !== undefined || "panelCount" in input ? input.panelCount ?? null : existing.panelCount,
      panelWattageW: input.panelWattageW !== undefined || "panelWattageW" in input ? input.panelWattageW ?? null : existing.panelWattageW,
      systemSizeKw: input.systemSizeKw !== undefined ? input.systemSizeKw : Number(existing.systemSizeKw),
    });
    data.rating = sc.stars;
    data.overallStatus = sc.status;
  }

  const row = await db.inspection.update({ where: { id }, data });
  return toDTO(row);
}
