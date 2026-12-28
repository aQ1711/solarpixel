"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { internalFetch, type ApiJson } from "@/lib/internal/access";
import {
  BATTERY_CHECKS,
  CHECKLIST_ITEMS,
  INVERTER_CHECKS,
  READING_FIELDS,
  RECOMMENDATION_CATEGORIES,
  RECOMMENDATION_LABEL,
  SHORT_LABEL,
  type BatteryUnit,
  type CheckResult,
  type InspectionDTO,
  type InverterUnit,
  type Recommendation,
  type UnitCheck,
} from "@/lib/inspections/checklist";

/**
 * Super Admin corrections. Ticket details can be changed on any ticket; the
 * findings (check results and remarks, unit checks, readings, inspector note)
 * and photo removal only once the ticket has been submitted. Score and status
 * are recalculated on the server after every save.
 */

/** One-tap starting points; the admin edits the wording before saving. */
const QUICK: Recommendation[] = [
  { category: "WIRING", title: "Tidy and label the DB box wiring", detail: "Loose cables should be bundled, clipped and labelled so faults are quick and safe to trace." },
  { category: "SAFETY", title: "Add surge protection and a lightning arrestor", detail: "Protects the inverters and battery from voltage spikes and lightning." },
  { category: "SYSTEM", title: "New system", detail: "" },
];

const field = "h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-200";
const RESULTS: { v: CheckResult; label: string }[] = [
  { v: "OK", label: "OK" },
  { v: "ISSUE", label: "Issue" },
  { v: "NA", label: "N/A" },
];

