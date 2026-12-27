import { Check, Minus, Star, X } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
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
 * The customer-facing inspection report, laid out like a plain official
 * document: a slim dark header, one verdict, the findings with their photos,
 * then short tick lists for everything that passed. Only failures get full
 * wording. Colours come from the brand guide: teal for pass, coral for a
 * problem, gold for marginal, navy for document rules, orange for labels.
 *
 * Printing: page margin is zero (that is what removes the browser's own
 * header and footer), and spacing is rebuilt with a repeating table header
 * and footer group. Every `md:` layout rule is repeated as `print:` because
 * the print viewport is narrower than a desktop one.
 */

const INK = "#0F172A";
const NAVY = "#456990";
const TEAL = "#1F9B78";
const CORAL = "#D9484E";
const GOLD = "#B9770E";
const ORANGE = "#E07A47";
const EXACT = "print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]";
const KEEP = "print:break-inside-avoid";

const TONE_COLOUR = { green: TEAL, amber: GOLD, red: CORAL, none: "#64748B" } as const;
const PRIORITY_COLOUR: Record<DefectPriority, string> = { HIGH: CORAL, MEDIUM: GOLD, LOW: "#64748B" };
const EARTH_LABEL: Record<EarthStatus, string> = { GOOD: "Good", MARGINAL: "Marginal", POOR: "Poor", UNKNOWN: "" };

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
  // A failed check shows its photos under Findings, so they are not repeated in the evidence section.
  const shownInFindings = new Set(defects.map((d) => d.key));
  const evidence = [
    ...EVIDENCE_GROUPS.filter((g) => !shownInFindings.has(g.point)).flatMap((g) => photosAt(g.point).map((m) => ({ ...m, group: g.label }))),
    ...photosAt("legacy").map((m) => ({ ...m, group: m.caption || "Defect" })),
  ];
  const readings = data.readings ?? {};
  const recorded = READING_FIELDS.filter((f) => readings[f.key]);
  const inspectedOn = fmtDate(data.completedAt ?? data.scheduledDate);
  const panels = [data.panelCount ? `${data.panelCount} x` : "", data.panelBrand ?? "", data.panelWattageW ? `${data.panelWattageW} W` : ""].filter(Boolean).join(" ");
  // The verdict colour follows the status (critical is coral even when the score is in the "needs attention" band).
  const tone = data.overallStatus === "CRITICAL" ? CORAL : data.overallStatus === "MINOR" ? GOLD : data.overallStatus === "SAFE" ? TEAL : TONE_COLOUR[score.tone];
  const acLN = Number(readings.acVoltageLN);
  const readingColour = (key: string) => {
    if (key === "acVoltageLN" && readings.acVoltageLN) return acLN >= AC_VOLTAGE_MIN && acLN <= AC_VOLTAGE_MAX ? TEAL : CORAL;
    if (key === "earthResistanceOhm") return score.earthing.status === "GOOD" ? TEAL : score.earthing.status === "MARGINAL" ? GOLD : score.earthing.status === "POOR" ? CORAL : INK;
    return INK;
  };
  const facts = [
    { label: "System", value: `${data.systemSizeKw} kW` },
    ...(panels ? [{ label: "Panels", value: panels }] : []),
    { label: "Inverters", value: String(inverters.length || 1) },
    { label: "Batteries", value: batteries.length ? String(batteries.length) : "None" },
    ...(data.installerName ? [{ label: "Installer", value: data.installerName }] : []),
  ];

  return (
    <>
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
              className={`pointer-events-none absolute left-1/2 top-1/2 z-0 h-[440px] w-[440px] -translate-x-1/2 -translate-y-1/2 opacity-[0.06] print:fixed ${EXACT}`}
            >
              <BrandMark className="h-full w-full" gradientId="inspectionReportWatermark" />
            </div>

            {/* Slim header */}
            <div className={`relative flex items-center justify-between gap-4 px-6 py-4 text-white sm:px-8 ${EXACT}`} style={{ background: INK }}>
              <div className="flex items-center gap-2.5">
                <BrandMark className="h-8 w-8 shrink-0" gradientId="inspectionReportMark" />
                <div className="leading-tight">
                  <p className="text-sm font-extrabold">Solar Pixel</p>
                  <p className="text-[10px] text-white/60">(Pvt) Ltd.</p>
                </div>
              </div>
              <div className="text-right leading-tight">
                <p className="text-sm font-bold">Inspection Report</p>
                <p className="mt-0.5 font-mono text-xs text-white/70">{data.ticketCode}</p>
              </div>
            </div>

            <div className="relative px-6 pb-8 pt-7 sm:px-8">
              {/* Verdict */}
              <div className="grid gap-6 md:grid-cols-[1fr_auto] print:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <h1 className="text-2xl font-extrabold leading-tight tracking-tight">{data.customerName}</h1>
                  <p className="mt-1 text-[15px] text-slate-600">{data.siteAddress}</p>
                  <p className="mt-1 text-sm text-slate-500">{inspectedOn}</p>
                </div>
                <div className="md:text-right print:text-right">
                  <p className="font-mono text-6xl font-bold leading-none tabular-nums" style={{ color: tone }}>
                    {score.overall ?? "NA"}
                    <span className="ml-1 text-xl font-medium text-slate-400">/100</span>
                  </p>
                  <p className="mt-2 text-base font-bold" style={{ color: tone }}>
                    {data.overallStatus ? OVERALL_STATUS_LABEL[data.overallStatus] : score.grade}
                  </p>
                  <div className="mt-1 flex md:justify-end print:justify-end" aria-label={`${data.rating} out of 5 stars`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={`h-4 w-4 ${n <= (data.rating ?? 0) ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />
                    ))}
                  </div>
                </div>
              </div>

              {/* Facts: no boxes, just rules */}
              <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-y py-4 md:grid-cols-5 print:grid-cols-5" style={{ borderColor: NAVY + "55" }}>
                {facts.map((f) => (
                  <div key={f.label} className="min-w-0">
                    <dt className="text-xs text-slate-500">{f.label}</dt>
                    <dd className="mt-0.5 text-[15px] font-bold leading-snug">{f.value}</dd>
                  </div>
                ))}
              </dl>

              {data.notes && <p className="mt-6 max-w-3xl whitespace-pre-line text-[15px] leading-relaxed text-slate-700">{data.notes}</p>}

              {/* Findings */}
              <Section label={defects.length ? `Findings ${defects.length}` : "Findings"}>
                {defects.length === 0 ? (
                  <p className="flex items-center gap-2 text-[15px] font-semibold" style={{ color: TEAL }}>
                    <Check className="h-5 w-5" /> No defects found
                  </p>
                ) : (
                  <ol className="divide-y divide-slate-200">
                    {defects.map((d, i) => {
                      const shots = photosAt(d.key);
                      return (
                        <li key={d.key} className={`grid gap-3 py-4 first:pt-0 md:grid-cols-[1fr_auto] print:grid-cols-[1fr_auto] ${KEEP}`}>
                          <div className="flex min-w-0 gap-3">
                            <span className="w-5 shrink-0 text-right font-mono text-sm font-bold" style={{ color: CORAL }}>
                              {i + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-[15px] font-bold leading-snug">
                                {d.group !== "Site" && <span className="font-medium text-slate-500">{d.group}: </span>}
                                {d.label}
                              </p>
                              {d.remark && <p className="mt-0.5 text-sm text-slate-700">{d.remark}</p>}
                              <p className="mt-1 text-xs font-bold uppercase tracking-wider" style={{ color: PRIORITY_COLOUR[d.priority] }}>
                                {PRIORITY_LABEL[d.priority]}
                              </p>
                            </div>
                          </div>
                          {shots.length > 0 && (
                            <div className="flex gap-2 pl-8 md:pl-0 print:pl-0">
                              {shots.map((m, j) => (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img key={m.url + j} src={m.url} alt={m.caption} className="h-24 w-32 rounded-lg border border-slate-200 object-cover" />
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Section>

              {/* Checks and score side by side */}
              <div className={`grid gap-x-12 md:grid-cols-[3fr_2fr] print:grid-cols-[3fr_2fr] ${KEEP}`}>
                <Section label="Checks">
                  <div className="space-y-5">
                    <Ticks title="Site" items={checklist.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? c.id }))} />
                    {inverters.map((u, i) => (
                      <Ticks
                        key={`i${i}`}
                        title={`${u.label}${u.model ? ` ${u.model}` : ""}`}
                        items={u.checks.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? INVERTER_CHECKS.find((d) => d.id === c.id)?.label ?? c.id }))}
                      />
                    ))}
                    {batteries.length === 0 ? (
                      <p className="text-sm text-slate-500">No battery installed</p>
                    ) : (
                      batteries.map((u, i) => (
                        <Ticks
                          key={`b${i}`}
                          title={`${u.label}${u.model ? ` ${u.model}` : ""}`}
                          items={u.checks.map((c) => ({ id: c.id, result: c.result, label: SHORT_LABEL[c.id] ?? BATTERY_CHECKS.find((d) => d.id === c.id)?.label ?? c.id }))}
                        />
                      ))
                    )}
                  </div>
                </Section>

                <div>
                  {score.overall !== null && (
                    <Section label="Score">
                      <ul className="space-y-3">
                        {score.categories
                          .filter((c) => c.score !== null)
                          .map((c) => {
                            const v = c.score as number;
                            const col = v >= 70 ? TEAL : v >= 50 ? GOLD : CORAL;
                            return (
                              <li key={c.id}>
                                <div className="flex items-baseline justify-between text-sm">
                                  <span className="font-medium">{c.label}</span>
                                  <span className="font-mono font-bold tabular-nums">{v}</span>
                                </div>
                                <div className={`mt-1 h-1.5 rounded-full bg-slate-200 ${EXACT}`}>
                                  <div className={`h-full rounded-full ${EXACT}`} style={{ width: `${v}%`, background: col }} />
                                </div>
                              </li>
                            );
                          })}
                      </ul>
                    </Section>
                  )}

                  {recorded.length > 0 && (
                    <Section label="Readings">
                      <dl className="divide-y divide-slate-200 text-sm">
                        {recorded.map((f) => (
                          <div key={f.key} className="flex items-baseline justify-between gap-3 py-2">
                            <dt className="text-slate-600">{READING_SHORT[f.key] ?? f.label}</dt>
                            <dd className="font-mono font-bold tabular-nums" style={{ color: readingColour(f.key) }}>
                              {readings[f.key]} {f.unit}
                              {f.key === "earthResistanceOhm" && EARTH_LABEL[score.earthing.status] ? (
                                <span className="ml-1.5 font-sans text-xs font-semibold">{EARTH_LABEL[score.earthing.status]}</span>
                              ) : null}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </Section>
                  )}
                </div>
              </div>

              {/* Photo evidence: just the pictures, named underneath */}
              {evidence.length > 0 && (
                <Section label="Photos">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 md:grid-cols-4 print:grid-cols-4">
                    {evidence.map((m, i) => (
                      <figure key={m.url + i} className="print:break-inside-avoid">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={m.url} alt={m.group} className="aspect-[4/3] w-full rounded-lg border border-slate-200 object-cover" />
                        <figcaption className="mt-1 text-xs font-medium text-slate-600">{m.group}</figcaption>
                      </figure>
                    ))}
                  </div>
                </Section>
              )}

              {/* Sign-off */}
              <div className={`mt-10 flex flex-wrap items-end justify-between gap-4 border-t pt-4 text-sm ${KEEP}`} style={{ borderColor: NAVY + "55" }}>
                <div>
                  {data.inspectorName && (
                    <>
                      <p className="text-xs text-slate-500">Inspected by</p>
                      <p className="font-bold">{data.inspectorName}</p>
                    </>
                  )}
                </div>
                <p className="text-right text-xs leading-relaxed text-slate-500">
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
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 text-sm font-semibold text-white shadow-sm transition-colors duration-200 hover:bg-emerald-700 print:hidden"
        >
          Discuss on WhatsApp
        </a>
      )}
    </>
  );
}

/** A section: small orange caps label, content below. Heading never separates from content in print. */
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mt-9 print:break-inside-auto">
      <h2 className="mb-3 text-xs font-extrabold uppercase tracking-[0.14em] print:break-after-avoid" style={{ color: ORANGE }}>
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

/** A titled list of short names with a tick, cross or dash. */
function Ticks({ title, items }: { title: string; items: { id: string; result: CheckResult; label: string }[] }) {
  return (
    <div className={KEEP}>
      <p className="mb-1.5 text-sm font-bold">{title}</p>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        {items.map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <Mark result={c.result} />
            <span className={c.result === "ISSUE" ? "font-bold" : c.result === "NA" ? "text-slate-400" : "text-slate-700"} style={c.result === "ISSUE" ? { color: CORAL } : undefined}>
              {c.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
