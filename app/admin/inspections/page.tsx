"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, ClipboardCopy, FileText, Loader2, Plus, RefreshCw } from "lucide-react";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { internalFetch, type ApiJson } from "@/lib/internal/access";
import { OVERALL_STATUS_LABEL, type InspectionDTO } from "@/lib/inspections/checklist";
import { scoreInspection } from "@/lib/inspections/scoring";

const CARD = "rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5";
const FIELD =
  "w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2.5 text-sm text-stone-900 outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-200";

const EMPTY = { customerName: "", siteAddress: "", systemSizeKw: "", inverterModel: "", scheduledDate: "", installerName: "", panelBrand: "", panelWattageW: "", panelCount: "" };

function fieldLink(code: string) {
  return `${window.location.origin}/inspect?code=${code}`;
}

export default function AdminInspectionsPage() {
  const { onUnauthorized } = useAdminAuth();
  const [items, setItems] = useState<InspectionDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await internalFetch("ADMIN", "/api/admin/inspections");
      if (res.status === 401) return onUnauthorized();
      const data = (await res.json()) as ApiJson<{ inspections?: InspectionDTO[] }>;
      if (!res.ok) throw new Error(data.error ?? "Could not load inspections.");
      setItems(data.inspections ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load inspections.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const res = await internalFetch("ADMIN", "/api/admin/inspections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (res.status === 401) return onUnauthorized();
      const data = (await res.json()) as ApiJson<{ inspection?: InspectionDTO }>;
      if (!res.ok || !data.inspection) throw new Error(data.error ?? "Could not create the ticket.");
      setItems((list) => [data.inspection!, ...(list ?? [])]);
      setForm(EMPTY);
      setShowForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create the ticket.");
    } finally {
      setSaving(false);
    }
  }

  async function copyLink(code: string, customerToken?: string) {
    const link = customerToken ? `${window.location.origin}/report/${customerToken}` : fieldLink(code);
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      window.prompt("Copy this field link", link);
    }
    const mark = customerToken ? `r:${code}` : code;
    setCopied(mark);
    setTimeout(() => setCopied((c) => (c === mark ? null : c)), 2000);
  }

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-stone-900">Field Inspections</h1>
          <p className="text-sm text-stone-600">Plan a visit, send the field link, then print the customer report.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-700 hover:bg-stone-50">
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
          <button type="button" onClick={() => setShowForm((s) => !s)} className="flex h-10 items-center gap-1.5 rounded-lg bg-violet-700 px-3 text-sm font-medium text-white hover:bg-violet-800">
            <Plus className="h-4 w-4" /> Plan a visit
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={create} className={`${CARD} grid gap-3 sm:grid-cols-2`}>
          <Labeled label="Customer name" id="i-name">
            <input id="i-name" className={FIELD} value={form.customerName} onChange={set("customerName")} required />
          </Labeled>
          <Labeled label="System size (kW)" id="i-kw">
            <input id="i-kw" className={FIELD} inputMode="decimal" value={form.systemSizeKw} onChange={set("systemSizeKw")} required />
          </Labeled>
          <div className="sm:col-span-2">
            <Labeled label="Site address" id="i-addr">
              <input id="i-addr" className={FIELD} value={form.siteAddress} onChange={set("siteAddress")} required />
            </Labeled>
          </div>
          <Labeled label="Inverter model" id="i-inv">
            <input id="i-inv" className={FIELD} value={form.inverterModel} onChange={set("inverterModel")} required />
          </Labeled>
          <Labeled label="Scheduled date" id="i-date">
            <input id="i-date" type="date" className={FIELD} value={form.scheduledDate} onChange={set("scheduledDate")} required />
          </Labeled>
          <div className="sm:col-span-2">
            <Labeled label="3rd-party installer (optional)" id="i-installer">
              <input id="i-installer" className={FIELD} value={form.installerName} onChange={set("installerName")} />
            </Labeled>
          </div>
          <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
            <Labeled label="Panel brand (optional)" id="i-pb">
              <input id="i-pb" className={FIELD} value={form.panelBrand} onChange={set("panelBrand")} />
            </Labeled>
            <Labeled label="Panel rating (W each)" id="i-pw">
              <input id="i-pw" className={FIELD} inputMode="numeric" value={form.panelWattageW} onChange={set("panelWattageW")} />
            </Labeled>
            <Labeled label="Number of panels" id="i-pc">
              <input id="i-pc" className={FIELD} inputMode="numeric" value={form.panelCount} onChange={set("panelCount")} />
            </Labeled>
          </div>
          {formError && (
            <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2">
              {formError}
            </p>
          )}
          <div className="sm:col-span-2">
            <button type="submit" disabled={saving} className="flex h-10 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-60">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Create ticket
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}

      {items === null && !error ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading
        </div>
      ) : items && items.length === 0 ? (
        <div className={`${CARD} text-center text-sm text-stone-600`}>No inspections yet. Use Plan a visit to create the first ticket.</div>
      ) : (
        <ul className="space-y-3">
          {items?.map((i) => (
            <li key={i.id} className={CARD}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs tracking-wider text-stone-500">{i.ticketCode}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${i.status === "COMPLETED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}
                    >
                      {i.status === "COMPLETED" ? "Completed" : "Planned"}
                    </span>
                    {i.overallStatus && <span className="text-xs text-stone-600">{OVERALL_STATUS_LABEL[i.overallStatus]}</span>}
                    {i.status === "COMPLETED" && <ScoreChip i={i} />}
                  </div>
                  <p className="mt-1 font-medium text-stone-900">{i.customerName}</p>
                  <p className="text-sm text-stone-600">
                    {i.siteAddress} · {i.systemSizeKw} kW · {i.inverterModel}
                  </p>
                  <p className="text-xs text-stone-500">
                    Scheduled {new Date(i.scheduledDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    {i.installerName ? ` · Installer: ${i.installerName}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void copyLink(i.ticketCode)} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-700 hover:bg-stone-50">
                    {copied === i.ticketCode ? <Check className="h-4 w-4 text-emerald-600" /> : <ClipboardCopy className="h-4 w-4" />}
                    {copied === i.ticketCode ? "Copied" : "Copy Field Link"}
                  </button>
                  {i.status === "COMPLETED" && (
                    <button type="button" onClick={() => void copyLink(i.ticketCode, i.reportToken)} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-700 hover:bg-stone-50">
                      {copied === `r:${i.ticketCode}` ? <Check className="h-4 w-4 text-emerald-600" /> : <ClipboardCopy className="h-4 w-4" />}
                      {copied === `r:${i.ticketCode}` ? "Copied" : "Copy customer link"}
                    </button>
                  )}
                  {i.status === "COMPLETED" && (
                    <Link href={`/admin/inspections/${i.id}`} className="flex h-10 items-center gap-1.5 rounded-lg bg-violet-700 px-3 text-sm font-medium text-white hover:bg-violet-800">
                      <FileText className="h-4 w-4" /> View / Download PDF Report
                    </Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ScoreChip({ i }: { i: InspectionDTO }) {
  const sc = scoreInspection(i);
  if (sc.overall === null) return null;
  const tone = sc.tone === "green" ? "bg-emerald-600" : sc.tone === "amber" ? "bg-amber-500" : "bg-red-600";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold text-white ${tone}`}>Score {sc.overall}/100 · {sc.grade}</span>;
}

function Labeled({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-stone-600">
        {label}
      </label>
      {children}
    </div>
  );
}
