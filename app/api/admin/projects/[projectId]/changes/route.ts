import { NextRequest, NextResponse } from "next/server";
import { denyUnlessAllowed, readJson, siteProjectErrorResponse } from "@/lib/siteProjects/http";
import { adminChangeSchema, openChangeRequest } from "@/lib/siteProjects/server";

/** POST /api/admin/projects/:projectId/changes — record a customer's
 *  customisation request; the labour head then prices it. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const denied = denyUnlessAllowed(req, "SUPER_ADMIN");
  if (denied) return denied;
  try {
    const { projectId } = await params;
    return NextResponse.json({ project: await openChangeRequest(projectId, adminChangeSchema.parse(await readJson(req))) });
  } catch (err) {
    return siteProjectErrorResponse("POST /api/admin/projects/:projectId/changes", err);
  }
}
