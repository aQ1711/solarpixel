import { CheckCircle2, Star } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import {
  EVIDENCE_GROUPS,
  OVERALL_STATUS_LABEL,
  BATTERY_CHECKS,
  INVERTER_CHECKS,
  PRIORITY_LABEL,
  PRIORITY_RANK,
  READING_FIELDS,
  RESULT_LABEL,
  type DefectPriority,
  type InspectionDTO,
} from "@/lib/inspections/checklist";
import { scoreInspection, type EarthStatus } from "@/lib/inspections/scoring";

/**
 * The customer-facing inspection report. Deliberately laid out like the
 * public quotation page (dark hero with the logo and one headline figure,
 * stat tiles, small uppercase section headings), so the two documents feel
 * like one product. Shared by the admin preview and the public share page.
 * `data` must be a Completed inspection.
 */

const HEADING = "mb-3 text-xs font-semibold uppercase tracking-wide text-stone-500 print:break-after-avoid";
const SECTION = "mt-6 border-t border-stone-100 pt-6";
const KEEP = "print:break-inside-avoid";

const STATUS_PILL = {
  SAFE: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40",
  MINOR: "bg-amber-400/15 text-amber-200 ring-amber-300/40",
  CRITICAL: "bg-red-500/15 text-red-200 ring-red-300/40",
} as const;

const EARTH_STYLE: Record<EarthStatus, string> = {
  GOOD: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  MARGINAL: "bg-amber-50 text-amber-900 ring-amber-200",
  POOR: "bg-red-50 text-red-800 ring-red-200",
  UNKNOWN: "bg-stone-100 text-stone-700 ring-stone-200",
};
const EARTH_LABEL: Record<EarthStatus, string> = { GOOD: "Good", MARGINAL: "Marginal", POOR: "Poor", UNKNOWN: "Not measured" };

const PRIORITY_STYLE: Record<DefectPriority, string> = {
  HIGH: "bg-red-600 text-white",
  MEDIUM: "bg-amber-500 text-white",
  LOW: "bg-slate-500 text-white",
};

const RESULT_PILL = {
  OK: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  ISSUE: "bg-red-600 text-white ring-red-600",
  NA: "bg-stone-100 text-stone-600 ring-stone-200",
} as const;

