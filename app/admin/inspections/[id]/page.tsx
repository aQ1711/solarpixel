"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { ArrowLeft, Download, ExternalLink, Loader2, Star } from "lucide-react";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { internalFetch, type ApiJson } from "@/lib/internal/access";
import {
  CHECKLIST_ITEMS,
  MEDIA_KIND_LABEL,
  OVERALL_STATUS_LABEL,
  PRIORITY_LABEL,
  PRIORITY_RANK,
  READING_FIELDS,
  RESULT_LABEL,
  type DefectPriority,
  type InspectionDTO,
} from "@/lib/inspections/checklist";

const STATUS_STYLE = {
  SAFE: "bg-emerald-100 text-emerald-800 border-emerald-300",
  MINOR: "bg-amber-100 text-amber-900 border-amber-300",
  CRITICAL: "bg-red-100 text-red-800 border-red-300",
} as const;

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
  const defects = checklist
    .filter((c) => c.result === "ISSUE")
    .map((c) => ({ ...c, priority: CHECKLIST_ITEMS.find((i) => i.id === c.id)?.priority ?? "MEDIUM" }))
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  const counts = { OK: 0, ISSUE: 0, NA: 0 };
  checklist.forEach((c) => (counts[c.result] += 1));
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
                <li key={d.id} className="rounded-lg border-2 border-red-300 bg-red-50 p-3 print:break-inside-avoid">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-red-800">{i + 1}.</span>
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${PRIORITY_STYLE[d.priority]}`}>{PRIORITY_LABEL[d.priority]}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium">{d.label}</p>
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

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-stone-500">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
