import {
  Activity, BatteryFull, CalendarDays, Camera, Cable, Check, CircleGauge, ClipboardList, Compass, Cpu, Droplets, Frame, Gauge, ListChecks,
  MapPin, Minus, Monitor, PanelTop, Plug, PlugZap, ShieldAlert, ShieldCheck, Sun, Tag, Thermometer, ToggleRight, TriangleAlert, User, Waves, Wrench, X, Zap,
  type LucideIcon,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { BrandMark } from "@/components/BrandMark";
import { GalleryImage, GalleryProvider, PhotoMosaic, type GalleryPhoto } from "@/components/inspections/Gallery";
import {
  EVIDENCE_GROUPS,
  OVERALL_STATUS_LABEL,
  BATTERY_CHECKS,
  INVERTER_CHECKS,
  PRIORITY_LABEL,
  PRIORITY_RANK,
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

/** One icon per check or reading, so a row is recognisable before it is read. */
const CHECK_ICON: Record<string, LucideIcon> = {
  panels: Sun, frame: Frame, orientation: Compass, waterproofing: Droplets, wiring: Cable, connectors: Plug, labels: Tag,
  dbBox: ToggleRight, earthing: Waves, lightningArrestor: Zap, mount: Wrench, screen: Monitor,
  terminals: PlugZap, operation: Activity, condition: Thermometer,
};
const READING_ICON: Record<string, LucideIcon> = {
  earthResistanceOhm: Waves, acVoltageLN: Zap, acVoltageLE: Zap, acVoltageNE: Zap, stringDcVoltage: PlugZap, currentGenerationKw: Sun,
};
const CATEGORY_ICON: Record<string, LucideIcon> = { panels: Sun, electrical: Cable, earthing: Waves, inverters: Cpu, battery: BatteryFull, batteries: BatteryFull };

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
    { label: "System", value: `${data.systemSizeKw} kW`, icon: Zap },
    ...(panels ? [{ label: "Panels", value: panels, icon: PanelTop }] : []),
    { label: "Inverters", value: String(inverters.length || 1), icon: Cpu },
    { label: "Batteries", value: batteries.length ? String(batteries.length) : "None", icon: BatteryFull },
    ...(data.installerName ? [{ label: "Installer", value: data.installerName, icon: Wrench }] : []),
  ];
  const note = data.overallStatus ? NOTE_STYLE[data.overallStatus] : NOTE_STYLE.MINOR;

  return (
    <GalleryProvider photos={gallery}>
      {/* Zero page margin is what stops the browser adding its own header and footer to the PDF. */}
      <style>{"@media print { @page { size: A4; margin: 0; } }"}</style>
      <div className="print:table print:w-full">
        <div aria-hidden className="hidden print:table-header-group">
          <div className="h-[10mm]" />
        </div>
        <div className="print:table-row-group">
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
                    <p className="mt-1 flex items-start gap-1.5 text-sm text-slate-600">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> {data.siteAddress}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                      <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" /> {inspectedOn}
                    </p>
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
                              <div className="flex items-center justify-between text-[13px]">
                                <span className="flex items-center gap-1.5 font-medium">
                                  {(() => {
                                    const I = CATEGORY_ICON[c.id] ?? CircleGauge;
                                    return <I className="h-4 w-4 shrink-0" style={{ color: col }} />;
                                  })()}
                                  {c.label}
                                </span>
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
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-y py-2.5 md:grid-cols-5 print:grid-cols-5" style={{ borderColor: NAVY + "55" }}>
                {facts.map((f) => (
                  <div key={f.label} className="flex min-w-0 items-start gap-2">
                    <f.icon className="mt-0.5 h-4 w-4 shrink-0" style={{ color: NAVY }} />
                    <div className="min-w-0">
                      <dt className="text-[11px] text-slate-500">{f.label}</dt>
                      <dd className="text-sm font-bold leading-snug">{f.value}</dd>
                    </div>
                  </div>
                ))}
              </dl>

              {data.notes && (
                <p className={`mt-4 rounded-lg border px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 ${EXACT} ${KEEP}`} style={{ background: note.bg, borderColor: note.border }}>
                  <span className="font-extrabold">Inspector note: </span>
                  {data.notes}
                </p>
              )}

              {/* Findings */}
              <Section icon={TriangleAlert} label={defects.length ? `Findings ${defects.length}` : "Findings"}>
                {defects.length === 0 ? (
                  <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: TEAL }}>
                    <Check className="h-5 w-5" /> No defects found
                  </p>
                ) : (
                  <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                    {defects.map((d, i) => (
                      <li key={d.key} className={`grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[auto_1fr_auto] print:grid-cols-[auto_1fr_auto] ${KEEP}`}>
                        <span className="w-4 text-right font-mono text-sm font-bold" style={{ color: CORAL }}>
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold leading-snug">
                            {d.group !== "Site" && <span className="font-medium text-slate-500">{d.group}: </span>}
                            {d.label}
                            <span className="ml-2 align-middle text-[10px] font-extrabold uppercase tracking-wider" style={{ color: PRIORITY_COLOUR[d.priority] }}>
                              {PRIORITY_LABEL[d.priority]}
                            </span>
                          </p>
                          {d.remark && <p className="text-[13px] text-slate-700">{d.remark}</p>}
                        </div>
                        {photosAt(d.key).length > 0 && (
                          <div className="col-span-2 flex gap-1.5 pl-7 sm:col-span-1 sm:pl-0 print:col-span-1 print:pl-0">
                            {photosAt(d.key).map((m, j) => (
                              <GalleryImage key={m.url + j} url={m.url} alt={defectName(d)} className="h-12 w-16 object-cover" />
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </Section>

              {/* Checks, equipment and readings in three columns */}
              <div className={`grid gap-x-6 md:grid-cols-3 print:grid-cols-3 ${KEEP}`}>
                <Section icon={ListChecks} label="Site checks">
                  <Ticks items={checklist.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? c.id }))} />
                </Section>

                <Section icon={Cpu} label="Equipment">
                  <div className="space-y-3">
                    {inverters.map((u, i) => (
                      <div key={`i${i}`}>
                        <p className="mb-1 flex items-center gap-1.5 text-[13px] font-bold leading-snug">
                          <Cpu className="h-4 w-4 shrink-0" style={{ color: NAVY }} />
                          {`${u.label}${u.model ? ` ${u.model}` : ""}`}
                        </p>
                        <Ticks items={u.checks.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? INVERTER_CHECKS.find((d) => d.id === c.id)?.label ?? c.id }))} />
                      </div>
                    ))}
                    {batteries.length === 0 ? (
                      <p className="text-[13px] text-slate-500">No battery installed</p>
                    ) : (
                      batteries.map((u, i) => (
                        <div key={`b${i}`}>
                          <p className="mb-1 flex items-center gap-1.5 text-[13px] font-bold leading-snug">
                            <BatteryFull className="h-4 w-4 shrink-0" style={{ color: NAVY }} />
                            {`${u.label}${u.model ? ` ${u.model}` : ""}`}
                          </p>
                          <Ticks items={u.checks.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? BATTERY_CHECKS.find((d) => d.id === c.id)?.label ?? c.id }))} />
                        </div>
                      ))
                    )}
                  </div>
                </Section>

                {recorded.length > 0 && (
                  <Section icon={Gauge} label="Readings">
                    <dl className="divide-y divide-slate-200 text-[13px]">
                      {recorded.map((f) => (
                        <div key={f.key} className="flex items-baseline justify-between gap-2 py-1.5 first:pt-0">
                          <dt className="flex items-center gap-1.5 text-slate-600">
                            {(() => {
                              const I = READING_ICON[f.key] ?? Gauge;
                              return <I className="h-4 w-4 shrink-0 text-slate-400" />;
                            })()}
                            {READING_SHORT[f.key] ?? f.label}
                          </dt>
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
              {gallery.length > 0 && (
                <Section icon={Camera} label="Photos" className="hidden print:block">
                  <div className="grid grid-cols-4 gap-2">
                    {gallery.map((p) => (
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
                      <p className="flex items-center gap-1.5 font-bold">
                        <User className="h-4 w-4 text-slate-400" />
                        {data.inspectorName}
                      </p>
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
        </div>
        <div aria-hidden className="hidden print:table-footer-group">
          <div className="h-[16mm]" />
        </div>
      </div>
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

/** A check: its own icon, the short name, and the result mark at the end. */
function Ticks({ items }: { items: { id: string; result: CheckResult; label: string }[] }) {
  return (
    <ul className="space-y-1 text-[13px]">
      {items.map((c) => {
        const I = CHECK_ICON[c.id] ?? ClipboardList;
        const bad = c.result === "ISSUE";
        return (
          <li key={c.id} className="flex items-center gap-2">
            <I className="h-4 w-4 shrink-0" style={{ color: bad ? CORAL : c.result === "NA" ? "#CBD5E1" : "#94A3B8" }} />
            <span className={`min-w-0 flex-1 ${bad ? "font-bold" : c.result === "NA" ? "text-slate-400" : "text-slate-700"}`} style={bad ? { color: CORAL } : undefined}>
              {c.label}
            </span>
            <Mark result={c.result} />
          </li>
        );
      })}
    </ul>
  );
}

function StatusIcon({ status, className }: { status: InspectionDTO["overallStatus"]; className?: string }) {
  if (status === "SAFE") return <ShieldCheck className={className} />;
  if (status === "CRITICAL") return <ShieldAlert className={className} />;
  return <TriangleAlert className={className} />;
}
