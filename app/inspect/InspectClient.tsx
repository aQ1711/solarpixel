"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { Camera, CheckCircle2, Film, Loader2, Plus, X } from "lucide-react";
import {
  BATTERY_CHECKS,
  INVERTER_CHECKS,
  CHECKLIST_ITEMS,
  PHOTO_PROMPT,
  PHOTO_REQUIRED_ITEMS,
  READING_FIELDS,
  VOLTAGE_PHOTO_POINT,
  type CheckResult,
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
  ratedKw: string;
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
type FileStatus = "up" | "done" | "error" | "local";
interface Job {
  state: FileStatus;
  /** The file actually sent: photos are shrunk first. */
  file: File;
  loaded: number;
  url: string;
  promise: Promise<void>;
}
// Upload jobs live outside the component so they keep running whatever re-renders happen.
const jobs = new Map<File, Job>();
const storageChecks = new Map<string, Promise<boolean>>();
const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

const blankChecks = (defs: readonly { id: string }[]): UnitAnswers => Object.fromEntries(defs.map((d) => [d.id, { result: null, remark: "" }]));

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
          <Done title="Already submitted" visit={visit} />
        ) : (
          <FieldForm visit={visit} />
        )}
      </div>
    </main>
  );
}

function postForm(url: string, form: FormData, onProgress: (pct: number) => void): Promise<{ ok: boolean; status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(form);
  });
}

