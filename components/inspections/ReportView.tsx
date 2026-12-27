import { CheckCircle2, ExternalLink, Star } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import {
  MEDIA_KIND_LABEL,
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
import { AC_VOLTAGE_MAX, AC_VOLTAGE_MIN, EARTH_GOOD_MAX_OHM, EARTH_MARGINAL_MAX_OHM, scoreInspection, type EarthStatus } from "@/lib/inspections/scoring";

/**
 * The customer-facing inspection report. Deliberately laid out like the
 * public quotation page (dark hero with the logo and one headline figure,
 * stat tiles, small uppercase section headings), so the two documents feel
 * like one product. Shared by the admin preview and the public share page.
 * `data` must be a Completed inspection.
 */

const HEADING = "mb-3 text-xs font-semibold uppercase tracking-wide text-stone-500";
const SECTION = "mt-6 border-t border-stone-100 pt-6";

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
  const photos = media.filter((m) => !m.isVideo);
  const videos = media.filter((m) => m.isVideo);
  const readings = data.readings ?? {};
  const inspectedOn = fmtDate(data.completedAt ?? data.scheduledDate);
  const panels =
    [data.panelCount ? `${data.panelCount} x` : "", data.panelBrand ?? "", data.panelWattageW ? `${data.panelWattageW} W` : ""].filter(Boolean).join(" ") || "Not recorded";
  const scoreTone = score.tone === "green" ? "text-emerald-400" : score.tone === "amber" ? "text-amber-300" : "text-red-300";

  return (
    <>
      <div className="relative overflow-hidden rounded-3xl border border-stone-200 bg-white text-stone-900 shadow-xl shadow-stone-200/50 print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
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
          className="relative overflow-hidden rounded-t-3xl p-6 text-white sm:p-8 print:rounded-none print:border-b print:border-stone-300 print:p-6 print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]"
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
          <p className="relative mt-1 text-xs text-white/50 sm:text-sm">
            {data.systemSizeKw} kW solar system · {inverters.length || 1} inverter{(inverters.length || 1) === 1 ? "" : "s"}
            {batteries.length ? ` · ${batteries.length} batter${batteries.length === 1 ? "y" : "ies"}` : ""}
          </p>

          <div className="relative mt-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-white/50">System Score</p>
              <p className={`mt-0.5 font-mono text-4xl font-bold leading-none sm:text-5xl ${scoreTone}`}>
                {score.overall ?? "-"}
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
              <Row label="Installer" value={data.installerName || "Not listed"} />
              <Row label="Inspected by" value={data.inspectorName || "Solar Pixel inspection team"} />
              <Row label="Inspection date" value={inspectedOn} />
            </dl>
          </div>

          {score.overall !== null && (
            <div className={SECTION}>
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
                          {c.issues ? <span className="font-normal text-stone-500">{`, ${c.issues} issue${c.issues === 1 ? "" : "s"}`}</span> : null}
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
                  {score.earthing.ohms !== null ? `, ${score.earthing.ohms} Ohm` : ""}
                </span>
              </div>
              {score.capped && <p className="mt-2 text-xs text-red-700">The score is capped because at least one high-priority item needs attention.</p>}
            </div>
          )}

          {data.notes && (
            <div className={SECTION}>
              <p className={HEADING}>Inspector Summary</p>
              <p className="whitespace-pre-line text-sm leading-relaxed text-stone-700">{data.notes}</p>
            </div>
          )}

          <div className={SECTION}>
            <p className={HEADING}>Findings{defects.length ? ` (${defects.length})` : ""}</p>
            {defects.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> No defects were found during this inspection.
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
                      {u.model ? `, ${u.model}` : ""}
                    </p>
                    <p className="text-xs text-stone-500">
                      {u.serial ? `Serial ${u.serial}` : "Serial not recorded"} · {u.outputKw ? `${u.outputKw} kW output at inspection` : "Output not recorded"}
                    </p>
                    <UnitChecks checks={u.checks} defs={INVERTER_CHECKS} />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={SECTION}>
            <p className={HEADING}>Batteries{batteries.length ? ` (${batteries.length})` : ""}</p>
            {batteries.length === 0 ? (
              <p className="text-sm text-stone-600">No battery is installed at this site.</p>
            ) : (
              <div className="space-y-3">
                {batteries.map((u, i) => (
                  <div key={i} className="rounded-2xl border border-stone-200 p-4 print:break-inside-avoid">
                    <p className="text-sm font-semibold text-stone-900">
                      {u.label}
                      {u.model ? `, ${u.model}` : ""}
                    </p>
                    <p className="text-xs text-stone-500">
                      {[u.capacityKwh && `${u.capacityKwh} kWh`, u.voltageV && `${u.voltageV} V`, u.socPercent && `${u.socPercent}% charge`, u.tempC && `${u.tempC} C`].filter(Boolean).join(" · ") || "No readings recorded"}
                    </p>
                    <UnitChecks checks={u.checks} defs={BATTERY_CHECKS} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`${SECTION} print:break-inside-avoid`}>
            <p className={HEADING}>Electrical Readings</p>
            <div className="divide-y divide-stone-100 text-sm">
              {READING_FIELDS.map((f) => (
                <div key={f.key} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-stone-600">{f.label}</span>
                  <span className="font-medium tabular-nums text-stone-900">{readings[f.key] ? `${readings[f.key]} ${f.unit}` : <span className="font-normal text-stone-400">Not recorded</span>}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-400">
              Reference: AC voltage {AC_VOLTAGE_MIN} to {AC_VOLTAGE_MAX} V. Earth resistance {EARTH_GOOD_MAX_OHM} Ohm or less is good, up to {EARTH_MARGINAL_MAX_OHM} Ohm is marginal.
            </p>
          </div>

          {(photos.length > 0 || videos.length > 0) && (
            <div className={SECTION}>
              <p className={HEADING}>Photo and Video Evidence</p>
              {photos.length > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {photos.map((m, i) => (
                    <figure key={m.url + i} className="print:break-inside-avoid">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.url} alt={m.caption || MEDIA_KIND_LABEL[m.kind]} className="aspect-[4/3] w-full rounded-xl border border-stone-200 object-cover" />
                      <figcaption className="mt-1.5 text-xs leading-snug text-stone-600">
                        <span className="font-semibold text-stone-800">{MEDIA_KIND_LABEL[m.kind]}.</span> {m.caption}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
              {videos.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-sm">
                  {videos.map((v, i) => (
                    <li key={v.url + i}>
                      <a href={v.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-emerald-700 underline underline-offset-2">
                        <ExternalLink className="h-4 w-4 print:hidden" /> Watch video: {v.caption || MEDIA_KIND_LABEL[v.kind]}
                      </a>
                      <span className="hidden break-all text-xs text-stone-500 print:inline"> ({v.url})</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <p className="mt-6 text-xs leading-relaxed text-stone-400">
            This report is based on an on-site visual and electrical inspection by Solar Pixel and reflects conditions on the day of inspection. Issues marked
            High priority should be corrected as soon as possible.
          </p>
        </div>
      </div>

      {whatsappHref && (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-emerald-500 text-sm font-semibold text-white shadow-sm transition-colors duration-200 hover:bg-emerald-600 print:hidden"
        >
          Discuss this report on WhatsApp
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
