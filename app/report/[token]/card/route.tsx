import { ImageResponse } from "next/og";
import { getInspectionByReportToken } from "@/lib/inspections/server";
import { scoreInspection, type EarthStatus } from "@/lib/inspections/scoring";
import { OVERALL_STATUS_LABEL } from "@/lib/inspections/checklist";

/**
 * The shareable "inspection ticket" picture: GET /report/:token/card (PNG).
 * Landscape 1200x630 so it is also exactly what WhatsApp and other apps show
 * as the link preview when the report link is pasted into a chat. Public, but
 * only reachable with the unguessable report token and only for a Completed
 * inspection.
 */

const INK = "#0F172A";
const MUTED = "#64748B";
const ORANGE = "#E07A47";
const CREAM = "#FAF8F5";

const TONE = { green: "#059669", amber: "#D97706", red: "#DC2626", none: "#64748B" } as const;
const EARTH_TEXT: Record<EarthStatus, string> = { GOOD: "Good", MARGINAL: "Marginal", POOR: "Poor", UNKNOWN: "Not measured" };
const EARTH_COLOR: Record<EarthStatus, string> = { GOOD: "#059669", MARGINAL: "#D97706", POOR: "#DC2626", UNKNOWN: "#64748B" };

function trim(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1).trim()}...` : text;
}

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getInspectionByReportToken(token);
  if (!data) return new Response("Report not found", { status: 404 });

  const score = scoreInspection(data);
  const color = TONE[score.tone];
  const issues = score.items.filter((i) => i.result === "ISSUE").length;
  const date = new Date(data.completedAt ?? data.scheduledDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const inv = data.inverters?.length ?? 0;
  const bat = data.batteries?.length ?? 0;

  const pill = (label: string, value: string, c: string) => (
    <div style={{ display: "flex", flexDirection: "column", padding: "12px 18px", borderRadius: 14, background: "#FFFFFF", border: "2px solid #E2E8F0", marginRight: 14 }}>
      <div style={{ display: "flex", fontSize: 18, color: MUTED }}>{label}</div>
      <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: c, marginTop: 2 }}>{value}</div>
    </div>
  );

  const image = new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: CREAM, padding: 40, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flex: 1, background: "#FFFFFF", borderRadius: 28, border: "2px solid #E2E8F0", position: "relative" }}>
          {/* Main ticket body */}
          <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "38px 44px", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center" }}>
                <div style={{ display: "flex", width: 22, height: 22, borderRadius: 6, background: ORANGE, marginRight: 12 }} />
                <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: INK }}>Solar Pixel</div>
              </div>
              <div style={{ display: "flex", fontSize: 22, color: MUTED, letterSpacing: 3 }}>INSPECTION REPORT</div>
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 54, fontWeight: 700, color: INK, lineHeight: 1.1 }}>{trim(data.customerName, 28)}</div>
              <div style={{ display: "flex", fontSize: 26, color: MUTED, marginTop: 10 }}>{trim(data.siteAddress, 56)}</div>
              <div style={{ display: "flex", fontSize: 24, color: INK, marginTop: 14 }}>
                {data.systemSizeKw} kW system
                {data.panelBrand ? `  |  ${data.panelBrand}` : ""}
                {`  |  ${date}`}
              </div>
            </div>

            <div style={{ display: "flex" }}>
              {pill("Earthing", EARTH_TEXT[score.earthing.status], EARTH_COLOR[score.earthing.status])}
              {pill("Issues found", String(issues), issues === 0 ? "#059669" : "#DC2626")}
              {pill("Inverters", String(inv), INK)}
              {pill("Batteries", bat === 0 ? "None" : String(bat), INK)}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 20, color: MUTED }}>
              <div style={{ display: "flex" }}>Ticket {data.ticketCode}</div>
              <div style={{ display: "flex" }}>{data.overallStatus ? OVERALL_STATUS_LABEL[data.overallStatus] : ""}</div>
            </div>
          </div>

          {/* Perforation */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 0, borderLeft: "3px dashed #CBD5E1", margin: "26px 0" }} />
          <div style={{ display: "flex", position: "absolute", right: 322, top: -22, width: 40, height: 40, borderRadius: 20, background: CREAM, border: "2px solid #E2E8F0" }} />
          <div style={{ display: "flex", position: "absolute", right: 322, bottom: -22, width: 40, height: 40, borderRadius: 20, background: CREAM, border: "2px solid #E2E8F0" }} />

          {/* Score stub */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: 340, padding: 24 }}>
            <div style={{ display: "flex", fontSize: 22, color: MUTED, letterSpacing: 3, marginBottom: 14 }}>SYSTEM SCORE</div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: 210, height: 210, borderRadius: 105, background: color }}>
              <div style={{ display: "flex", fontSize: 96, fontWeight: 700, color: "#FFFFFF", lineHeight: 1 }}>{score.overall ?? "-"}</div>
              <div style={{ display: "flex", fontSize: 22, color: "#FFFFFF", marginTop: 4 }}>out of 100</div>
            </div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color, marginTop: 18 }}>{score.grade}</div>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
  image.headers.set("Cache-Control", "public, max-age=300, s-maxage=300");
  return image;
}