function ResultPick({ value, onChange }: { value: CheckResult; onChange: (v: CheckResult) => void }) {
  return (
    <div className="inline-flex shrink-0 overflow-hidden rounded-lg border border-stone-300">
      {RESULTS.map((r) => (
        <button
          key={r.v}
          type="button"
          onClick={() => onChange(r.v)}
          className={`h-9 px-3 text-xs font-semibold ${value === r.v ? (r.v === "ISSUE" ? "bg-red-600 text-white" : r.v === "OK" ? "bg-emerald-600 text-white" : "bg-stone-500 text-white") : "bg-white text-stone-600 hover:bg-stone-50"}`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

function CheckRow({ label, check, onChange }: { label: string; check: UnitCheck; onChange: (c: UnitCheck) => void }) {
  return (
    <div className="grid gap-2 border-b border-stone-100 py-2 sm:grid-cols-[1fr_auto_1.4fr] sm:items-center">
      <p className="text-sm font-medium text-stone-800">{label}</p>
      <ResultPick value={check.result} onChange={(result) => onChange({ ...check, result })} />
      <input className={field} placeholder="Remark" maxLength={300} value={check.remark} onChange={(e) => onChange({ ...check, remark: e.target.value })} />
    </div>
  );
}

export function EditPanel({ data, onSaved, onClose }: { data: InspectionDTO; onSaved: (d: InspectionDTO) => void; onClose: () => void }) {
  const completed = data.status === "COMPLETED";
  const [details, setDetails] = useState({
    customerName: data.customerName,
    siteAddress: data.siteAddress,
    systemSizeKw: String(data.systemSizeKw),
    inverterModel: data.inverterModel,
    scheduledDate: data.scheduledDate.slice(0, 10),
    installerName: data.installerName ?? "",
    panelBrand: data.panelBrand ?? "",
    panelWattageW: data.panelWattageW ? String(data.panelWattageW) : "",
    panelCount: data.panelCount ? String(data.panelCount) : "",
  });
  const [checklist, setChecklist] = useState<UnitCheck[]>(() =>
    CHECKLIST_ITEMS.map((d) => {
      const e = data.checklist?.find((c) => c.id === d.id);
      return { id: d.id, result: e?.result ?? "NA", remark: e?.remark ?? "" };
    }),
  );
  const [inverters, setInverters] = useState<InverterUnit[]>(data.inverters ?? []);
  const [batteries, setBatteries] = useState<BatteryUnit[]>(data.batteries ?? []);
  const [readings, setReadings] = useState<Record<string, string>>({ ...(data.readings ?? {}) } as Record<string, string>);
  const [inspectorName, setInspectorName] = useState(data.inspectorName ?? "");
  const [notes, setNotes] = useState(data.notes ?? "");
  const [recs, setRecs] = useState<Recommendation[]>(data.recommendations ?? []);
  const [removed, setRemoved] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setUnitCheck = <T extends { checks: UnitCheck[] }>(list: T[], set: (l: T[]) => void, ui: number, c: UnitCheck) =>
    set(list.map((u, i) => (i === ui ? { ...u, checks: u.checks.map((x) => (x.id === c.id ? c : x)) } : u)));

  const blankChecks = (defs: readonly { id: string }[]): UnitCheck[] => defs.map((d) => ({ id: d.id, result: "OK", remark: "" }));
  // Photos are tied to a unit by its position, so only the last unit can be removed (its photos go with it).
  const dropUnitPhotos = (prefix: string) =>
    setRemoved((r) => [...r, ...(data.media ?? []).filter((m) => m.point?.startsWith(prefix) && !r.includes(m.url)).map((m) => m.url)]);
  const addInverter = () => setInverters([...inverters, { label: `Inverter ${inverters.length + 1}`, model: "", serial: "", ratedKw: "", outputKw: "", checks: blankChecks(INVERTER_CHECKS) }]);
  const addBattery = () => setBatteries([...batteries, { label: `Battery ${batteries.length + 1}`, model: "", capacityKwh: "", voltageV: "", socPercent: "", tempC: "", checks: blankChecks(BATTERY_CHECKS) }]);
  const removeLastInverter = () => {
    dropUnitPhotos(`inv${inverters.length - 1}:`);
    setInverters(inverters.slice(0, -1));
  };
  const removeLastBattery = () => {
    dropUnitPhotos(`bat${batteries.length - 1}:`);
    setBatteries(batteries.slice(0, -1));
  };

  async function save() {
    setSaving(true);
    setError(null);
    const body: Record<string, unknown> = { ...details };
    if (completed) {
      Object.assign(body, { checklist, inverters, batteries, readings, inspectorName, notes, recommendations: recs.filter((x) => x.title.trim()) });
      if (removed.length) body.removeMedia = removed;
    }
    try {
      const res = await internalFetch("ADMIN", `/api/admin/inspections/${data.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as ApiJson<{ inspection?: InspectionDTO }>;
      if (!res.ok || !json.inspection) throw new Error(json.error ?? "Could not save the changes.");
      onSaved(json.inspection);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the changes.");
    } finally {
      setSaving(false);
    }
  }

  const photos = (data.media ?? []).filter((m) => !m.isVideo && !removed.includes(m.url));
  const D = (k: keyof typeof details) => ({ value: details[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDetails({ ...details, [k]: e.target.value }) });

  return (
    <div className="mb-4 rounded-xl border border-violet-200 bg-white p-4 print:hidden">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold text-stone-900">Edit {completed ? "report" : "ticket"}</h2>
        <button type="button" onClick={onClose} aria-label="Close editor" className="flex h-10 w-10 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100">
          <X className="h-5 w-5" />
        </button>
      </div>

      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Ticket details</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-stone-600">Customer name<input className={field} {...D("customerName")} /></label>
        <label className="text-xs text-stone-600">Site address<input className={field} {...D("siteAddress")} /></label>
        <label className="text-xs text-stone-600">System size (kW)<input className={field} inputMode="decimal" {...D("systemSizeKw")} /></label>
        <label className="text-xs text-stone-600">Inverter model<input className={field} {...D("inverterModel")} /></label>
        <label className="text-xs text-stone-600">Visit date<input type="date" className={field} {...D("scheduledDate")} /></label>
        <label className="text-xs text-stone-600">Installer<input className={field} {...D("installerName")} /></label>
        <label className="text-xs text-stone-600">Panel brand<input className={field} {...D("panelBrand")} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-stone-600">Panel watts<input className={field} inputMode="numeric" {...D("panelWattageW")} /></label>
          <label className="text-xs text-stone-600">Panel count<input className={field} inputMode="numeric" {...D("panelCount")} /></label>
        </div>
      </div>

      {completed && (
        <>
          <p className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">Site checks</p>
          {checklist.map((c, i) => (
            <CheckRow key={c.id} label={SHORT_LABEL[c.id] ?? c.id} check={c} onChange={(n) => setChecklist(checklist.map((x, j) => (j === i ? n : x)))} />
          ))}

          {inverters.map((u, ui) => (
            <div key={`i${ui}`} className="mt-4">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{u.label || `Inverter ${ui + 1}`}</p>
                {ui === inverters.length - 1 && inverters.length > 1 && (
                  <button type="button" onClick={removeLastInverter} className="flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-red-700 hover:bg-red-50">
                    <Trash2 className="h-4 w-4" /> Remove
                  </button>
                )}
              </div>
              <div className="mb-1 grid gap-2 sm:grid-cols-2">
                <input className={field} placeholder="Model" value={u.model} onChange={(e) => setInverters(inverters.map((x, i) => (i === ui ? { ...x, model: e.target.value } : x)))} />
                <input className={field} placeholder="Serial" value={u.serial} onChange={(e) => setInverters(inverters.map((x, i) => (i === ui ? { ...x, serial: e.target.value } : x)))} />
                <input className={field} inputMode="decimal" placeholder="Rated size (kW)" value={u.ratedKw ?? ""} onChange={(e) => setInverters(inverters.map((x, i) => (i === ui ? { ...x, ratedKw: e.target.value } : x)))} />
              </div>
              {INVERTER_CHECKS.map((d) => (
                <CheckRow key={d.id} label={SHORT_LABEL[d.id] ?? d.label} check={u.checks.find((c) => c.id === d.id)!} onChange={(n) => setUnitCheck(inverters, setInverters, ui, n)} />
              ))}
            </div>
          ))}

          {batteries.map((u, ui) => (
            <div key={`b${ui}`} className="mt-4">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{u.label || `Battery ${ui + 1}`}</p>
                {ui === batteries.length - 1 && (
                  <button type="button" onClick={removeLastBattery} className="flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-red-700 hover:bg-red-50">
                    <Trash2 className="h-4 w-4" /> Remove
                  </button>
                )}
              </div>
              <input className={`${field} mb-1`} placeholder="Model" value={u.model} onChange={(e) => setBatteries(batteries.map((x, i) => (i === ui ? { ...x, model: e.target.value } : x)))} />
              {BATTERY_CHECKS.map((d) => (
                <CheckRow key={d.id} label={SHORT_LABEL[d.id] ?? d.label} check={u.checks.find((c) => c.id === d.id)!} onChange={(n) => setUnitCheck(batteries, setBatteries, ui, n)} />
              ))}
            </div>
          ))}

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={addInverter} disabled={inverters.length >= 12} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              <Plus className="h-4 w-4" /> Add inverter
            </button>
            <button type="button" onClick={addBattery} disabled={batteries.length >= 24} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              <Plus className="h-4 w-4" /> Add battery
            </button>
            {batteries.length === 0 && <p className="self-center text-xs text-stone-500">No battery on this report.</p>}
          </div>

          <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">Readings</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {READING_FIELDS.map((f) => (
              <label key={f.key} className="text-xs text-stone-600">
                {f.label} ({f.unit})
                <input className={field} inputMode="decimal" value={readings[f.key] ?? ""} onChange={(e) => setReadings({ ...readings, [f.key]: e.target.value })} />
              </label>
            ))}
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_2fr]">
            <label className="text-xs text-stone-600">Inspector name<input className={field} value={inspectorName} onChange={(e) => setInspectorName(e.target.value)} /></label>
            <label className="text-xs text-stone-600">
              Inspector note
              <textarea className={`${field} h-24 py-2`} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>

          <p className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">Recommendations for the customer</p>
          {recs.map((x, i) => (
            <div key={i} className="mb-2 grid gap-2 rounded-lg border border-stone-200 p-2 sm:grid-cols-[9rem_1fr_auto]">
              <select className={field} value={x.category} onChange={(e) => setRecs(recs.map((y, j) => (j === i ? { ...y, category: e.target.value as Recommendation["category"] } : y)))}>
                {RECOMMENDATION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {RECOMMENDATION_LABEL[c]}
                  </option>
                ))}
              </select>
              <input className={field} placeholder="Title, for example: Tidy and label the DB box wiring" maxLength={120} value={x.title} onChange={(e) => setRecs(recs.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)))} />
              <button type="button" aria-label="Remove recommendation" onClick={() => setRecs(recs.filter((_, j) => j !== i))} className="flex h-10 w-10 items-center justify-center rounded-lg text-red-700 hover:bg-red-50">
                <Trash2 className="h-4 w-4" />
              </button>
              <textarea className={`${field} h-20 py-2 sm:col-span-3`} placeholder="Why, and what to do (optional)" maxLength={600} value={x.detail} onChange={(e) => setRecs(recs.map((y, j) => (j === i ? { ...y, detail: e.target.value } : y)))} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={recs.length >= 20} onClick={() => setRecs([...recs, { category: "WIRING", title: "", detail: "" }])} className="flex h-10 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50">
              <Plus className="h-4 w-4" /> Add recommendation
            </button>
            {QUICK.map((q) => (
              <button key={q.title} type="button" disabled={recs.length >= 20} onClick={() => setRecs([...recs, q])} className="h-10 rounded-lg bg-stone-100 px-3 text-xs font-medium text-stone-700 hover:bg-stone-200 disabled:opacity-50">
                + {q.title}
              </button>
            ))}
          </div>

          {photos.length > 0 && (
            <>
              <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-stone-500">Photos (tap the X to take one off the report)</p>
              <div className="flex flex-wrap gap-2">
                {photos.map((m) => (
                  <div key={m.url} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.point ?? m.caption} className="h-16 w-20 rounded-md object-cover" />
                    <button
                      type="button"
                      aria-label="Remove this photo from the report"
                      onClick={() => setRemoved([...removed, m.url])}
                      className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex items-center gap-2">
        <button type="button" onClick={() => void save()} disabled={saving} className="flex h-11 items-center gap-2 rounded-lg bg-violet-700 px-5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save changes
        </button>
        <button type="button" onClick={onClose} className="h-11 rounded-lg border border-stone-300 px-4 text-sm text-stone-700 hover:bg-stone-50">
          Cancel
        </button>
        {completed && <p className="text-xs text-stone-500">The score and status are recalculated when you save.</p>}
      </div>
    </div>
  );
}