/** Resizes a photo to at most 1600 px on its long side as a JPEG. Returns the
 *  original if it is not an image, is already small, or the browser cannot decode it. */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 600 * 1024) {
      bmp.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

function Done({ title, visit }: { title: string; visit: PublicInspectionDTO }) {
  return (
    <div className={`${CARD} space-y-2 text-center`}>
      <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-sm text-slate-600">
        {visit.ticketCode}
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
    { key: 0, model: visit.inverterModel, serial: "", ratedKw: "", outputKw: "", checks: blankChecks(INVERTER_CHECKS) },
  ]);
  const [batteryMode, setBatteryMode] = useState<"none" | "yes" | null>(null);
  const [batteries, setBatteries] = useState<BatteryState[]>([]);
  const [inspector, setInspector] = useState("");
  const [notes, setNotes] = useState("");
  const [walkthrough, setWalkthrough] = useState<File | null>(null);
  const [inverterPhoto, setInverterPhoto] = useState<File | null>(null);
  // Photos by place: "site:earthing", "reading:voltage", "inv:<unit key>:<check>", "bat:<unit key>:<check>".
  const [photos, setPhotos] = useState<Record<string, File[]>>({});
  // Background uploads: every photo or video starts uploading the moment it is
  // taken, so Submit only has to wait for whatever is still in flight.
  const [fileStatus, setFileStatus] = useState<Record<string, FileStatus>>({});
  const storageEnabled = () => {
    let p = storageChecks.get(visit.ticketCode);
    if (!p) {
      p = fetch(`/api/inspect/${encodeURIComponent(visit.ticketCode)}/upload`)
        .then((r) => r.json())
        .then((c: { enabled?: boolean }) => Boolean(c.enabled))
        .catch(() => false);
      storageChecks.set(visit.ticketCode, p);
    }
    return p;
  };
  function startJob(file: File): Job {
    const existing = jobs.get(file);
    if (existing && existing.state !== "error") return existing;
    const key = fileKey(file);
    const job: Job = { state: "up", file, loaded: 0, url: "", promise: Promise.resolve() };
    const mark = (state: FileStatus) => {
      job.state = state;
      setFileStatus((m) => ({ ...m, [key]: state }));
    };
    job.promise = (async () => {
      try {
        job.file = await shrinkImage(file);
        if (!(await storageEnabled())) return mark("local");
        const safe = job.file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "file";
        const blob = await upload(`inspections/${visit.ticketCode}/${safe}`, job.file, {
          access: "public",
          handleUploadUrl: `/api/inspect/${encodeURIComponent(visit.ticketCode)}/upload`,
          multipart: job.file.size > 8 * 1024 * 1024,
          onUploadProgress: (e) => {
            job.loaded = (e.percentage / 100) * job.file.size;
          },
        });
        job.url = blob.url;
        job.loaded = job.file.size;
        mark("done");
      } catch {
        mark("error");
      }
    })();
    jobs.set(file, job);
    setFileStatus((m) => ({ ...m, [key]: "up" }));
    return job;
  }
  const setPhotosFor = (key: string) => (files: File[]) => {
    files.forEach((f) => startJob(f));
    setPhotos((p) => ({ ...p, [key]: files }));
  };
  const pickWalkthrough = (f: File | null) => {
    if (f) startJob(f);
    setWalkthrough(f);
  };
  const pickInverterPhoto = (f: File | null) => {
    if (f) startJob(f);
    setInverterPhoto(f);
  };
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [phase, setPhase] = useState("");
  const [showMissing, setShowMissing] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const unanswered = CHECKLIST_ITEMS.filter((i) => !answers[i.id].result).length;

  const unitUnanswered =
    inverters.reduce((n, u) => n + INVERTER_CHECKS.filter((c) => !u.checks[c.id].result).length, 0) +
    (batteryMode === "yes" ? batteries.reduce((n, u) => n + BATTERY_CHECKS.filter((c) => !u.checks[c.id].result).length, 0) : 0);

  function addBattery() {
    setBatteries((l) => [...l, { key: (unitKey.current += 1), model: "", capacityKwh: "", voltageV: "", socPercent: "", tempC: "", checks: blankChecks(BATTERY_CHECKS) }]);
  }

  function setResult(id: string, result: CheckResult) {
    setAnswers((a) => ({ ...a, [id]: { ...a[id], result } }));
  }

  /** Show the message and take the person straight to the field that needs attention. */
  function goTo(id: string, message: string) {
    setError(message);
    setShowMissing(true);
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (!el) return;
      // Short hops glide, long jumps (from the Submit button at the bottom) are instant.
      const far = Math.abs(el.getBoundingClientRect().top - window.innerHeight / 2) > 1200;
      el.scrollIntoView({ behavior: far ? "auto" : "smooth", block: "center" });
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.focus({ preventScroll: true });
    });
  }

  async function submit() {
    setError(null);
    const firstSite = CHECKLIST_ITEMS.find((i) => !answers[i.id].result);
    if (firstSite) return goTo(`chk-${firstSite.id}`, `Answer every checklist item. ${unanswered} left.`);
    for (const u of inverters) {
      const c = INVERTER_CHECKS.find((x) => !u.checks[x.id].result);
      if (c) return goTo(`inv-${u.key}-${c.id}`, `Answer every inverter check. ${unitUnanswered} left.`);
    }
    if (batteryMode === null) return goTo("battery-choice", "Say whether a battery is installed.");
    if (batteryMode === "yes") {
      if (batteries.length === 0) return goTo("battery-choice", "Add the battery, or choose No battery.");
      for (const u of batteries) {
        const c = BATTERY_CHECKS.find((x) => !u.checks[x.id].result);
        if (c) return goTo(`bat-${u.key}-${c.id}`, `Answer every battery check. ${unitUnanswered} left.`);
      }
    }
    for (const item of CHECKLIST_ITEMS) {
      const r = answers[item.id].result;
      if (PHOTO_REQUIRED_ITEMS.includes(item.id) && r !== "NA" && !photos[`site:${item.id}`]?.length) {
        return goTo(`photo-site-${item.id}`, "Add the photo shown in red.");
      }
    }
    if (!photos[VOLTAGE_PHOTO_POINT]?.length) return goTo("photo-reading-voltage", "Add a photo of the voltage reading.");
    if (inspector.trim().length < 2) return goTo("inspector", "Enter your name.");

    const files: { kind: string; point?: string; file: File; caption: string }[] = [];
    if (walkthrough) files.push({ kind: "walkthrough", file: walkthrough, caption: "Full roof, structure and panel walkthrough" });
    if (inverterPhoto) files.push({ kind: "inverter", point: "inverter", file: inverterPhoto, caption: "Inverter screen showing generation" });
    const attach = (key: string, point: string, caption: string) => (photos[key] ?? []).forEach((file) => files.push({ kind: "evidence", point, file, caption }));
    for (const item of CHECKLIST_ITEMS) {
      const r = answers[item.id].result;
      if (r !== "NA" && (PHOTO_REQUIRED_ITEMS.includes(item.id) || r === "ISSUE")) attach(`site:${item.id}`, `site:${item.id}`, item.label);
    }
    attach(VOLTAGE_PHOTO_POINT, VOLTAGE_PHOTO_POINT, "Voltage reading");
    inverters.forEach((u, i) => INVERTER_CHECKS.forEach((c) => u.checks[c.id].result === "ISSUE" && attach(`inv:${u.key}:${c.id}`, `inv${i}:${c.id}`, c.label)));
    if (batteryMode === "yes") batteries.forEach((u, i) => BATTERY_CHECKS.forEach((c) => u.checks[c.id].result === "ISSUE" && attach(`bat:${u.key}:${c.id}`, `bat${i}:${c.id}`, c.label)));

    setProgress(0);
    setPhase("Uploading");
    try {
      const enabled = await storageEnabled();
      const form = new FormData();
      const media: Record<string, unknown>[] = [];

      // Most files are already uploaded or on their way. Wait for the rest,
      // trying any that failed once more.
      let ready: Job[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        ready = files.map((f) => startJob(f.file));
        const total = ready.reduce((n, j) => n + j.file.size, 0) || 1;
        const tick = setInterval(() => setProgress(Math.min(99, Math.round((ready.reduce((n, j) => n + (j.state === "up" ? j.loaded : j.file.size), 0) / total) * 100))), 250);
        try {
          await Promise.all(ready.map((j) => j.promise));
        } finally {
          clearInterval(tick);
        }
        if (ready.every((j) => j.state !== "error")) break;
      }
      if (ready.some((j) => j.state === "error")) {
        setProgress(null);
        setPhase("");
        return setError("A file did not upload. Check your connection and press Submit again.");
      }

      // Without cloud storage the files would go through the server, which
      // rejects anything over about 4 MB. Say so now instead of failing after a long wait.
      const totalBytes = ready.reduce((n, j) => n + j.file.size, 0);
      if (!enabled && totalBytes > 4 * 1024 * 1024 && window.location.hostname !== "localhost") {
        setProgress(null);
        setPhase("");
        return setError("File upload is not ready yet. Please tell the office. You can submit without the video for now.");
      }
      setProgress(100);
      setPhase("Saving");
      files.forEach((f, i) => {
        const j = ready[i];
        if (enabled) media.push({ kind: f.kind, point: f.point, url: j.url, isVideo: f.file.type.startsWith("video/"), caption: f.caption });
        else {
          form.append(`f_${i}`, j.file);
          media.push({ kind: f.kind, point: f.point, field: `f_${i}`, caption: f.caption });
        }
      });

      form.append(
        "payload",
        JSON.stringify({
          checklist: CHECKLIST_ITEMS.map((i) => ({ id: i.id, result: answers[i.id].result, remark: answers[i.id].remark })),
          inverters: inverters.map((u, i) => ({
            label: `Inverter ${i + 1}`,
            model: u.model,
            serial: u.serial,
            ratedKw: u.ratedKw,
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
          inspectorName: inspector,
          notes,
          media,
        }),
      );
      // XHR so the plain (no cloud storage) path shows a real percentage too.
      const res = await postForm(`/api/inspect/${encodeURIComponent(visit.ticketCode)}`, form, (pct) => {
        if (!enabled) setProgress(pct);
      });
      if (!res.ok) {
        let msg = "Could not submit. Please try again.";
        try {
          msg = (JSON.parse(res.text) as { error?: string }).error ?? msg;
        } catch {
          if (res.status === 413) msg = "The files are too large to send. Try a shorter video.";
        }
        setProgress(null);
        setPhase("");
        return setError(msg);
      }
      setProgress(null);
      setPhase("");
      setSubmitted(true);
      window.scrollTo({ top: 0 });
    } catch {
      setProgress(null);
      setPhase("");
      setError("Upload failed. Check your connection and submit again.");
    }
  }

  if (submitted) return <Done title="Inspection submitted" visit={visit} />;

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
            <div key={item.id} id={`chk-${item.id}`} className={`${CARD} scroll-mt-24 ${a.result === "ISSUE" ? "border-red-300 bg-red-50/40" : ""} ${showMissing && !a.result ? "border-red-500 ring-2 ring-red-200" : ""}`}>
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
              <input
                value={a.remark}
                onChange={(e) => setAnswers((s) => ({ ...s, [item.id]: { ...s[item.id], remark: e.target.value } }))}
                placeholder="Remark (optional)"
                maxLength={300}
                aria-label={`Remark for ${item.label}`}
                className={`${INPUT} mt-3 h-11 text-[15px]`}
              />
              {a.result && a.result !== "NA" && (PHOTO_REQUIRED_ITEMS.includes(item.id) || a.result === "ISSUE") && (
                <PhotoSlot
                  id={`photo-site-${item.id}`}
                  title={PHOTO_PROMPT[item.id] ?? "Photo of the issue"}
                  required={PHOTO_REQUIRED_ITEMS.includes(item.id)}
                  missing={showMissing && PHOTO_REQUIRED_ITEMS.includes(item.id) && !photos[`site:${item.id}`]?.length}
                  files={photos[`site:${item.id}`] ?? []}
                  onChange={setPhotosFor(`site:${item.id}`)}
                  statusOf={(f) => fileStatus[fileKey(f)]}
                />
              )}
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
              <TextField label="Rated size (kW)" inputMode="decimal" value={u.ratedKw} onChange={(v) => setInverters((l) => l.map((x) => (x.key === u.key ? { ...x, ratedKw: v } : x)))} />
            </div>
            <TextField label="Output now (kW)" inputMode="decimal" value={u.outputKw} onChange={(v) => setInverters((l) => l.map((x) => (x.key === u.key ? { ...x, outputKw: v } : x)))} />
            {INVERTER_CHECKS.map((c) => (
              <UnitCheckRow
                key={c.id}
                id={`inv-${u.key}-${c.id}`}
                missing={showMissing && !u.checks[c.id].result}
                files={photos[`inv:${u.key}:${c.id}`] ?? []}
                onFiles={setPhotosFor(`inv:${u.key}:${c.id}`)}
                statusOf={(f) => fileStatus[fileKey(f)]}
                label={c.label}
                answer={u.checks[c.id]}
                onChange={(a) => setInverters((l) => l.map((x) => (x.key === u.key ? { ...x, checks: { ...x.checks, [c.id]: a } } : x)))}
              />
            ))}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setInverters((l) => [...l, { key: (unitKey.current += 1), model: "", serial: "", ratedKw: "", outputKw: "", checks: blankChecks(INVERTER_CHECKS) }])}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-[15px] font-medium text-slate-700 active:bg-slate-50"
        >
          <Plus className="h-5 w-5" /> Add another inverter
        </button>
      </section>

      <section className="space-y-3">
        <h2 className="px-1 text-lg font-semibold">Batteries</h2>
        <div id="battery-choice" className={`grid scroll-mt-24 grid-cols-2 gap-2 rounded-2xl ${showMissing && batteryMode === null ? "ring-2 ring-red-300 ring-offset-2" : ""}`} role="radiogroup" aria-label="Is a battery installed">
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
                    <UnitCheckRow key={c.id} id={`bat-${u.key}-${c.id}`} missing={showMissing && !u.checks[c.id].result} files={photos[`bat:${u.key}:${c.id}`] ?? []} onFiles={setPhotosFor(`bat:${u.key}:${c.id}`)} statusOf={(f) => fileStatus[fileKey(f)]} label={c.label} answer={u.checks[c.id]} onChange={(a) => patch({ checks: { ...u.checks, [c.id]: a } })} />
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
        <PhotoSlot
          id="photo-reading-voltage"
          title="Meter or inverter screen showing the volts"
          required
          missing={showMissing && !photos[VOLTAGE_PHOTO_POINT]?.length}
          files={photos[VOLTAGE_PHOTO_POINT] ?? []}
          onChange={setPhotosFor(VOLTAGE_PHOTO_POINT)}
          statusOf={(f) => fileStatus[fileKey(f)]}
        />
      </section>

      <section className={`${CARD} space-y-4`}>
        <h2 className="text-lg font-semibold">More files</h2>
        <FilePick label="Full walkthrough video" hint="Roof, structure, panels. Keep it under 2 minutes" accept="video/*" file={walkthrough} onFile={pickWalkthrough} status={walkthrough ? fileStatus[fileKey(walkthrough)] : undefined} video />
        <FilePick label="Inverter screen photo" hint="Showing generation" accept="image/*" file={inverterPhoto} onFile={pickInverterPhoto} status={inverterPhoto ? fileStatus[fileKey(inverterPhoto)] : undefined} />
      </section>

      <section className={`${CARD} space-y-4`}>
        <h2 className="text-lg font-semibold">Summary</h2>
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
            <Loader2 className="h-5 w-5 animate-spin" /> {phase || "Uploading"} {phase === "Uploading" || phase === "" ? `${progress}%` : ""}
          </>
        ) : (
          "Submit inspection"
        )}
      </button>
      {busy && <p className="text-center text-sm text-slate-600">Keep this page open</p>}
    </>
  );
}

