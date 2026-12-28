"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { ArrowLeft, Check, Download, Pencil, ImageIcon, Link2, Loader2, MessageCircle } from "lucide-react";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { EditPanel } from "./EditPanel";
import { ReportView } from "@/components/inspections/ReportView";
import { internalFetch, type ApiJson } from "@/lib/internal/access";
import { printReport } from "@/lib/inspections/printReport";
import { scoreInspection } from "@/lib/inspections/scoring";
import type { InspectionDTO } from "@/lib/inspections/checklist";

export default function InspectionReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { onUnauthorized } = useAdminAuth();
  const [data, setData] = useState<InspectionDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);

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
      <div className="mx-auto max-w-3xl p-4 sm:p-6">
        <p className="mb-3 text-sm text-stone-700">
          Not submitted yet. <Link href="/admin/inspections" className="underline">Back to inspections</Link>
        </p>
        <EditPanel
          data={data}
          onClose={() => undefined}
          onSaved={(d) => {
            setData(d);
          }}
        />
      </div>
    );

  const score = scoreInspection(data);
  const link = `${window.location.origin}/report/${data.reportToken}`;
  const waText = `Assalam o Alaikum ${data.customerName}, your Solar Pixel inspection report is ready.${score.overall !== null ? ` System score: ${score.overall}/100 (${score.grade}).` : ""} View it here: ${link}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      window.prompt("Copy this customer link", link);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 print:max-w-none print:p-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/admin/inspections" className="flex items-center gap-1.5 text-sm text-stone-600 hover:text-stone-900">
          <ArrowLeft className="h-4 w-4" /> All inspections
        </Link>
        <div className="flex gap-2">
        <button type="button" onClick={() => setEditing((v) => !v)} className="flex h-10 items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 hover:bg-stone-50">
          <Pencil className="h-4 w-4" /> {editing ? "Close editor" : "Edit"}
        </button>
        <button type="button" onClick={() => printReport(data.ticketCode)} className="flex h-10 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-medium text-white hover:bg-violet-800">
          <Download className="h-4 w-4" /> Download PDF
        </button>
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-2 rounded-xl border border-stone-200 bg-white p-3 print:hidden">
        <p className="w-full text-xs font-medium text-stone-600">Share</p>
        <button type="button" onClick={() => void copyLink()} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-700 hover:bg-stone-50">
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Link2 className="h-4 w-4" />} {copied ? "Copied" : "Copy customer link"}
        </button>
        <a href={`https://wa.me/?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer" className="flex h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700">
          <MessageCircle className="h-4 w-4" /> Share on WhatsApp
        </a>
        <a href={`/report/${data.reportToken}/card`} download={`Solar-Pixel-Inspection-Ticket-${data.ticketCode}.png`} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-700 hover:bg-stone-50">
          <ImageIcon className="h-4 w-4" /> Download ticket image
        </a>
        <a href={link} target="_blank" rel="noreferrer" className="flex h-10 items-center rounded-lg px-3 text-sm text-violet-700 underline">
          Preview customer page
        </a>
      </div>
      {editing && (
        <EditPanel
          data={data}
          onClose={() => setEditing(false)}
          onSaved={(d) => {
            setData(d);
            setEditing(false);
          }}
        />
      )}
      <ReportView data={data} />
    </div>
  );
}
