"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { Camera, CheckCircle2, Film, Loader2, Plus, Star, X } from "lucide-react";
import {
  BATTERY_CHECKS,
  INVERTER_CHECKS,
  CHECKLIST_ITEMS,
  OVERALL_STATUS_LABEL,
  READING_FIELDS,
  type CheckResult,
  type OverallStatus,
  type PublicInspectionDTO,
  type ReadingKey,
} from "@/lib/inspections/checklist";

const CARD = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";
const INPUT =
  "h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-[#E07A47] focus:outline-none focus:ring-2 focus:ring-[#E07A47]/25";
const BTN_PRIMARY =
  "flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#E07A47] px-4 text-base font-semibold text-white transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60";

type Answer = { result: CheckResult | null; remark: string };
type UnitAnswers = Record<string, Answer>;
interface InverterState {
  key: number;
  model: string;
  serial: string;
  outputKw: string;
  checks: UnitAnswers;
}
interface BatteryState {
  key: number;
  model: string;
  capacityKwh: string;
  voltageV: string;
  socPercent: string;
  tempC: string;
  checks: UnitAnswers;
}
const blankChecks = (defs: readonly { id: string }[]): UnitAnswers => Object.fromEntries(defs.map((d) => [d.id, { result: null, remark: "" }]));
interface DefectFile {
  key: number;
  file: File;
  caption: string;
}

export default function InspectClient() {
  const params = useSearchParams();
  const urlCode = params.get("code");
  const [code, setCode] = useState<string | null>(urlCode ? urlCode.trim().toUpperCase() : null);
  const [codeInput, setCodeInput] = useState("");
  const [visit, setVisit] = useState<PublicInspectionDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    fetch(`/api/inspect/${encodeURIComponent(code)}`)
      .then(async (res) => {
        const data = (await res.json()) as { inspection?: PublicInspectionDTO; error?: string };
        if (cancelled) return;
        if (!res.ok || !data.inspection) {
          setVisit(null);
          setLoadError(data.error ?? "We could not open that ticket.");
        } else setVisit(data.inspection);
      })
      .catch(() => !cancelled && setLoadError("No connection. Check your internet and try again."));
    return () => {
      cancelled = true;
    };
  }, [code]);

  function openCode(e: React.FormEvent) {
    e.preventDefault();
    const c = codeInput.trim().toUpperCase().replace(/\s+/g, "");
    if (!c) return;
    setLoadError(null);
    setVisit(null);
    setCode(c);
    window.history.replaceState(null, "", `/inspect?code=${encodeURIComponent(c)}`);
  }

  return (
    <main className="min-h-dvh bg-[#FAF8F5] pb-24 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <span className="text-base font-semibold tracking-tight">Solar Pixel</span>
          <span className="text-sm text-slate-500">Field inspection</span>
        </div>
      </header>

      <div className="mx-auto max-w-xl space-y-4 px-4 pt-4">
        {!code || (loadError && !visit) ? (
          <form onSubmit={openCode} className={`${CARD} space-y-3`}>
            <h1 className="text-xl font-semibold">Enter your ticket code</h1>
            <p className="text-sm text-slate-600">You will find it in the message or link you were sent. It starts with INS-.</p>
            <label htmlFor="ticket-code" className="block text-sm font-medium text-slate-700">
              Ticket code
            </label>
            <input
              id="ticket-code"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="INS-XXXXXXXXXX"
              autoCapitalize="characters"
              autoComplete="off"
              className={`${INPUT} font-mono uppercase tracking-wider`}
            />
            {loadError && (
              <p role="alert" className="text-sm font-medium text-red-700">
                {loadError}
              </p>
            )}
            <button type="submit" className={BTN_PRIMARY}>
              Open inspection
            </button>
          </form>
        ) : !visit ? (
          <div className="flex items-center justify-center gap-2 py-16 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Opening your ticket
          </div>
        ) : visit.status === "COMPLETED" ? (
          <Done title="This inspection is already submitted" visit={visit} />
        ) : (
          <FieldForm visit={visit} />
        )}
      </div>
    </main>
  );
}

function Done({ title, visit }: { title: string; visit: PublicInspectionDTO }) {
  return (
    <div className={`${CARD} space-y-2 text-center`}>
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-sm text-slate-600">
        Ticket {visit.ticketCode} for {visit.customerName}. The Solar Pixel office will prepare the customer report.
      </p>
    </div>
  );
}

