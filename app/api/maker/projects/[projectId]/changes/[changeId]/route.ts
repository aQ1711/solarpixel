import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { denyUnlessAllowed, readJson, siteProjectErrorResponse } from "@/lib/siteProjects/http";
import { changeItemsInputSchema, submitChangeItems } from "@/lib/siteProjects/server";

/** PUT /api/maker/projects/:projectId/changes/:changeId — enter (or correct,
 *  after the Super Admin sent it back) the items and prices of a change. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ projectId: string; changeId: string }> }) {
  const denied = denyUnlessAllowed(req, "MAKER");
  if (denied) return denied;
  try {
    const { projectId, changeId } = await params;
    const { engineerId, ...input } = changeItemsInputSchema
      .and(z.object({ engineerId: z.string().min(1, "Choose who you are first") }))
      .parse(await readJson(req));
    return NextResponse.json({ project: await submitChangeItems(engineerId, projectId, changeId, input) });
  } catch (err) {
    return siteProjectErrorResponse("PUT /api/maker/projects/:projectId/changes/:changeId", err);
  }
}
