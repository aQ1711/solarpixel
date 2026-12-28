import { ImageResponse } from "next/og";
import { getInspectionByReportToken } from "@/lib/inspections/server";
import { scoreInspection } from "@/lib/inspections/scoring";
import { OVERALL_STATUS_LABEL } from "@/lib/inspections/checklist";

/**
 * The shareable "inspection ticket" picture: GET /report/:token/card (PNG).
 * Landscape 1200x630 so it is also exactly what WhatsApp and other apps show
 * as the link preview when the report link is pasted into a chat. It mirrors
 * the report: dark header with the ticket code, big score coloured by status,
 * the same fact chips and score bars, and up to four of the report's photos.
 * Public, but only reachable with the unguessable report token and only for a
 * Completed inspection.
 */

const INK = "#0F172A";
const MUTED = "#64748B";
const NAVY = "#456990";
const TEAL = "#1F9B78";
const CORAL = "#D9484E";
const GOLD = "#B9770E";

function trim(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1).trim()}...` : text;
}

/** Fetch an image once and inline it, so one slow or missing photo cannot break the whole card. */
async function inline(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!/^image\/(png|jpe?g)/.test(type)) return null; // the renderer cannot draw webp or gif
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 1_500_000) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getInspectionByReportToken(token);
  if (!data) return new Response("Report not found", { status: 404 });

  const score = scoreInspection(data);
  const tone = data.overallStatus === "CRITICAL" ? CORAL : data.overallStatus === "MINOR" ? GOLD : data.overallStatus === "SAFE" ? TEAL : MUTED;
  const defects = score.items.filter((i) => i.result === "ISSUE");
  const date = new Date(data.completedAt ?? data.scheduledDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const inv = data.inverters?.length ?? 0;
  const bat = data.batteries?.length ?? 0;
  const panels = [data.panelCount ? `${data.panelCount} x` : "", data.panelWattageW ? `${data.panelWattageW} W` : ""].filter(Boolean).join(" ");

  // Photos: failed checks first, then the rest, the same order the report uses.
  const media = (data.media ?? []).filter((m) => !m.isVideo && m.point);
  const failedPoints = new Set(defects.map((d) => d.key));
  const ordered = [...media.filter((m) => failedPoints.has(m.point as string)), ...media.filter((m) => !failedPoints.has(m.point as string))];
  const picks = (await Promise.all(ordered.slice(0, 4).map((m) => inline(new URL(m.url, req.url).toString())))).filter((u): u is string => Boolean(u));
  const logo = await inline(new URL("/icon.png", req.url).toString());

  const chip = (label: string, value: string) => (
    <div style={{ display: "flex", flexDirection: "column", padding: "10px 16px", borderRadius: 12, background: "#F1F5F9", marginRight: 12 }}>
      <div style={{ display: "flex", fontSize: 16, color: MUTED }}>{label}</div>
      <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: INK, marginTop: 2 }}>{value}</div>
    </div>
  );

  const bars = score.categories.filter((c) => c.score !== null);

  const image = new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#FFFFFF", fontFamily: "sans-serif" }}>
        {/* Header band */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 92, padding: "0 44px", background: INK }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} width={52} height={52} style={{ borderRadius: 12, marginRight: 16 }} alt="" />
            ) : (
              <div style={{ display: "flex", width: 52, height: 52, borderRadius: 12, background: "#E07A47", marginRight: 16 }} />
            )}
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: "#FFFFFF" }}>Solar Pixel</div>
              <div style={{ display: "flex", fontSize: 16, color: "#94A3B8" }}>(Pvt) Ltd.</div>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: "#FFFFFF" }}>Inspection Report</div>
            <div style={{ display: "flex", fontSize: 18, color: "#94A3B8", marginTop: 2 }}>{data.ticketCode}</div>
          </div>
        </div>

        {/* Body */}
        <div style={{ display: "flex", flex: 1, padding: "30px 44px 26px 44px" }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between", paddingRight: 36 }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 48, fontWeight: 700, color: INK, lineHeight: 1.1 }}>{trim(data.customerName, 26)}</div>
              <div style={{ display: "flex", fontSize: 24, color: MUTED, marginTop: 8 }}>{trim(data.siteAddress, 46)}</div>
              <div style={{ display: "flex", fontSize: 20, color: MUTED, marginTop: 4 }}>{date}</div>
            </div>

            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <div style={{ display: "flex", fontSize: 150, fontWeight: 700, color: tone, lineHeight: 0.9 }}>{score.overall ?? "NA"}</div>
              <div style={{ display: "flex", flexDirection: "column", marginLeft: 18, paddingBottom: 8 }}>
                <div style={{ display: "flex", fontSize: 22, color: MUTED }}>out of 100</div>
                <div style={{ display: "flex", fontSize: 38, fontWeight: 700, color: tone }}>{data.overallStatus ? OVERALL_STATUS_LABEL[data.overallStatus] : score.grade}</div>
              </div>
            </div>

            <div style={{ display: "flex" }}>
              {chip("System", `${data.systemSizeKw} kW`)}
              {panels ? chip("Panels", panels) : null}
              {chip("Inverters", String(inv || 1))}
              {chip("Batteries", bat === 0 ? "None" : String(bat))}
            </div>
          </div>

          {/* Right: the report's photos, or the score bars when there are none */}
          <div style={{ display: "flex", flexDirection: "column", width: 400, justifyContent: "flex-start" }}>
            {picks.length > 0 ? (
              <div style={{ display: "flex", flexWrap: "wrap", width: 400 }}>
                {picks.map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} width={picks.length === 1 ? 400 : 193} height={picks.length === 1 ? 400 : 196} style={{ objectFit: "cover", borderRadius: 12, marginRight: i % 2 === 0 && picks.length > 1 ? 14 : 0, marginBottom: 14 }} alt="" />
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", paddingTop: 6 }}>
                {bars.map((c) => {
                  const v = c.score as number;
                  const col = v >= 70 ? TEAL : v >= 50 ? GOLD : CORAL;
                  return (
                    <div key={c.id} style={{ display: "flex", flexDirection: "column", marginBottom: 16 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 20, color: INK }}>
                        <div style={{ display: "flex" }}>{c.label}</div>
                        <div style={{ display: "flex", fontWeight: 700 }}>{v}</div>
                      </div>
                      <div style={{ display: "flex", height: 10, borderRadius: 5, background: "#E2E8F0", marginTop: 6 }}>
                        <div style={{ display: "flex", width: `${v}%`, height: 10, borderRadius: 5, background: col }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer strip */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 56, padding: "0 44px", borderTop: `2px solid ${NAVY}33`, fontSize: 20 }}>
          <div style={{ display: "flex", fontWeight: 700, color: defects.length ? CORAL : TEAL }}>
            {defects.length === 0 ? "No defects found" : `${defects.length} ${defects.length === 1 ? "issue" : "issues"} found`}
          </div>
          <div style={{ display: "flex", color: MUTED }}>www.solarpixel.pk</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
  image.headers.set("Cache-Control", "public, max-age=300, s-maxage=300");
  return image;
}