function FieldForm({ visit }: { visit: PublicInspectionDTO }) {
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i.id, { result: null, remark: "" }])),
  );
  const [readings, setReadings] = useState<Record<ReadingKey, string>>(
    () => Object.fromEntries(READING_FIELDS.map((f) => [f.key, ""])) as Record<ReadingKey, string>,
  );
  const unitKey = useRef(1);
  const [inverters, setInverters] = useState<InverterState[]>(() => [
    { key: 0, model: visit.inverterModel, serial: "", outputKw: "", checks: blankChecks(INVERTER_CHECKS) },
  ]);
  const [batteryMode, setBatteryMode] = useState<"none" | "yes" | null>(null);
  const [batteries, setBatteries] = useState<BatteryState[]>([]);
  const [rating, setRating] = useState(0);
  const [overall, setOverall] = useState<OverallStatus | null>(null);
  const [inspector, setInspector] = useState("");
  const [notes, setNotes] = useState("");
  const [walkthrough, setWalkthrough] = useState<File | null>(null);
  const [inverterPhoto, setInverterPhoto] = useState<File | null>(null);
  const [dbPhoto, setDbPhoto] = useState<File | null>(null);
  const [defects, setDefects] = useState<DefectFile[]>([]);
  const defectKey = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const unanswered = CHECKLIST_ITEMS.filter((i) => !answers[i.id].result).length;
  const issueCount = CHECKLIST_ITEMS.filter((i) => answers[i.id].result === "ISSUE").length;

  const unitUnanswered =
    inverters.reduce((n, u) => n + INVERTER_CHECKS.filter((c) => !u.checks[c.id].result).length, 0) +
    (batteryMode === "yes" ? batteries.reduce((n, u) => n + BATTERY_CHECKS.filter((c) => !u.checks[c.id].result).length, 0) : 0);

  function addBattery() {
    setBatteries((l) => [...l, { key: (unitKey.current += 1), model: "", capacityKwh: "", voltageV: "", socPercent: "", tempC: "", checks: blankChecks(BATTERY_CHECKS) }]);
  }

  function setResult(id: string, result: CheckResult) {
    setAnswers((a) => ({ ...a, [id]: { ...a[id], result } }));
  }

  async function submit() {
    setError(null);
    if (unanswered > 0) return setError(`Answer every checklist item. ${unanswered} left.`);
    if (unitUnanswered > 0) return setError(`Answer every inverter and battery check. ${unitUnanswered} left.`);
    if (batteryMode === null) return setError("Say whether a battery is installed.");
    if (batteryMode === "yes" && batteries.length === 0) return setError("Add the battery, or choose No battery.");
    if (!rating) return setError("Give an overall star rating.");
    if (!overall) return setError("Choose the overall status.");
    if (inspector.trim().length < 2) return setError("Enter your name.");

    const files: { kind: string; file: File; caption: string }[] = [];
    if (walkthrough) files.push({ kind: "walkthrough", file: walkthrough, caption: "Full roof, structure and panel walkthrough" });
    if (inverterPhoto) files.push({ kind: "inverter", file: inverterPhoto, caption: "Inverter screen showing generation" });
    if (dbPhoto) files.push({ kind: "dbBox", file: dbPhoto, caption: "Open DB box: breakers and wiring" });
    defects.forEach((d) => files.push({ kind: "defect", file: d.file, caption: d.caption }));

    setProgress(0);
    try {
      // Is cloud storage set up here? On a laptop without it we fall back to a plain upload.
      const cfg = (await fetch(`/api/inspect/${encodeURIComponent(visit.ticketCode)}/upload`).then((r) => r.json())) as { enabled?: boolean };
      const form = new FormData();
      const media: Record<string, unknown>[] = [];

      if (cfg.enabled) {
        // Straight to storage, one file at a time, so a big video does not
        // hit the server's request size limit.
        const total = files.reduce((n, f) => n + f.file.size, 0) || 1;
        let done = 0;
        for (const f of files) {
          const safe = f.file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "file";
          const blob = await upload(`inspections/${visit.ticketCode}/${safe}`, f.file, {
            access: "public",
            handleUploadUrl: `/api/inspect/${encodeURIComponent(visit.ticketCode)}/upload`,
            multipart: f.file.size > 8 * 1024 * 1024,
            onUploadProgress: (e) => setProgress(Math.round(((done + (e.percentage / 100) * f.file.size) / total) * 100)),
          });
          done += f.file.size;
          media.push({ kind: f.kind, url: blob.url, isVideo: f.file.type.startsWith("video/"), caption: f.caption });
        }
      } else {
        files.forEach((f, i) => {
          form.append(`f_${i}`, f.file);
          media.push({ kind: f.kind, field: `f_${i}`, caption: f.caption });
        });
      }

      form.append(
        "payload",
        JSON.stringify({
          checklist: CHECKLIST_ITEMS.map((i) => ({ id: i.id, result: answers[i.id].result, remark: answers[i.id].remark })),
          inverters: inverters.map((u, i) => ({
            label: `Inverter ${i + 1}`,
            model: u.model,
            serial: u.serial,
            outputKw: u.outputKw,
            checks: INVERTER_CHECKS.map((c) => ({ id: c.id, result: u.checks[c.id].result, remark: u.checks[c.id].remark })),
          })),
          batteries:
            batteryMode === "yes"
              ? batteries.map((u, i) => ({
                  label: `Battery ${i + 1}`,
                  model: u.model,
                  capacityKwh: u.capacityKwh,
                  voltageV: u.voltageV,
                  socPercent: u.socPercent,
                  tempC: u.tempC,
                  checks: BATTERY_CHECKS.map((c) => ({ id: c.id, result: u.checks[c.id].result, remark: u.checks[c.id].remark })),
                }))
              : [],
          readings,
          rating,
          overallStatus: overall,
          inspectorName: inspector,
          notes,
          media,
        }),
      );
      const res = await fetch(`/api/inspect/${encodeURIComponent(visit.ticketCode)}`, { method: "POST", body: form });
      if (!res.ok) {
        let msg = "Could not submit. Please try again.";
        try {
          msg = ((await res.json()) as { error?: string }).error ?? msg;
        } catch {
          if (res.status === 413) msg = "The files are too large to send. Try a shorter video.";
        }
        setProgress(null);
        return setError(msg);
      }
      setProgress(null);
      setSubmitted(true);
      window.scrollTo({ top: 0 });
    } catch {
      setProgress(null);
      setError("Upload failed. Check your connection and press Submit again. Your answers are still here.");
    }
  }

  if (submitted) return <Done title="Inspection submitted. Thank you." visit={visit} />;

  const busy = progress !== null;
  const date = new Date(visit.scheduledDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  return (
    <>
      <section className={CARD}>
        <p className="font-mono text-xs tracking-wider text-slate-500">{visit.ticketCode}</p>
        <h1 className="mt-1 text-xl font-semibold">{visit.customerName}</h1>
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <Info label="Site address" value={visit.siteAddress} wide />
          <Info label="System size" value={`${visit.systemSizeKw} kW`} />
          <Info label="Scheduled" value={date} />
          <Info label="Inverter" value={visit.inverterModel} />
          <Info label="Installer" value={visit.installerName || "Not listed"} />
          {(visit.panelBrand || visit.panelWattageW || visit.panelCount) && (
            <Info
              label="Panels"
              value={[visit.panelCount ? `${visit.panelCount} x` : "", visit.panelBrand ?? "", visit.panelWattageW ? `${visit.panelWattageW} W` : ""].filter(Boolean).join(" ")}
              wide
            />
          )}
        </dl>
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-lg font-semibold">Checklist</h2>
          <span className="text-sm text-slate-500">{CHECKLIST_ITEMS.length - unanswered} of {CHECKLIST_ITEMS.length} done</span>
        </div>
        {CHECKLIST_ITEMS.map((item, idx) => {
          const a = answers[item.id];
          return (
            <div key={item.id} className={`${CARD} ${a.result === "ISSUE" ? "border-red-300 bg-red-50/40" : ""}`}>
              <p className="text-[15px] font-medium leading-snug">
                {idx + 1}. {item.label}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label={item.label}>
                <ResultButton active={a.result === "OK"} tone="ok" onClick={() => setResult(item.id, "OK")}>
                  OK
                </ResultButton>
                <ResultButton active={a.result === "ISSUE"} tone="issue" onClick={() => setResult(item.id, "ISSUE")}>
                  Issue Found
                </ResultButton>
                <ResultButton active={a.result === "NA"} tone="na" onClick={() => setResult(item.id, "NA")}>
                  N/A
                </ResultButton>
              </div>
              {a.result === "ISSUE" && (
                <p className="mt-2 text-xs font-medium text-red-700">Add a short remark and a close-up photo below.</p>
              )}
              <input
                value={a.remark}
                onChange={(e) => setAnswers((s) => ({ ...s, [item.id]: { ...s[item.id], remark: e.target.value } }))}
                placeholder="Remark (optional)"
                maxLength={300}
                aria-label={`Remark for ${item.label}`}
                className={`${INPUT} mt-3 h-11 text-[15px]`}
              />
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-lg font-semibold">Inverters</h2>
          <span className="text-sm text-slate-500">{inverters.length} on site</span>
        </div>
        {inverters.map((u, idx) => (
          <div key={u.key} className={`${CARD} space-y-3`}>
            <div className="flex items-center justify-between">
              <p className="font-semibold">Inverter {idx + 1}</p>
              {inverters.length > 1 && (
                <button type="button" onClick={() => setInverters((l) => l.filter((x) => x.key !== u.key))} className="h-10 rounded-lg px-3 text-sm font-medium text-red-700 hover:bg-red-50">
                  Remove
                </button>
              )}
            </div>
            <TextField label="Model" value={u.model} onChange={(v) => setInverters((l) => l.map((x) => (x.key === u.key ? { ...x, model: v } : x)))} />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Serial number" value={u.serial} onChange={(v) => setInverters((l) => l.map((x) => (x.key === u.key ? { ...x, serial: v } : x)))} />
              <TextField label="Output now (kW)" inputMode="decimal" value={u.outputKw} onChange={(v) => setInverters((l) => l.map((x) => (x.key === u.key ? { ...x, outputKw: v } : x)))} />
            </div>
            {INVERTER_CHECKS.map((c) => (
              <UnitCheckRow
                key={c.id}
                label={c.label}
                answer={u.checks[c.id]}
                onChange={(a) => setInverters((l) => l.map((x) => (x.key === u.key ? { ...x, checks: { ...x.checks, [c.id]: a } } : x)))}
              />
            ))}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setInverters((l) => [...l, { key: (unitKey.current += 1), model: "", serial: "", outputKw: "", checks: blankChecks(INVERTER_CHECKS) }])}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-[15px] font-medium text-slate-700 active:bg-slate-50"
        >
          <Plus className="h-5 w-5" /> Add another inverter
        </button>
      </section>

      <section className="space-y-3">
        <h2 className="px-1 text-lg font-semibold">Batteries</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Is a battery installed">
          {([
            ["none", "No battery"],
            ["yes", "Battery installed"],
          ] as const).map(([mode, text]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={batteryMode === mode}
              onClick={() => {
                setBatteryMode(mode);
                if (mode === "yes" && batteries.length === 0) addBattery();
              }}
              className={`h-12 rounded-xl border-2 text-[15px] font-semibold ${batteryMode === mode ? "border-[#E07A47] bg-[#E07A47] text-white" : "border-slate-300 bg-white text-slate-700"}`}
            >
              {text}
            </button>
          ))}
        </div>
        {batteryMode === "yes" && (
          <>
            {batteries.map((u, idx) => {
              const patch = (p: Partial<BatteryState>) => setBatteries((l) => l.map((x) => (x.key === u.key ? { ...x, ...p } : x)));
              return (
                <div key={u.key} className={`${CARD} space-y-3`}>
                  <div className="flex items-center justify-between">
                    <p className="font-semibold">Battery {idx + 1}</p>
                    {batteries.length > 1 && (
                      <button type="button" onClick={() => setBatteries((l) => l.filter((x) => x.key !== u.key))} className="h-10 rounded-lg px-3 text-sm font-medium text-red-700 hover:bg-red-50">
                        Remove
                      </button>
                    )}
                  </div>
                  <TextField label="Model" value={u.model} onChange={(v) => patch({ model: v })} />
                  <div className="grid grid-cols-2 gap-3">
                    <TextField label="Capacity (kWh)" inputMode="decimal" value={u.capacityKwh} onChange={(v) => patch({ capacityKwh: v })} />
                    <TextField label="Voltage (V)" inputMode="decimal" value={u.voltageV} onChange={(v) => patch({ voltageV: v })} />
                    <TextField label="Charge level (%)" inputMode="decimal" value={u.socPercent} onChange={(v) => patch({ socPercent: v })} />
                    <TextField label="Temperature (C)" inputMode="decimal" value={u.tempC} onChange={(v) => patch({ tempC: v })} />
                  </div>
                  {BATTERY_CHECKS.map((c) => (
                    <UnitCheckRow key={c.id} label={c.label} answer={u.checks[c.id]} onChange={(a) => patch({ checks: { ...u.checks, [c.id]: a } })} />
                  ))}
                </div>
              );
            })}
            <button type="button" onClick={addBattery} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-[15px] font-medium text-slate-700 active:bg-slate-50">
              <Plus className="h-5 w-5" /> Add another battery
            </button>
          </>
        )}
      </section>

      <section className={`${CARD} space-y-3`}>
        <h2 className="text-lg font-semibold">Electrical readings</h2>
        {READING_FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`r-${f.key}`} className="mb-1 block text-sm font-medium text-slate-700">
              {f.label} ({f.unit})
            </label>
            <input
              id={`r-${f.key}`}
              inputMode="decimal"
              value={readings[f.key]}
              onChange={(e) => setReadings((r) => ({ ...r, [f.key]: e.target.value }))}
              placeholder={f.unit}
              className={`${INPUT} tabular-nums`}
            />
          </div>
        ))}
      </section>

      <section className={`${CARD} space-y-4`}>
        <h2 className="text-lg font-semibold">Photos and videos</h2>
        <FilePick label="Full walkthrough video" hint="One video of the roof, structure and panels" accept="video/*" file={walkthrough} onFile={setWalkthrough} video />
        <FilePick label="Inverter screen photo" hint="Showing the current generation" accept="image/*" file={inverterPhoto} onFile={setInverterPhoto} />
        <FilePick label="Open DB box photo" hint="Breakers and wiring inside" accept="image/*" file={dbPhoto} onFile={setDbPhoto} />

        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Defect close-ups{issueCount > 0 ? ` (${issueCount} issue${issueCount > 1 ? "s" : ""} marked)` : ""}</p>
          {defects.map((d) => (
            <div key={d.key} className="flex items-center gap-2 rounded-xl border border-slate-200 p-2">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate text-xs text-slate-500">{d.file.name}</p>
                <input
                  value={d.caption}
                  onChange={(e) => setDefects((list) => list.map((x) => (x.key === d.key ? { ...x, caption: e.target.value } : x)))}
                  placeholder="What is this defect?"
                  maxLength={160}
                  aria-label="Defect caption"
                  className={`${INPUT} h-10 text-[15px]`}
                />
              </div>
              <button
                type="button"
                aria-label="Remove this file"
                onClick={() => setDefects((list) => list.filter((x) => x.key !== d.key))}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          ))}
          <label className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-[15px] font-medium text-slate-700 active:bg-slate-50">
            <Plus className="h-5 w-5" /> Add defect photo or video
            <input
              type="file"
              accept="image/*,video/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setDefects((list) => [...list, { key: (defectKey.current += 1), file: f, caption: "" }]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </section>

      <section className={`${CARD} space-y-4`}>
        <h2 className="text-lg font-semibold">Overall result</h2>
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Rating</p>
          <div className="flex gap-1" role="radiogroup" aria-label="Overall rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                onClick={() => setRating(n)}
                className="flex h-12 w-12 items-center justify-center rounded-xl"
              >
                <Star className={`h-9 w-9 ${n <= rating ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Overall status</p>
          <div className="grid gap-2" role="radiogroup" aria-label="Overall status">
            {(Object.keys(OVERALL_STATUS_LABEL) as OverallStatus[]).map((s) => {
              const on = overall === s;
              const tone =
                s === "SAFE" ? "border-emerald-600 bg-emerald-600 text-white" : s === "MINOR" ? "border-amber-500 bg-amber-500 text-white" : "border-red-600 bg-red-600 text-white";
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setOverall(s)}
                  className={`h-12 rounded-xl border-2 text-base font-semibold transition ${on ? tone : "border-slate-300 bg-white text-slate-700"}`}
                >
                  {OVERALL_STATUS_LABEL[s]}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <label htmlFor="notes" className="mb-1 block text-sm font-medium text-slate-700">
            Inspector notes and summary
          </label>
          <textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Anything the customer should know"
            className="w-full rounded-xl border border-slate-300 bg-white p-3 text-base focus:border-[#E07A47] focus:outline-none focus:ring-2 focus:ring-[#E07A47]/25"
          />
        </div>
        <div>
          <label htmlFor="inspector" className="mb-1 block text-sm font-medium text-slate-700">
            Your name
          </label>
          <input id="inspector" value={inspector} onChange={(e) => setInspector(e.target.value)} autoComplete="name" className={INPUT} />
        </div>
      </section>

      {error && (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-800">
          {error}
        </p>
      )}
      <button type="button" onClick={() => void submit()} disabled={busy} className={BTN_PRIMARY}>
        {busy ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin" /> Uploading {progress}%
          </>
        ) : (
          "Submit inspection"
        )}
      </button>
      {busy && <p className="text-center text-sm text-slate-600">Keep this page open until the upload finishes.</p>}
    </>
  );
}

function TextField({ label, value, onChange, inputMode }: { label: string; value: string; onChange: (v: string) => void; inputMode?: "decimal" }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} inputMode={inputMode} maxLength={60} className={`${INPUT} h-11 ${inputMode ? "tabular-nums" : ""}`} />
    </label>
  );
}

function UnitCheckRow({ label, answer, onChange }: { label: string; answer: Answer; onChange: (a: Answer) => void }) {
  return (
    <div className={`rounded-xl border p-3 ${answer.result === "ISSUE" ? "border-red-300 bg-red-50/40" : "border-slate-200"}`}>
      <p className="text-[15px] font-medium leading-snug">{label}</p>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label={label}>
        <ResultButton active={answer.result === "OK"} tone="ok" onClick={() => onChange({ ...answer, result: "OK" })}>
          OK
        </ResultButton>
        <ResultButton active={answer.result === "ISSUE"} tone="issue" onClick={() => onChange({ ...answer, result: "ISSUE" })}>
          Issue Found
        </ResultButton>
        <ResultButton active={answer.result === "NA"} tone="na" onClick={() => onChange({ ...answer, result: "NA" })}>
          N/A
        </ResultButton>
      </div>
      <input
        value={answer.remark}
        onChange={(e) => onChange({ ...answer, remark: e.target.value })}
        placeholder="Remark (optional)"
        maxLength={300}
        aria-label={`Remark for ${label}`}
        className={`${INPUT} mt-2 h-11 text-[15px]`}
      />
    </div>
  );
}

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-900">{value}</dd>
    </div>
  );
}

function ResultButton({
  active,
  tone,
  onClick,
  children,
}: {
  active: boolean;
  tone: "ok" | "issue" | "na";
  onClick: () => void;
  children: React.ReactNode;
}) {
  const on = tone === "ok" ? "border-emerald-600 bg-emerald-600 text-white" : tone === "issue" ? "border-red-600 bg-red-600 text-white" : "border-slate-600 bg-slate-600 text-white";
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`h-12 rounded-xl border-2 px-1 text-sm font-semibold transition active:scale-[0.98] ${active ? on : "border-slate-300 bg-white text-slate-700"}`}
    >
      {children}
    </button>
  );
}

function FilePick({
  label,
  hint,
  accept,
  file,
  onFile,
  video,
}: {
  label: string;
  hint: string;
  accept: string;
  file: File | null;
  onFile: (f: File | null) => void;
  video?: boolean;
}) {
  const Icon = video ? Film : Camera;
  return (
    <div>
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <p className="mb-2 text-xs text-slate-500">{hint}</p>
      {file ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-2">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
          <button type="button" aria-label={`Remove ${label}`} onClick={() => onFile(null)} className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-white">
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <label className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-[15px] font-medium text-slate-700 active:bg-slate-50">
          <Icon className="h-5 w-5" /> {video ? "Record or choose video" : "Take or choose photo"}
          <input
            type="file"
            accept={accept}
            className="sr-only"
            onChange={(e) => {
              onFile(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}
