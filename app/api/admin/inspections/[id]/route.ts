import { NextRequest, NextResponse } from "next/server";
import { denyUnlessAllowed } from "@/lib/siteProjects/http";
import { getInspection, updateInspection, updateInspectionSchema } from "@/lib/inspections/server";
import { inspectionErrorResponse } from "@/lib/inspections/http";

/** GET /api/admin/inspections/:id: one inspection with its full submission (for the report). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = denyUnlessAllowed(req, "SUPER_ADMIN");
  if (denied) return denied;
  try {
    const { id } = await params;
    return NextResponse.json({ inspection: await getInspection(id) });
  } catch (err) {
    return inspectionErrorResponse("GET /api/admin/inspections/:id", err);
  }
}

/** PATCH /api/admin/inspections/:id: Super Admin corrections to the ticket details and, once submitted, the findings. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = denyUnlessAllowed(req, "SUPER_ADMIN");
  if (denied) return denied;
  try {
    const { id } = await params;
    const input = updateInspectionSchema.parse(await req.json());
    return NextResponse.json({ inspection: await updateInspection(id, input) });
  } catch (err) {
    return inspectionErrorResponse("PATCH /api/admin/inspections/:id", err);
  }
}
