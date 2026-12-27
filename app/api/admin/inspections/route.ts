import { NextRequest, NextResponse } from "next/server";
import { denyUnlessAllowed, readJson } from "@/lib/siteProjects/http";
import { createInspection, createInspectionSchema, listInspections } from "@/lib/inspections/server";
import { inspectionErrorResponse } from "@/lib/inspections/http";

/** GET /api/admin/inspections: every inspection ticket, newest first. Super Admin only. */
export async function GET(req: NextRequest) {
  const denied = denyUnlessAllowed(req, "SUPER_ADMIN");
  if (denied) return denied;
  try {
    return NextResponse.json({ inspections: await listInspections() });
  } catch (err) {
    return inspectionErrorResponse("GET /api/admin/inspections", err);
  }
}

/** POST /api/admin/inspections: plan a visit and generate its ticket code. */
export async function POST(req: NextRequest) {
  const denied = denyUnlessAllowed(req, "SUPER_ADMIN");
  if (denied) return denied;
  try {
    const input = createInspectionSchema.parse(await readJson(req));
    return NextResponse.json({ inspection: await createInspection(input) }, { status: 201 });
  } catch (err) {
    return inspectionErrorResponse("POST /api/admin/inspections", err);
  }
}
