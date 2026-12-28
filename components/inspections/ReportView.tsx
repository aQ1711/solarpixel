import { BatteryFull, Check, AudioWaveform, Grid2x2, Minus, ShieldAlert, ShieldCheck, TriangleAlert, Wrench, X, SunMedium, type LucideIcon } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { BrandMark } from "@/components/BrandMark";
import { GalleryImage, GalleryProvider, PhotoMosaic, type GalleryPhoto } from "@/components/inspections/Gallery";
import {
  EVIDENCE_GROUPS,
  IMPACT,
  OVERALL_STATUS_LABEL,
  BATTERY_CHECKS,
  INVERTER_CHECKS,
  PRIORITY_LABEL,
  PRIORITY_RANK,
  RECOMMENDATION_LABEL,
  READING_FIELDS,
  READING_SHORT,
  SHORT_LABEL,
  type CheckResult,
  type DefectPriority,
  type InspectionDTO,
} from "@/lib/inspections/checklist";
import { AC_VOLTAGE_MAX, AC_VOLTAGE_MIN, scoreInspection, type EarthStatus } from "@/lib/inspections/scoring";

/**
 * The customer-facing inspection report, built to be read in seconds:
 *  - the first screen holds the photo mosaic, the verdict, the score bars and the facts;
 *  - only failures get full wording, with their photos beside them;
 *  - everything that passed collapses into short tick lists in three columns;
 *  - any photo opens a full-screen viewer; a QR code lets anyone verify the report.
 * Colours come from the brand guide: teal pass, coral problem, gold marginal,
 * navy rules, orange labels.
 *
 * Printing: page margin is zero (that removes the browser's own header and
 * footer) and spacing is rebuilt with a repeating table header/footer group.
 * Every `md:` layout rule is repeated as `print:` because the print viewport
 * is narrower than a desktop one. The mosaic is screen-only; the PDF carries
 * a plain photo grid instead.
 */

const INK = "#0F172A";
const NAVY = "#456990";
const TEAL = "#1F9B78";
const CORAL = "#D9484E";
const GOLD = "#B9770E";
const ORANGE = "#E07A47";
const EXACT = "print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]";
const KEEP = "print:break-inside-avoid";
const VERIFY_BASE = "https://solarpixel.pk";

const PRIORITY_COLOUR: Record<DefectPriority, string> = { HIGH: CORAL, MEDIUM: GOLD, LOW: "#64748B" };
const EARTH_LABEL: Record<EarthStatus, string> = { GOOD: "Good", MARGINAL: "Marginal", POOR: "Poor", UNKNOWN: "" };
const NOTE_STYLE = {
  CRITICAL: { bg: "#FCE8E9", border: "#F7BBBD" },
  MINOR: { bg: "#FBF1DC", border: "#EEB868" },
  SAFE: { bg: "#E6F5EF", border: "#A7DCC9" },
} as const;

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-PK", { day: "numeric", month: "long", year: "numeric" });
}

