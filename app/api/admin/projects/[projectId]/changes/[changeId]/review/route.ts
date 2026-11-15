import { NextRequest, NextResponse } from "next/server";
import { denyUnlessAllowed, readJson, siteProjectErrorResponse } from "@/lib/siteProjects/http";
import { changeReviewSchema, reviewChange } from "@/lib/siteProjects/server";

/** POST /api/admin/projects/:projectId/changes/:changeId/review — approve
 *  (with approved items, extra fee and the customer's extra price), send back
 *  with a note, or reject. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ projectId: string; changeId: string }> }) {
  const denied = denyUnlessAllowed(req, "SUPER_ADMIN");
  if (denied) return denied;
  try {
    const { projectId, changeId } = await params;
    const input = changeReviewSchema.parse(await readJson(req));
    return NextResponse.json({ project: await reviewChange(projectId, changeId, input) });
  } catch (err) {
    return siteProjectErrorResponse("POST /api/admin/projects/:projectId/changes/:changeId/review", err);
  }
}
