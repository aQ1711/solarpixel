import { NextRequest, NextResponse } from "next/server";
import { getPublicInspection, submitInspection } from "@/lib/inspections/server";
import { inspectionErrorResponse } from "@/lib/inspections/http";

// The ticket code itself is the key for the field team: no login, so the
// link can be sent on WhatsApp. It only ever exposes the planned visit
// details, never other tickets or any pricing.

/** GET /api/inspect/:code: the planned visit for this ticket. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    return NextResponse.json({ inspection: await getPublicInspection(code) });
  } catch (err) {
    return inspectionErrorResponse("GET /api/inspect/:code", err);
  }
}

/** POST /api/inspect/:code: the finished form (multipart), marks the ticket Completed. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const form = await req.formData();
    await submitInspection(code, form);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return inspectionErrorResponse("POST /api/inspect/:code", err);
  }
}
