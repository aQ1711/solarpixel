import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db/client";
import { saveInspectionMedia, UploadValidationError } from "@/lib/storage/local";
import {
  CHECKLIST_ITEMS,
  READING_FIELDS,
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
});

type Row = Prisma.InspectionGetPayload<object>;

function toDTO(r: Row): InspectionDTO {
  return {
    id: r.id,
    ticketCode: r.ticketCode,
    status: r.status,
    customerName: r.customerName,
    siteAddress: r.siteAddress,
    systemSizeKw: Number(r.systemSizeKw),
    inverterModel: r.inverterModel,
    scheduledDate: r.scheduledDate.toISOString(),
    installerName: r.installerName,
    checklist: (r.checklist as unknown as ChecklistEntry[] | null) ?? null,
    readings: (r.readings as unknown as Partial<Readings> | null) ?? null,
    rating: r.rating,
    overallStatus: (r.overallStatus as OverallStatus | null) ?? null,
    inspectorName: r.inspectorName,
    notes: r.notes,
    media: (r.media as unknown as InspectionMedia[] | null) ?? null,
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
          customerName: input.customerName,
          siteAddress: input.siteAddress,
          systemSizeKw: input.systemSizeKw,
          inverterModel: input.inverterModel,
          scheduledDate: new Date(input.scheduledDate),
          installerName: input.installerName || null,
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
  };
}

const READING_KEYS = READING_FIELDS.map((f) => f.key) as [string, ...string[]];

const submitPayloadSchema = z.object({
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
  rating: z.coerce.number().int().min(1, "Give an overall star rating").max(5),
  overallStatus: z.enum(["SAFE", "MINOR", "CRITICAL"], { message: "Choose the overall status" }),
  inspectorName: z.string().trim().min(2, "Enter your name").max(80),
  notes: z.string().trim().max(2000).default(""),
  // Each entry points at a file part named by `field` in the same form.
  media: z
    .array(
      z.object({
        kind: z.enum(["walkthrough", "inverter", "dbBox", "defect"]),
        // Either a file part in this same form (local dev) or a Blob URL the phone already uploaded.
        field: z.string().optional(),
        url: z.string().url().optional(),
        isVideo: z.boolean().optional(),
        caption: z.string().trim().max(160).default(""),
      }),
    )
    .max(40, "Too many files in one go")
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

  const media: InspectionMedia[] = [];
  for (const m of payload.media) {
    if (m.url) {
      // Only accept files this ticket's own upload token could have produced.
      const u = new URL(m.url);
      if (u.protocol !== "https:" || !u.hostname.endsWith(".public.blob.vercel-storage.com") || !u.pathname.startsWith(`/inspections/${code}/`)) {
        throw new InspectionError("One of the uploaded files was not accepted. Please upload it again.");
      }
      media.push({ kind: m.kind as MediaKind, url: m.url, caption: m.caption, isVideo: Boolean(m.isVideo) });
      continue;
    }
    if (!m.field) continue;
    const file = form.get(m.field);
    if (!(file instanceof File) || file.size === 0) continue;
    try {
      const saved = await saveInspectionMedia(file, `inspections/${existing.id}`);
      media.push({ kind: m.kind as MediaKind, url: saved.url, caption: m.caption, isVideo: saved.isVideo });
    } catch (err) {
      if (err instanceof UploadValidationError) throw new InspectionError(err.message);
      throw err;
    }
  }

  // Conditional update so two phones submitting the same ticket can't both win.
  const res = await db.inspection.updateMany({
    where: { id: existing.id, status: "PLANNED" },
    data: {
      status: "COMPLETED",
      checklist: checklist as unknown as Prisma.InputJsonValue,
      readings: payload.readings as unknown as Prisma.InputJsonValue,
      rating: payload.rating,
      overallStatus: payload.overallStatus,
      inspectorName: payload.inspectorName,
      notes: payload.notes || null,
      media: media as unknown as Prisma.InputJsonValue,
      completedAt: new Date(),
    },
  });
  if (res.count === 0) throw new InspectionError("This inspection has already been submitted.", 409);
}