export function ReportView({ data, whatsappHref }: { data: InspectionDTO; whatsappHref?: string }) {
  const checklist = data.checklist ?? [];
  const score = scoreInspection(data);
  const defects = score.items.filter((c) => c.result === "ISSUE").sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  const inverters = data.inverters ?? [];
  const batteries = data.batteries ?? [];
  const media = data.media ?? [];
  // Where each photo belongs. Records from before photos were tied to checks have no point.
  const pointOf = (m: (typeof media)[number]) =>
    m.point ?? (m.kind === "inverter" ? "inverter" : m.kind === "dbBox" ? "site:dbBox" : m.kind === "defect" ? "legacy" : null);
  const photos = media.filter((m) => !m.isVideo && pointOf(m));
  const photosAt = (point: string) => photos.filter((m) => pointOf(m) === point);

  // Name for a failed check's photo, e.g. "Inverter 2 screen" or "Frame".
  const defectName = (d: (typeof defects)[number]) => {
    const short = SHORT_LABEL[d.key.split(":")[1]] ?? d.label;
    return d.group !== "Site" ? `${d.group} ${short.toLowerCase()}` : short;
  };
  // Every photo once: failures first (they matter most), then the required evidence.
  const gallery: GalleryPhoto[] = [];
  const seen = new Set<string>();
  const add = (url: string, caption: string) => {
    if (seen.has(url)) return;
    seen.add(url);
    gallery.push({ url, caption });
  };
  defects.forEach((d) => photosAt(d.key).forEach((m) => add(m.url, defectName(d))));
  EVIDENCE_GROUPS.forEach((g) => photosAt(g.point).forEach((m) => add(m.url, g.label)));
  photosAt("legacy").forEach((m) => add(m.url, m.caption || "Defect"));

  // Photos already printed under a finding are not repeated in the PDF photo grid.
  const underFindings = new Set(defects.flatMap((d) => photosAt(d.key).map((m) => m.url)));
  const extraPhotos = gallery.filter((p) => !underFindings.has(p.url));
  const readings = data.readings ?? {};
  const recorded = READING_FIELDS.filter((f) => readings[f.key]);
  const inspectedOn = fmtDate(data.completedAt ?? data.scheduledDate);
  const panels = [data.panelCount ? `${data.panelCount} x` : "", data.panelBrand ?? "", data.panelWattageW ? `${data.panelWattageW} W` : ""].filter(Boolean).join(" ");
  // The verdict colour follows the status (critical is coral even when the score is in the "needs attention" band).
  const tone = data.overallStatus === "CRITICAL" ? CORAL : data.overallStatus === "MINOR" ? GOLD : data.overallStatus === "SAFE" ? TEAL : "#64748B";
  const acLN = Number(readings.acVoltageLN);
  const readingColour = (key: string) => {
    if (key === "acVoltageLN" && readings.acVoltageLN) return acLN >= AC_VOLTAGE_MIN && acLN <= AC_VOLTAGE_MAX ? TEAL : CORAL;
    if (key === "earthResistanceOhm") return score.earthing.status === "GOOD" ? TEAL : score.earthing.status === "MARGINAL" ? GOLD : score.earthing.status === "POOR" ? CORAL : INK;
    return INK;
  };
  const facts: { label: string; value: string; icon: LucideIcon }[] = [
    { label: "System", value: `${data.systemSizeKw} kW`, icon: SunMedium },
    { label: "Inverters", value: String(inverters.length || 1), icon: AudioWaveform },
    { label: "Batteries", value: batteries.length ? String(batteries.length) : "None", icon: BatteryFull },
    ...(panels ? [{ label: "Panels", value: panels, icon: Grid2x2 }] : []),
    ...(data.installerName ? [{ label: "Installer", value: data.installerName, icon: Wrench }] : []),
  ];
  // In the PDF the first three sit on one row and the longer ones share the next, so no chip is left alone.
  const secondRow = Math.max(facts.length - 3, 1);
  // One point per line; any leading bullet or asterisk the inspector typed is dropped.
  const noteLines = (data.notes ?? "").split(/\r?\n/).map((l) => l.replace(/^\s*[*\u2022-]\s*/, "").trim()).filter(Boolean);
  const note = data.overallStatus ? NOTE_STYLE[data.overallStatus] : NOTE_STYLE.MINOR;

  return (
    <GalleryProvider photos={gallery}>
      {/* Zero page margin is what stops the browser adding its own header and footer to the PDF. */}
      <style>{"@media print { @page { size: A4; margin: 0; } }"}</style>
      <table role="presentation" className="block w-full border-collapse print:table">
        <thead aria-hidden className="hidden print:table-header-group">
          <tr>
            <td className="h-[10mm] p-0" />
          </tr>
        </thead>
        <tbody role="presentation" className="block print:table-row-group">
          <tr role="presentation" className="block print:table-row">
            <td role="presentation" className="block p-0 print:table-cell">
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-sm print:mx-[12mm] print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
            {/* Centered logo watermark, under the content, repeated on every printed page. */}
            <div
              aria-hidden
              className={`pointer-events-none absolute left-1/2 top-1/2 z-0 h-[440px] w-[440px] -translate-x-1/2 -translate-y-1/2 opacity-[0.05] print:fixed ${EXACT}`}
            >
              <BrandMark className="h-full w-full" gradientId="inspectionReportWatermark" />
            </div>

            {/* Slim header with the verification code */}
            <div className={`relative flex items-center justify-between gap-4 px-4 py-2.5 text-white sm:px-5 ${EXACT}`} style={{ background: INK }}>
              <div className="flex items-center gap-2.5">
                <BrandMark className="h-8 w-8 shrink-0" gradientId="inspectionReportMark" />
                <div className="leading-tight">
                  <p className="whitespace-nowrap text-sm font-extrabold">Solar Pixel</p>
                  <p className="text-[10px] text-white/60">(Pvt) Ltd.</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right leading-tight">
                  <p className="whitespace-nowrap text-sm font-bold">Inspection Report</p>
                  <p className="mt-0.5 whitespace-nowrap font-mono text-xs text-white/70">{data.ticketCode}</p>
                  <p className="mt-0.5 text-[10px] text-white/50">Scan to verify</p>
                </div>
                <div className="rounded-md bg-white p-1" aria-label="QR code that opens this report on solarpixel.pk">
                  <QRCodeSVG value={`${VERIFY_BASE}/report/${data.reportToken}`} size={52} level="M" />
                </div>
              </div>
            </div>

            <div className="relative p-4 sm:p-5">
              {/* First screen: photos, verdict, score bars */}
              <div className={`grid gap-4 ${gallery.length ? "md:grid-cols-[1.3fr_1fr]" : ""} print:grid-cols-1`}>
                {gallery.length > 0 && <PhotoMosaic className="aspect-[4/3] md:aspect-auto md:min-h-[300px] print:hidden" />}
                <div className="grid min-w-0 content-start gap-4 print:grid-cols-2">
                  <div>
                    <h1 className="text-xl font-extrabold leading-tight tracking-tight">{data.customerName}</h1>
                    <p className="mt-0.5 text-sm text-slate-600">{data.siteAddress}</p>
                    <p className="text-xs text-slate-500">{inspectedOn}</p>
                    <div className="mt-3 flex items-end gap-3">
                      <p className="font-mono text-6xl font-bold leading-none tabular-nums" style={{ color: tone }}>
                        {score.overall ?? "NA"}
                      </p>
                      <div className="pb-1 leading-tight">
                        <p className="text-xs font-medium text-slate-400">out of 100</p>
                        <p className="flex items-center gap-1.5 text-base font-extrabold" style={{ color: tone }}>
                          <StatusIcon status={data.overallStatus} className="h-5 w-5 shrink-0" />
                          {data.overallStatus ? OVERALL_STATUS_LABEL[data.overallStatus] : score.grade}
                        </p>
                      </div>
                    </div>
                  </div>
                  {score.overall !== null && (
                    <ul className="space-y-2.5">
                      {score.categories
                        .filter((c) => c.score !== null)
                        .map((c) => {
                          const v = c.score as number;
                          const col = v >= 70 ? TEAL : v >= 50 ? GOLD : CORAL;
                          return (
                            <li key={c.id}>
                              <div className="flex items-baseline justify-between text-[13px]">
                                <span className="font-medium">{c.label}</span>
                                <span className="font-mono font-bold tabular-nums">{v}</span>
                              </div>
                              <div className={`mt-0.5 h-1.5 rounded-full bg-slate-200 ${EXACT}`}>
                                <div className={`h-full rounded-full ${EXACT}`} style={{ width: `${v}%`, background: col }} />
                              </div>
                            </li>
                          );
                        })}
                    </ul>
                  )}
                </div>
              </div>

              {/* Facts */}
              <dl className="mt-4 flex flex-wrap gap-2 print:grid print:grid-cols-6">
                {facts.map((f, i) => (
                  <div key={f.label} className={`flex min-w-0 flex-auto items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 ${i < 3 ? "print:col-span-2" : secondRow === 1 ? "print:col-span-6" : "print:col-span-3"} ${EXACT}`}>
                    <f.icon className="h-4 w-4 shrink-0" style={{ color: NAVY }} />
                    <div className="min-w-0 leading-tight">
                      <dt className="text-[10px] text-slate-500">{f.label}</dt>
                      <dd className="text-[13px] font-bold">{f.value}</dd>
                    </div>
                  </div>
                ))}
              </dl>

              {data.notes && (
                <div className={`mt-4 rounded-lg border px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 ${EXACT} ${KEEP}`} style={{ background: note.bg, borderColor: note.border }}>
                  {noteLines.length > 1 ? (
                    <>
                      <p className="font-extrabold">Inspector note</p>
                      <ul className="mt-1 space-y-1">
                        {noteLines.map((line, i) => {
                          // "Label: text" gets a bold label so each point can be scanned.
                          const m = /^([^:]{2,24}):\s+(.+)$/.exec(line);
                          return (
                            <li key={i} className="flex gap-2">
                              <span aria-hidden className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
                              <span>{m ? <><span className="font-bold">{m[1]}: </span>{m[2].charAt(0).toUpperCase() + m[2].slice(1)}</> : line}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  ) : (
                    <p>
                      <span className="font-extrabold">Inspector note: </span>
                      {data.notes}
                    </p>
                  )}
                </div>
              )}

              {/* Findings */}
              <Section icon={TriangleAlert} label={defects.length ? `Findings ${defects.length}` : "Findings"}>
                {defects.length === 0 ? (
                  <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: TEAL }}>
                    <Check className="h-5 w-5" /> No defects found
                  </p>
                ) : (
                  <ol className="space-y-3">
                    {defects.map((d, i) => {
                      const shots = photosAt(d.key);
                      const impact = IMPACT[d.key.split(":")[1]];
                      return (
                        <li key={d.key} className={`overflow-hidden rounded-lg border ${KEEP}`} style={{ borderColor: PRIORITY_COLOUR[d.priority] + "66" }}>
                          <div className={`flex items-start gap-3 px-3.5 py-3 ${EXACT}`} style={{ background: PRIORITY_COLOUR[d.priority] + "12" }}>
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold text-white" style={{ background: PRIORITY_COLOUR[d.priority] }}>
                              {i + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-x-2 text-[10px] font-extrabold uppercase tracking-wider" style={{ color: PRIORITY_COLOUR[d.priority] }}>
                                <span>{PRIORITY_LABEL[d.priority]}</span>
                                {d.group !== "Site" && <span className="text-slate-500">{d.group}</span>}
                              </p>
                              <p className="text-[15px] font-bold leading-snug">{d.label}</p>
                              {d.remark && <p className="mt-1 text-sm text-slate-800">{d.remark}</p>}
                              {impact && <p className="mt-1 text-[13px] text-slate-600">{impact}</p>}
                            </div>
                          </div>
                          {shots.length > 0 && (
                            <div className={`grid gap-2 p-3 ${shots.length === 1 ? "grid-cols-1 sm:max-w-md print:max-w-none" : "grid-cols-2 md:grid-cols-3"} print:grid-cols-4`}>
                              {shots.map((m, j) => (
                                <GalleryImage key={m.url + j} url={m.url} alt={defectName(d)} className="aspect-[4/3] w-full object-cover" />
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Section>

              {/* What we suggest next, written by the Super Admin */}
              {(data.recommendations ?? []).length > 0 && (
                <Section label="Our recommendations">
                  <ol className="space-y-2">
                    {(data.recommendations ?? []).map((x, i) => (
                      <li key={i} className={`flex gap-3 rounded-lg border px-3.5 py-3 ${EXACT} ${KEEP}`} style={{ background: "#E6F5EF", borderColor: "#A7DCC9" }}>
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold text-white" style={{ background: TEAL }}>
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[10px] font-extrabold uppercase tracking-wider" style={{ color: TEAL }}>
                            {RECOMMENDATION_LABEL[x.category]}
                          </p>
                          <p className="text-[15px] font-bold leading-snug">{x.title}</p>
                          {x.detail && <p className="mt-0.5 text-sm text-slate-700">{x.detail}</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                </Section>
              )}

              {/* Site checks run across the page in rows, so nothing is left as empty column space */}
              <Section label="Site checks" className={KEEP}>
                <Ticks className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3 md:grid-cols-5 print:grid-cols-4" items={checklist.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? c.id }))} />
              </Section>

              <div className={`grid gap-x-8 ${recorded.length > 0 ? "md:grid-cols-[2fr_1fr] print:grid-cols-[2fr_1fr]" : ""} ${KEEP}`}>
                <Section label="Equipment">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 print:grid-cols-3">
                    {inverters.map((u, i) => (
                      <div key={`i${i}`} className="min-w-0">
                        <p className="text-[13px] font-bold leading-snug">{u.label}</p>
                        <p className="mb-1 min-h-[14px] truncate text-[11px] text-slate-500">{u.model}</p>
                        <Ticks items={u.checks.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? INVERTER_CHECKS.find((d) => d.id === c.id)?.label ?? c.id }))} />
                      </div>
                    ))}
                    {batteries.map((u, i) => (
                      <div key={`b${i}`} className="min-w-0">
                        <p className="text-[13px] font-bold leading-snug">{u.label}</p>
                        <p className="mb-1 min-h-[14px] truncate text-[11px] text-slate-500">{u.model}</p>
                        <Ticks items={u.checks.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? BATTERY_CHECKS.find((d) => d.id === c.id)?.label ?? c.id }))} />
                      </div>
                    ))}
                  </div>
                  {batteries.length === 0 && <p className="mt-2 text-[13px] text-slate-500">No battery installed</p>}
                </Section>

                {recorded.length > 0 && (
                  <Section label="Readings">
                    <dl className="divide-y divide-slate-200 text-[13px]">
                      {recorded.map((f) => (
                        <div key={f.key} className="flex items-baseline justify-between gap-2 py-1.5 first:pt-0">
                          <dt className="text-slate-600">{READING_SHORT[f.key] ?? f.label}</dt>
                          <dd className="font-mono font-bold tabular-nums" style={{ color: readingColour(f.key) }}>
                            {readings[f.key]} {f.unit}
                            {f.key === "earthResistanceOhm" && EARTH_LABEL[score.earthing.status] ? (
                              <span className="ml-1.5 font-sans text-[11px] font-semibold">{EARTH_LABEL[score.earthing.status]}</span>
                            ) : null}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </Section>
                )}
              </div>

              {/* The PDF cannot open a viewer, so it gets every photo in a plain grid */}
              {extraPhotos.length > 0 && (
                <Section label="Photos" className="hidden print:block">
                  <div className="grid grid-cols-4 gap-2">
                    {extraPhotos.map((p) => (
                      <figure key={p.url} className="print:break-inside-avoid">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt={p.caption} className="aspect-[4/3] w-full rounded-md border border-slate-200 object-cover" />
                        <figcaption className="mt-0.5 text-[10px] font-medium text-slate-600">{p.caption}</figcaption>
                      </figure>
                    ))}
                  </div>
                </Section>
              )}

              {/* Sign-off */}
              <div className={`mt-6 flex flex-wrap items-end justify-between gap-3 border-t pt-3 text-sm ${KEEP}`} style={{ borderColor: NAVY + "55" }}>
                <div>
                  {data.inspectorName && (
                    <>
                      <p className="text-[11px] text-slate-500">Inspected by</p>
                      <p className="font-bold">{data.inspectorName}</p>
                    </>
                  )}
                </div>
                <p className="text-right text-[11px] leading-relaxed text-slate-500">
                  Solar Pixel (Pvt) Ltd.
                  <br />
                  +92 328 2155550 / www.solarpixel.pk
                </p>
              </div>
            </div>
          </div>
            </td>
          </tr>
        </tbody>
        <tfoot aria-hidden className="hidden print:table-footer-group">
          <tr>
            <td className="h-[16mm] p-0" />
          </tr>
        </tfoot>
      </table>
      <div className="fixed inset-x-0 bottom-0 hidden items-center justify-between px-[12mm] pb-[6mm] text-[10px] text-slate-500 print:flex">
        <span>Solar Pixel (Pvt) Ltd.</span>
        <span>{data.ticketCode}</span>
      </div>

      {whatsappHref && (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 text-sm font-semibold text-white shadow-sm transition-colors duration-200 hover:bg-emerald-700 print:hidden"
        >
          Discuss on WhatsApp
        </a>
      )}
    </GalleryProvider>
  );
}

/** A section: small orange caps label, content below. */
function Section({ label, icon: Icon, children, className = "" }: { label: string; icon?: LucideIcon; children: React.ReactNode; className?: string }) {
  return (
    <section className={`mt-5 ${className}`}>
      <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.14em] print:break-after-avoid" style={{ color: ORANGE }}>
        {Icon && <Icon className="h-4 w-4" />}
        {label}
      </h2>
      {children}
    </section>
  );
}

function Mark({ result }: { result: CheckResult }) {
  if (result === "OK") return <Check aria-label="OK" className="h-4 w-4 shrink-0" style={{ color: TEAL }} strokeWidth={3} />;
  if (result === "ISSUE") return <X aria-label="Issue found" className="h-4 w-4 shrink-0" style={{ color: CORAL }} strokeWidth={3} />;
  return <Minus aria-label="Not applicable" className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={3} />;
}

/** Short names with a tick, cross or dash. */
function Ticks({ items, className = "space-y-1" }: { items: { id: string; result: CheckResult; label: string }[]; className?: string }) {
  return (
    <ul className={`text-[13px] ${className}`}>
      {items.map((c) => (
        <li key={c.id} className="flex items-center gap-2">
          <Mark result={c.result} />
          <span className={c.result === "ISSUE" ? "font-bold" : c.result === "NA" ? "text-slate-400" : "text-slate-700"} style={c.result === "ISSUE" ? { color: CORAL } : undefined}>
            {c.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

function StatusIcon({ status, className }: { status: InspectionDTO["overallStatus"]; className?: string }) {
  if (status === "SAFE") return <ShieldCheck className={className} />;
  if (status === "CRITICAL") return <ShieldAlert className={className} />;
  return <TriangleAlert className={className} />;
}