function PhotoGrid({ items, showCaption }: { items: { url: string; caption: string; kind: string }[]; showCaption?: boolean }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
      {items.map((m, i) => (
        <figure key={m.url + i} className="print:break-inside-avoid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.url} alt={m.caption} className="aspect-[4/3] w-full rounded-xl border border-stone-200 object-cover" />
          {showCaption && m.caption && <figcaption className="mt-1 text-xs leading-snug text-stone-600">{m.caption}</figcaption>}
        </figure>
      ))}
    </div>
  );
}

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
    ...EVIDENCE_GROUPS.filter((g) => !shownInFindings.has(g.point)).map((g) => ({ label: g.label, items: photosAt(g.point) })),
    { label: "Defect photos", items: photosAt("legacy") },
  ].filter((g) => g.items.length > 0);
  const readings = data.readings ?? {};
  const inspectedOn = fmtDate(data.completedAt ?? data.scheduledDate);
  const panels =
    [data.panelCount ? `${data.panelCount} x` : "", data.panelBrand ?? "", data.panelWattageW ? `${data.panelWattageW} W` : ""].filter(Boolean).join(" ") || "Not recorded";
  const scoreTone = score.tone === "green" ? "text-emerald-400" : score.tone === "amber" ? "text-amber-300" : "text-red-300";

  return (
    <>
      {/* Print setup. Zero page margin is what stops the browser adding its
          own header and footer (date, page title, address) to the PDF. The
          spacing the page needs is rebuilt below with a repeating table
          header and footer, so every page keeps clean margins. */}
      <style>{"@media print { @page { size: A4; margin: 0; } }"}</style>
      <div className="print:table print:w-full">
        <div aria-hidden className="hidden print:table-header-group">
          <div className="h-[10mm]" />
        </div>
        <div className="print:table-row-group">
      <div className="relative overflow-hidden rounded-3xl border border-stone-200 bg-white text-stone-900 shadow-xl shadow-stone-200/50 print:mx-[12mm] print:overflow-visible print:border-0 print:shadow-none">
        {/* Centered logo watermark. Sits above the card's white background
            and below the content (the hero and body are positioned and come
            later in the DOM, so they paint over it). In print it is fixed, so
            it repeats in the middle of every page of the saved PDF. */}
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 z-0 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 opacity-[0.07] print:fixed print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]"
        >
          <BrandMark className="h-full w-full" gradientId="inspectionReportWatermark" />
        </div>

        {/* Hero: same dark treatment as the quotation, score in place of the price */}
        <div
          className="relative overflow-hidden rounded-t-3xl p-6 text-white sm:p-8 print:rounded-t-3xl print:p-6 print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]"
          style={{ background: "linear-gradient(155deg, #0F172A 0%, #0B1220 60%, #0B3B30 150%)" }}
        >
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-emerald-400/15 blur-[90px] print:hidden" />
          <div className="relative flex items-center gap-2.5">
            <BrandMark className="h-9 w-9 shrink-0" gradientId="inspectionReportMark" />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight">Solar Pixel</p>
              <p className="text-[10px] leading-tight text-white/50">(Pvt) Ltd.</p>
            </div>
          </div>

          <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-emerald-300">Official Inspection Report</span>
            <span className="font-mono text-[10.5px] text-white/60">{inspectedOn}</span>
          </div>
          <h1 className="relative mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">{data.ticketCode}</h1>

          <div className="relative mt-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-white/50">System Score</p>
              <p className={`mt-0.5 font-mono text-4xl font-bold leading-none sm:text-5xl ${scoreTone}`}>
                {score.overall ?? "NA"}
                <span className="text-lg font-medium text-white/50"> / 100</span>
              </p>
              <p className="mt-1.5 text-sm font-semibold text-white/90">{score.grade}</p>
            </div>
            <div className="flex flex-col items-end gap-2">
              {data.overallStatus && (
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${STATUS_PILL[data.overallStatus]}`}>{OVERALL_STATUS_LABEL[data.overallStatus]}</span>
              )}
              <div className="flex" aria-label={`${data.rating} out of 5 stars`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} className={`h-5 w-5 ${n <= (data.rating ?? 0) ? "fill-amber-400 text-amber-400" : "text-white/25"}`} />
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="relative p-6 sm:p-8">
          <div className="grid grid-cols-2 gap-4">
            <Tile label="System Size" value={`${data.systemSizeKw} kW`} />
            <Tile label="Panels" value={panels} />
            <Tile label="Inverters" value={String(inverters.length || 1)} />
            <Tile label="Batteries" value={batteries.length ? String(batteries.length) : "None"} />
          </div>

          <div className="mt-6">
            <p className={HEADING}>Site Details</p>
            <dl className="divide-y divide-stone-100 text-sm">
              <Row label="Customer" value={data.customerName} />
              <Row label="Site address" value={data.siteAddress} />
              {data.installerName && <Row label="Installer" value={data.installerName} />}
              {data.inspectorName && <Row label="Inspected by" value={data.inspectorName} />}
            </dl>
          </div>

          {score.overall !== null && (
            <div className={`${SECTION} ${KEEP}`}>
              <p className={HEADING}>Score Breakdown</p>
              <ul className="space-y-3">
                {score.categories
                  .filter((c) => c.score !== null)
                  .map((c) => (
                    <li key={c.id}>
                      <div className="flex justify-between text-sm">
                        <span className="text-stone-700">{c.label}</span>
                        <span className="font-medium tabular-nums text-stone-900">
                          {c.score}/100
                          {c.issues ? <span className="ml-2 font-normal text-red-600">{`${c.issues} issue${c.issues === 1 ? "" : "s"}`}</span> : null}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100 print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
                        <div
                          className={`h-full rounded-full ${(c.score as number) >= 70 ? "bg-emerald-500" : (c.score as number) >= 50 ? "bg-amber-500" : "bg-red-500"}`}
                          style={{ width: `${c.score}%` }}
                        />
                      </div>
                    </li>
                  ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
                <span className="text-stone-600">Earthing status</span>
                <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ring-1 ${EARTH_STYLE[score.earthing.status]}`}>
                  {EARTH_LABEL[score.earthing.status]}
                  {score.earthing.ohms !== null ? ` ${score.earthing.ohms} Ohm` : ""}
                </span>
              </div>
            </div>
          )}

          {data.notes && (
            <div className={`${SECTION} ${KEEP}`}>
              <p className={HEADING}>Inspector Summary</p>
              <p className="whitespace-pre-line text-sm leading-relaxed text-stone-700">{data.notes}</p>
            </div>
          )}

          <div className={SECTION}>
            <p className={HEADING}>Findings{defects.length ? ` (${defects.length})` : ""}</p>
            {defects.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> No defects found
              </p>
            ) : (
              <ol className="space-y-2">
                {defects.map((d, i) => (
                  <li key={d.key} className="rounded-2xl border border-red-100 bg-red-50/60 p-3.5 print:break-inside-avoid">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-red-800">#{i + 1}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${PRIORITY_STYLE[d.priority]}`}>{PRIORITY_LABEL[d.priority]}</span>
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-stone-900">
                      {d.group !== "Site" && <span className="text-stone-500">{d.group}: </span>}
                      {d.label}
                    </p>
                    {d.remark && <p className="mt-0.5 text-sm text-stone-600">{d.remark}</p>}
                    <PhotoGrid items={photosAt(d.key)} />
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className={SECTION}>
            <p className={HEADING}>Inspection Checklist</p>
            <div className="divide-y divide-stone-100 text-sm">
              {checklist.map((c) => (
                <div key={c.id} className="flex items-start justify-between gap-3 py-2.5 print:break-inside-avoid">
                  <div className="min-w-0">
                    <p className="text-stone-800">{c.label}</p>
                    {c.remark && <p className="mt-0.5 text-xs text-stone-500">{c.remark}</p>}
                  </div>
                  <ResultPill result={c.result} />
                </div>
              ))}
            </div>
          </div>

          {inverters.length > 0 && (
            <div className={SECTION}>
              <p className={HEADING}>Inverters ({inverters.length})</p>
              <div className="space-y-3">
                {inverters.map((u, i) => (
                  <div key={i} className="rounded-2xl border border-stone-200 p-4 print:break-inside-avoid">
                    <p className="text-sm font-semibold text-stone-900">
                      {u.label}
                      {u.model ? ` ${u.model}` : ""}
                    </p>
                    <Facts items={[u.serial && `Serial ${u.serial}`, u.outputKw && `${u.outputKw} kW output`]} />
                    <UnitChecks checks={u.checks} defs={INVERTER_CHECKS} />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={SECTION}>
            <p className={HEADING}>Batteries{batteries.length ? ` (${batteries.length})` : ""}</p>
            {batteries.length === 0 ? (
              <p className="text-sm text-stone-600">No battery installed</p>
            ) : (
              <div className="space-y-3">
                {batteries.map((u, i) => (
                  <div key={i} className="rounded-2xl border border-stone-200 p-4 print:break-inside-avoid">
                    <p className="text-sm font-semibold text-stone-900">
                      {u.label}
                      {u.model ? ` ${u.model}` : ""}
                    </p>
                    <Facts items={[u.capacityKwh && `${u.capacityKwh} kWh`, u.voltageV && `${u.voltageV} V`, u.socPercent && `${u.socPercent}% charge`, u.tempC && `${u.tempC} C`]} />
                    <UnitChecks checks={u.checks} defs={BATTERY_CHECKS} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`${SECTION} ${KEEP}`}>
            <p className={HEADING}>Electrical Readings</p>
            <div className="divide-y divide-stone-100 text-sm">
              {READING_FIELDS.filter((f) => readings[f.key]).map((f) => (
                <div key={f.key} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-stone-600">{f.label}</span>
                  <span className="font-medium tabular-nums text-stone-900">{`${readings[f.key]} ${f.unit}`}</span>
                </div>
              ))}
            </div>
          </div>

          {evidence.length > 0 && (
            <div className={SECTION}>
              <p className={HEADING}>Photo Evidence</p>
              <div className="space-y-4">
                {evidence.map((g) => (
                  <div key={g.label} className="print:break-inside-avoid">
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500">{g.label}</p>
                    <PhotoGrid items={g.items} showCaption={g.label === "Defect photos"} />
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>

        </div>
        <div aria-hidden className="hidden print:table-footer-group">
          <div className="h-[16mm]" />
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 hidden items-center justify-between px-[12mm] pb-[6mm] text-[10px] text-stone-400 print:flex">
        <span>Solar Pixel (Pvt) Ltd.</span>
        <span>solarpixel.pk</span>
      </div>

      {whatsappHref && (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-emerald-500 text-sm font-semibold text-white shadow-sm transition-colors duration-200 hover:bg-emerald-600 print:hidden"
        >
          Discuss on WhatsApp
        </a>
      )}
    </>
  );
}

function ResultPill({ result }: { result: "OK" | "ISSUE" | "NA" }) {
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${RESULT_PILL[result]}`}>{RESULT_LABEL[result]}</span>;
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4">
      <p className="text-xs text-stone-500">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-stone-900">{value}</p>
    </div>
  );
}

function Facts({ items }: { items: (string | false | undefined)[] }) {
  const shown = items.filter(Boolean) as string[];
  if (!shown.length) return null;
  return (
    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-stone-500">
      {shown.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </p>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-stone-500">{label}</dt>
      <dd className="text-right font-medium text-stone-900">{value}</dd>
    </div>
  );
}

function UnitChecks({ checks, defs }: { checks: { id: string; result: "OK" | "ISSUE" | "NA"; remark: string }[]; defs: readonly { id: string; label: string }[] }) {
  return (
    <div className="mt-3 divide-y divide-stone-100 text-sm">
      {checks.map((c) => (
        <div key={c.id} className="flex items-start justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="text-stone-700">{defs.find((d) => d.id === c.id)?.label ?? c.id}</p>
            {c.remark && <p className="text-xs text-stone-500">{c.remark}</p>}
          </div>
          <ResultPill result={c.result} />
        </div>
      ))}
    </div>
  );
}
