import { NextRequest, NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getDb } from "@/lib/db/client";
import { normalizeTicketCode } from "@/lib/inspections/server";
import { inspectionErrorResponse } from "@/lib/inspections/http";

// Direct-to-storage uploads: the phone sends photos and videos straight to
// Vercel Blob, so they never pass through a serverless function (which
// rejects bodies over about 4.5MB). This route only hands out short-lived
// upload tokens, and only for a ticket that exists and is still Planned.

const MAX_BYTES = 100 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/heic", "video/mp4", "video/quicktime", "video/webm"];

/** GET: is Blob configured here? Lets the field page fall back to a plain upload on localhost. */
export async function GET() {
  return NextResponse.json({ enabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN) });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "File storage is not configured." }, { status: 501 });
  }
  try {
    const { code: rawCode } = await params;
    const code = normalizeTicketCode(rawCode);
    const body = (await req.json()) as HandleUploadBody;
    const result = await handleUpload({
      request: req,
      body,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(`inspections/${code}/`) || pathname.includes("..")) {
          throw new Error("Upload path does not match this ticket.");
        }
        const ticket = await (await getDb()).inspection.findUnique({ where: { ticketCode: code }, select: { status: true } });
        if (!ticket || ticket.status !== "PLANNED") throw new Error("This ticket cannot accept uploads.");
        return { allowedContentTypes: ALLOWED, maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    return inspectionErrorResponse("POST /api/inspect/:code/upload", err);
  }
}