/** Photos for one check: thumbnails of what is attached plus an add button. */
function PhotoSlot({
  id,
  title,
  files,
  onChange,
  required,
  missing,
  statusOf,
}: {
  id: string;
  title: string;
  files: File[];
  onChange: (f: File[]) => void;
  required?: boolean;
  missing?: boolean;
  statusOf?: (f: File) => FileStatus | undefined;
}) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f));
    setTimeout(() => setUrls(u), 0);
    return () => u.forEach((x) => URL.revokeObjectURL(x));
  }, [files]);
  return (
    <div id={id} className={`mt-3 scroll-mt-24 rounded-xl border p-3 ${missing ? "border-red-500 bg-red-50 ring-2 ring-red-200" : "border-dashed border-slate-300 bg-slate-50"}`}>
      <p className="text-sm font-medium text-slate-800">
        {title}
        {required && <span className="ml-1 text-red-600">*</span>}
      </p>
      {files.length > 0 && (
        <div className="mt-2 grid grid-cols-3 gap-2">
          {files.map((f, i) => (
            <div key={f.name + i} className="relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-white">
              {urls[i] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={urls[i]} alt="" className="h-full w-full object-cover" />
              )}
              <StatusBadge status={statusOf?.(f)} />
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      <label className="mt-2 flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-slate-300 bg-white text-[15px] font-medium text-slate-700 active:bg-slate-50">
        <Camera className="h-5 w-5" /> {files.length ? "Take another photo" : "Take photo"}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            if (picked.length) onChange([...files, ...picked]);
            e.target.value = "";
          }}
        />
      </label>
    </div>
  );
}

/** Small corner badge on a thumbnail: spinner while it uploads, tick when it is safe. */
function StatusBadge({ status }: { status?: FileStatus }) {
  if (!status || status === "local") return null;
  return (
    <span className="absolute bottom-1 left-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white">
      {status === "up" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : status === "done" ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <X className="h-4 w-4 text-red-300" />}
    </span>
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

function UnitCheckRow({ id, missing, label, answer, onChange, files, onFiles, statusOf }: { id: string; missing: boolean; label: string; answer: Answer; onChange: (a: Answer) => void; files: File[]; onFiles: (f: File[]) => void; statusOf: (f: File) => FileStatus | undefined }) {
  return (
    <div id={id} className={`scroll-mt-24 rounded-xl border p-3 ${answer.result === "ISSUE" ? "border-red-300 bg-red-50/40" : "border-slate-200"} ${missing ? "border-red-500 ring-2 ring-red-200" : ""}`}>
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
      {answer.result === "ISSUE" && <PhotoSlot id={`photo-${id}`} title="Photo of the issue" files={files} onChange={onFiles} statusOf={statusOf} />}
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
  status,
}: {
  label: string;
  hint: string;
  accept: string;
  file: File | null;
  onFile: (f: File | null) => void;
  video?: boolean;
  status?: FileStatus;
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
          <span className="shrink-0 text-xs font-medium text-slate-600">{status === "up" ? "Uploading" : status === "error" ? "Will retry" : ""}</span>
          <button type="button" aria-label={`Remove ${label}`} onClick={() => onFile(null)} className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-white">
            <X className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <label className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-[15px] font-medium text-slate-700 active:bg-slate-50">
          <Icon className="h-5 w-5" /> {video ? "Record video" : "Take photo"}
          <input
            type="file"
            accept={accept}
            capture="environment"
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
