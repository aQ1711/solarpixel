import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { denyUnlessAllowed, readJson, siteProjectErrorResponse } from "@/lib/siteProjects/http";
import { raiseChangeAsLabourHead, raiseChangeSchema } from "@/lib/siteProjects/server";

/** POST /api/maker/projects/:projectId/changes — the labour head raises a
 *  customer customisation from site, with its items, for the Super Admin to
 *  approve. Only while the project is approved or in progress. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const denied = denyUnlessAllowed(req, "MAKER");
  if (denied) return denied;
  try {
    const { projectId } = await params;
    const { engineerId, ...input } = raiseChangeSchema
      .extend({ engineerId: z.string().min(1, "Choose who you are first") })
      .parse(await readJson(req));
    return NextResponse.json({ project: await raiseChangeAsLabourHead(engineerId, projectId, input) });
  } catch (err) {
    return siteProjectErrorResponse("POST /api/maker/projects/:projectId/changes", err);
  }
}
