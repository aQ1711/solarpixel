"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { ArrowLeft, Download, ExternalLink, Loader2, Star } from "lucide-react";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { internalFetch, type ApiJson } from "@/lib/internal/access";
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

const STATUS_STYLE = {
  SAFE: "bg-emerald-100 text-emerald-800 border-emerald-300",
  MINOR: "bg-amber-100 text-amber-900 border-amber-300",
  CRITICAL: "bg-red-100 text-red-800 border-red-300",
} as const;

const EARTH_STYLE: Record<EarthStatus, string> = {
  GOOD: "bg-emerald-100 text-emerald-800 border-emerald-300",
  MARGINAL: "bg-amber-100 text-amber-900 border-amber-300",
  POOR: "bg-red-100 text-red-800 border-red-300",
  UNKNOWN: "bg-stone-100 text-stone-700 border-stone-300",
};
const EARTH_LABEL: Record<EarthStatus, string> = { GOOD: "Good", MARGINAL: "Marginal", POOR: "Poor", UNKNOWN: "Not measured" };

const PRIORITY_STYLE: Record<DefectPriority, string> = {
  HIGH: "bg-red-600 text-white",
  MEDIUM: "bg-amber-500 text-white",
  LOW: "bg-slate-500 text-white",
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export default function InspectionReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { onUnauthorized } = useAdminAuth();
  const [data, setData] = useState<InspectionDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    internalFetch("ADMIN", `/api/admin/inspections/${id}`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401) return onUnauthorized();
        const json = (await res.json()) as ApiJson<{ inspection?: InspectionDTO }>;
        if (!res.ok || !json.inspection) setError(json.error ?? "Could not load this report.");
        else setData(json.inspection);
      })
      .catch(() => !cancelled && setError("Could not load this report."));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error) return <p className="p-6 text-sm text-red-700">{error}</p>;
  if (!data)
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-stone-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading report
      </div>
    );
  if (data.status !== "COMPLETED" || !data.checklist)
    return (
      <div className="p-6 text-sm text-stone-700">
        This inspection has not been submitted yet. <Link href="/admin/inspections" className="underline">Back to inspections</Link>
      </div>
    );

  const checklist = data.checklist;
  const score = scoreInspection(data);
  const defects = score.items.filter((c) => c.result === "ISSUE").sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  const inverters = data.inverters ?? [];
  const batteries = data.batteries ?? [];
  const counts = { OK: 0, ISSUE: 0, NA: 0 };
  score.items.forEach((c) => (counts[c.result] += 1));
  const media = data.media ?? [];
  const photos = media.filter((m) => !m.isVideo);
  const videos = media.filter((m) => m.isVideo);
  const readings = data.readings ?? {};
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6 print:max-w-none print:p-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/admin/inspections" className="flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="h-4 w-4" /> All inspections
        </Link>
        <button type="button" onClick={() => window.print()} className="flex h-10 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-medium text-white hover:bg-violet-800">
          <Download className="h-4 w-4" /> Download PDF
        </button>
      </div>
      <p className="mb-3 text-xs text-stone-500 print:hidden">In the print window, choose &quot;Save as PDF&quot; as the destination.</p>

      <article className="rounded-2xl border border-stone-200 bg-white p-6 text-stone-900 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-4 border-b-2 border-[#E07A47] pb-4">
          <div>
            <p className="text-2xl font-bold tracking-tight">Solar Pixel</p>
            <p className="text-sm text-stone-600">Solar System Inspection Report</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-mono font-semibold tracking-wider">{data.ticketCode}</p>
            <p className="text-stone-600">Inspected {fmtDate(data.completedAt ?? data.scheduledDate)}</p>
          </div>
        </header>

        <section className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
          <Fact label="Customer" value={data.customerName} />
          <Fact label="System size" value={`${data.systemSizeKw} kW`} />
          <Fact label="Inverter" value={data.inverterModel} />
          <div className="col-span-2 sm:col-span-3">
            <Fact label="Site address" value={data.siteAddress} />
          </div>
          <Fact label="Installer" value={data.installerName || "Not listed"} />
          {(data.panelBrand || data.panelWattageW || data.panelCount) && (
            <Fact label="Panels" value={[data.panelCount ? `${data.panelCount} x` : "", data.panelBrand ?? "", data.panelWattageW ? `${data.panelWattageW} W` : ""].filter(Boolean).join(" ")} />
          )}
          {data.inspectorName && <Fact label="Inspected by" value={data.inspectorName} />}
        </section>

        <section className="mt-6 flex flex-wrap items-center gap-4 rounded-xl bg-stone-50 p-4 print:break-inside-avoid">
          <div>
            <p className="text-xs text-stone-500">Overall rating</p>
            <div className="mt-1 flex" aria-label={`${data.rating} out of 5 stars`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={`h-6 w-6 ${n <= (data.rating ?? 0) ? "fill-amber-400 text-amber-400" : "text-stone-300"}`} />
              ))}
            </div>
          </div>
          {data.overallStatus && (
            <span className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${STATUS_STYLE[data.overallStatus]}`}>{OVERALL_STATUS_LABEL[data.overallStatus]}</span>
          )}
          <p className="ml-auto text-sm text-stone-600">
            {counts.OK} OK · {counts.ISSUE} issue{counts.ISSUE === 1 ? "" : "s"} · {counts.NA} N/A
          </p>
        </section>

        {score.overall !== null && (
          <section className="mt-5 rounded-xl border border-stone-200 p-4 print:break-inside-avoid">
            <div className="flex flex-wrap items-center gap-4">
              <div className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-full text-white ${score.tone === "green" ? "bg-emerald-600" : score.tone === "amber" ? "bg-amber-500" : "bg-red-600"}`}>
                <span className="text-2xl font-bold leading-none tabular-nums">{score.overall}</span>
                <span className="text-[10px] uppercase tracking-wide">out of 100</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold">System score: {score.grade}</p>
                {score.capped && <p className="text-xs text-red-700">Capped because at least one high-priority item failed.</p>}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-stone-600">Earthing</span>
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${EARTH_STYLE[score.earthing.status]}`}>
                    {EARTH_LABEL[score.earthing.status]}
                    {score.earthing.ohms !== null ? `, ${score.earthing.ohms} Ohm` : ""}
                  </span>
                </div>
              </div>
            </div>
            <ul className="mt-4 space-y-2">
              {score.categories
                .filter((c) => c.score !== null)
                .map((c) => (
                  <li key={c.id}>
                    <div className="flex justify-between text-sm">
                      <span>{c.label}</span>
                      <span className="tabular-nums text-stone-600">
                        {c.score}/100{c.issues ? `, ${c.issues} issue${c.issues === 1 ? "" : "s"}` : ""}
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-200">
                      <div className={`h-full rounded-full ${(c.score as number) >= 70 ? "bg-emerald-600" : (c.score as number) >= 50 ? "bg-amber-500" : "bg-red-600"}`} style={{ width: `${c.score}%` }} />
                    </div>
                  </li>
                ))}
            </ul>
            <p className="mt-3 text-xs text-stone-500">
              Each checked item scores 100 (OK) or 0 (Issue Found); N/A items are not counted. Earth resistance of {EARTH_GOOD_MAX_OHM} Ohm or less is good, up to {EARTH_MARGINAL_MAX_OHM} Ohm is marginal, and above that fails. AC voltage should be {AC_VOLTAGE_MIN} to {AC_VOLTAGE_MAX} V.
            </p>
          </section>
        )}

        {data.notes && (
          <section className="mt-5 print:break-inside-avoid">
            <h2 className="text-base font-semibold">Inspector summary</h2>
            <p className="mt-1 whitespace-pre-line text-sm text-stone-700">{data.notes}</p>
          </section>
        )}

        <section className="mt-6">
          <h2 className="text-base font-semibold">Defects found</h2>
          {defects.length === 0 ? (
            <p className="mt-1 text-sm text-emerald-700">No defects were found during this inspection.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {defects.map((d, i) => (
                <li key={d.key} className="rounded-lg border-2 border-red-300 bg-red-50 p-3 print:break-inside-avoid">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-red-800">{i + 1}.</span>
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${PRIORITY_STYLE[d.priority]}`}>{PRIORITY_LABEL[d.priority]}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium">
                    {d.group !== "Site" && <span className="text-stone-600">{d.group}: </span>}
                    {d.label}
                  </p>
                  {d.remark && <p className="mt-0.5 text-sm text-stone-700">{d.remark}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="mt-6">
          <h2 className="text-base font-semibold">Inspection checklist</h2>
          <table className="mt-2 w-full border-collapse text-sm">
            <thead>
              <tr className="bg-stone-100 text-left text-xs uppercase tracking-wide text-stone-600">
                <th className="p-2">Item</th>
                <th className="w-28 p-2">Result</th>
                <th className="p-2">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {checklist.map((c) => (
                <tr key={c.id} className="border-b border-stone-200 align-top print:break-inside-avoid">
                  <td className="p-2">{c.label}</td>
                  <td className="p-2">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${c.result === "OK" ? "bg-emerald-100 text-emerald-800" : c.result === "ISSUE" ? "bg-red-600 text-white" : "bg-stone-200 text-stone-700"}`}
                    >
                      {RESULT_LABEL[c.result]}
                    </span>
                  </td>
                  <td className="p-2 text-stone-700">{c.remark || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="mt-6 print:break-inside-avoid">
          <h2 className="text-base font-semibold">Electrical readings</h2>
          <table className="mt-2 w-full border-collapse text-sm">
            <tbody>
              {READING_FIELDS.map((f) => (
                <tr key={f.key} className="border-b border-stone-200">
                  <td className="p-2">{f.label}</td>
                  <td className="w-36 p-2 text-right font-medium tabular-nums">{readings[f.key] ? `${readings[f.key]} ${f.unit}` : "Not recorded"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {inverters.length > 0 && (
          <section className="mt-6">
            <h2 className="text-base font-semibold">Inverters ({inverters.length})</h2>
            <div className="mt-2 space-y-3">
              {inverters.map((u, i) => (
                <div key={i} className="rounded-lg border border-stone-200 p-3 text-sm print:break-inside-avoid">
                  <p className="font-semibold">
                    {u.label}
                    {u.model ? `: ${u.model}` : ""}
                  </p>
                  <p className="text-xs text-stone-500">
                    {u.serial ? `Serial ${u.serial}` : "Serial not recorded"} · {u.outputKw ? `${u.outputKw} kW output at inspection` : "Output not recorded"}
                  </p>
                  <UnitChecks checks={u.checks} defs={INVERTER_CHECKS} />
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="mt-6">
          <h2 className="text-base font-semibold">Batteries{batteries.length ? ` (${batteries.length})` : ""}</h2>
          {batteries.length === 0 ? (
            <p className="mt-1 text-sm text-stone-600">No battery installed at this site.</p>
          ) : (
            <div className="mt-2 space-y-3">
              {batteries.map((u, i) => (
                <div key={i} className="rounded-lg border border-stone-200 p-3 text-sm print:break-inside-avoid">
                  <p className="font-semibold">
                    {u.label}
                    {u.model ? `: ${u.model}` : ""}
                  </p>
                  <p className="text-xs text-stone-500">
                    {[u.capacityKwh && `${u.capacityKwh} kWh`, u.voltageV && `${u.voltageV} V`, u.socPercent && `${u.socPercent}% charge`, u.tempC && `${u.tempC} C`].filter(Boolean).join(" · ") || "No readings recorded"}
                  </p>
                  <UnitChecks checks={u.checks} defs={BATTERY_CHECKS} />
                </div>
              ))}
            </div>
          )}
        </section>

        {(photos.length > 0 || videos.length > 0) && (
          <section className="mt-6">
            <h2 className="text-base font-semibold">Photo evidence</h2>
            {photos.length > 0 && (
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photos.map((m, i) => (
                  <figure key={m.url + i} className="print:break-inside-avoid">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.caption || MEDIA_KIND_LABEL[m.kind]} className="aspect-[4/3] w-full rounded-lg border border-stone-200 object-cover" />
                    <figcaption className="mt-1 text-xs text-stone-600">
                      <span className="font-semibold">{MEDIA_KIND_LABEL[m.kind]}.</span> {m.caption}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            {videos.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">
                {videos.map((v, i) => (
                  <li key={v.url + i}>
                    <a href={`${origin}${v.url}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-violet-700 underline">
                      <ExternalLink className="h-4 w-4 print:hidden" /> Watch video: {v.caption || MEDIA_KIND_LABEL[v.kind]}
                    </a>
                    <span className="hidden text-xs text-stone-500 print:inline"> ({origin}{v.url})</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <footer className="mt-8 border-t border-stone-200 pt-3 text-xs text-stone-500">
          Prepared by Solar Pixel from an on-site visual and electrical inspection. This report reflects conditions on the day of inspection.
        </footer>
      </article>
    </div>
  );
}

function UnitChecks({ checks, defs }: { checks: { id: string; result: "OK" | "ISSUE" | "NA"; remark: string }[]; defs: readonly { id: string; label: string }[] }) {
  return (
    <table className="mt-2 w-full border-collapse text-sm">
      <tbody>
        {checks.map((c) => (
          <tr key={c.id} className="border-t border-stone-200 align-top">
            <td className="py-1.5 pr-2">
              {defs.find((d) => d.id === c.id)?.label ?? c.id}
              {c.remark ? <span className="block text-xs text-stone-600">{c.remark}</span> : null}
            </td>
            <td className="w-24 py-1.5 text-right">
              <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${c.result === "OK" ? "bg-emerald-100 text-emerald-800" : c.result === "ISSUE" ? "bg-red-600 text-white" : "bg-stone-200 text-stone-700"}`}>{RESULT_LABEL[c.result]}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-stone-500">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
