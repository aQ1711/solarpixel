"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Loader2,
  MapPin,
  MessageSquareWarning,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";
import { EVENT_LABEL, formatDate, formatDateTime, formatPKR, StatusBadge } from "@/components/siteProjects/shared";
import { internalFetch, type ApiJson } from "@/lib/internal/access";
import {
  checkCustomerPaid,
  checkJobMargin,
  computePayoutPKR,
  lineTotalPKR,
  MIN_JOB_MARGIN_PERCENT,
  OPEN_CHANGE_STATUSES,
  SITE_CHANGE_STATUS_LABEL,
  sumChangeLinesPKR,
  type SiteChangeDTO,
  PAYMENT_KINDS,
  PAYMENT_KIND_LABEL,
  roundMoney,
  sumLinesPKR,
  SITE_PROJECT_STATUS_LABEL,
  type PaymentKind,
  type ProjectOptionsDTO,
  type SiteProjectDTO,
  type SiteProjectStatus,
} from "@/lib/siteProjects/types";

const CARD = "rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5";
const FIELD =
  "w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2.5 text-sm sm:py-1.5 text-stone-900 outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-200";

/** One shared column template so the header row and every material row line up (sm+). */
const MATERIAL_GRID = "sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_5rem_7.5rem_6.5rem]";

type Filter = "ACTION" | "ALL" | SiteProjectStatus;

/** Before the prices are approved: details are still editable. */
const PRE_APPROVAL: SiteProjectStatus[] = ["ASSIGNED", "SUBMITTED", "REVISION_REQUESTED", "COUNTER_OFFERED"];

/** Statuses where the ball is in the Super Admin's court. */
const NEEDS_ADMIN: SiteProjectStatus[] = ["SUBMITTED", "COMPLETED"];

/** A project also needs the Super Admin while a customer change waits for approval. */
const needsAdmin = (p: SiteProjectDTO) => NEEDS_ADMIN.includes(p.status) || p.changes.some((c) => c.status === "SUBMITTED");

const FILTER_LABEL: Record<Filter, string> = {
  ACTION: "Needs you",
  ALL: "All",
  ...SITE_PROJECT_STATUS_LABEL,
  SUBMITTED: "Awaiting approval",
  COUNTER_OFFERED: "Offer sent",
  APPROVED: "Prices agreed",
  IN_PROGRESS: "In progress",
  COMPLETED: "Payout due",
};
const FILTER_ORDER: Filter[] = ["ACTION", "ALL", "ASSIGNED", "SUBMITTED", "REVISION_REQUESTED", "COUNTER_OFFERED", "APPROVED", "IN_PROGRESS", "COMPLETED", "PAID", "REJECTED"];

// ============================================================================
// Page
// ============================================================================

export default function AdminProjectsPage() {
  const { onUnauthorized } = useAdminAuth();
  const [projects, setProjects] = useState<SiteProjectDTO[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("ACTION");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // null = the list/detail view; otherwise the create/edit form is showing.
  const [formMode, setFormMode] = useState<null | { editing: SiteProjectDTO | null }>(null);
  const [options, setOptions] = useState<ProjectOptionsDTO | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  // Set when the page is opened from the Checker's "Create site project" button.
  const [newFromQuote, setNewFromQuote] = useState<string | null>(null);

  async function openForm(editing: SiteProjectDTO | null) {
    setFormMode({ editing });
    setOptionsError(null);
    try {
      const res = await internalFetch("ADMIN", "/api/admin/projects/options");
      if (res.status === 401) return onUnauthorized();
      const data = (await res.json()) as ApiJson<Partial<ProjectOptionsDTO>>;
      if (!res.ok) return setOptionsError(data?.error ?? "Could not load the labour heads.");
      setOptions({ labourHeads: data.labourHeads ?? [], quotes: data.quotes ?? [] });
    } catch {
      setOptionsError("Network error. Please try again.");
    }
  }

  async function load() {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await internalFetch("ADMIN", "/api/admin/projects");
      if (res.status === 401) return onUnauthorized();
      const data = (await res.json()) as ApiJson<{ projects?: SiteProjectDTO[] }>;
      if (!res.ok) throw new Error(data?.error ?? "Could not load site projects.");
      setProjects(data.projects ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const id = setTimeout(load, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Arriving from the Checker with ?newFromQuote=<id>: open the new-project form
  // for that quote, then tidy the address so a refresh doesn't reopen it.
  useEffect(() => {
    const id = setTimeout(() => {
      const quoteId = new URLSearchParams(window.location.search).get("newFromQuote");
      if (!quoteId) return;
      window.history.replaceState(null, "", window.location.pathname);
      setNewFromQuote(quoteId);
      void openForm(null);
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the list live: a labour head's submission or answer shows up on its
  // own (every 15 s while the tab is visible, and as soon as it regains focus)
  // without flashing the loading state or touching the screen unless
  // something actually changed.
  useEffect(() => {
    async function quietRefresh() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await internalFetch("ADMIN", "/api/admin/projects");
        if (!res.ok) return;
        const data = (await res.json()) as ApiJson<{ projects?: SiteProjectDTO[] }>;
        const next = data.projects ?? [];
        setProjects((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      } catch {
        /* a missed poll is harmless; the next one retries */
      }
    }
    const timer = setInterval(quietRefresh, 15_000);
    document.addEventListener("visibilitychange", quietRefresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", quietRefresh);
    };
  }, []);

  const counts = useMemo(() => {
    const c = new Map<Filter, number>();
    for (const p of projects ?? []) {
      c.set(p.status, (c.get(p.status) ?? 0) + 1);
      if (needsAdmin(p)) c.set("ACTION", (c.get("ACTION") ?? 0) + 1);
    }
    c.set("ALL", projects?.length ?? 0);
    return c;
  }, [projects]);

  const visible = useMemo(
    () =>
      (projects ?? []).filter((p) =>
        filter === "ALL" ? true : filter === "ACTION" ? needsAdmin(p) : p.status === filter,
      ),
    [projects, filter],
  );
  const selected = projects?.find((p) => p.id === selectedId) ?? null;

  function replaceProject(p: SiteProjectDTO) {
    setProjects((prev) => (prev ?? []).map((x) => (x.id === p.id ? p : x)));
  }

  return (
    <main className="min-h-dvh bg-stone-50 px-4 py-4 sm:px-8 sm:py-6">
      <div className="mx-auto max-w-6xl">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-medium text-violet-600">
              <ShieldCheck className="h-3.5 w-3.5" /> Solar Pixel · Super Admin
            </p>
            <h1 className="mt-0.5 text-xl font-bold text-stone-900">Site Projects</h1>
            <p className={`mt-1 text-sm text-stone-500 ${selected ? "hidden xl:block" : ""}`}>
              Add a project for a labour head, who enters the materials. Verify their prices, accept it, then release
              their payout when the site ends.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-600 shadow-sm transition hover:text-stone-900 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => openForm(null)}
              className="flex min-h-10 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-violet-700"
            >
              <Plus className="h-3.5 w-3.5" />
              New project
            </button>
          </div>
        </header>

        {loadError && (
          <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {loadError}
          </p>
        )}

        <div
          className={`-mx-4 mb-4 gap-2 overflow-x-auto px-4 pb-1 sm:-mx-8 sm:px-8 xl:mx-0 xl:flex xl:flex-wrap xl:overflow-visible xl:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            selected || formMode ? "hidden" : "flex"
          }`}
        >
          {FILTER_ORDER.map((f) => {
            const active = filter === f;
            const n = counts.get(f) ?? 0;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={active}
                className={`flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-violet-600 bg-violet-600 text-white"
                    : "border-stone-200 bg-white text-stone-600 hover:border-stone-300"
                }`}
              >
                {FILTER_LABEL[f]}
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? "bg-white/20" : "bg-stone-100"}`}>
                  {n}
                </span>
              </button>
            );
          })}
        </div>

        {loading && !projects && (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        )}

        {formMode && (
          <ProjectForm
            key={formMode.editing?.id ?? "new"}
            editing={formMode.editing}
            initialQuoteId={formMode.editing ? null : newFromQuote}
            options={options}
            optionsError={optionsError}
            onUnauthorized={onUnauthorized}
            onCancel={() => setFormMode(null)}
            onSaved={(p) => {
              setProjects((prev) => [p, ...(prev ?? []).filter((x) => x.id !== p.id)]);
              setSelectedId(p.id);
              // A brand-new project is "Waiting for materials", which the
              // default "Needs you" view hides, so jump to where it shows.
              if (!formMode.editing) setFilter("ASSIGNED");
              setFormMode(null);
            }}
          />
        )}

        {projects && !formMode && (
          <div className="grid gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
            <div className={`space-y-2.5 ${selected ? "hidden xl:block" : ""}`}>
              {visible.length === 0 && (
                <div className={`${CARD} text-center text-sm text-stone-500`}>
                  {filter === "ACTION" ? "Nothing needs you right now." : "No projects in this view."}
                </div>
              )}
              {visible.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`block w-full rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-violet-300 ${
                    selectedId === p.id ? "border-violet-500 ring-2 ring-violet-100" : "border-stone-200"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
                    <div className="min-w-[10rem] flex-1">
                      <p className="truncate text-sm font-semibold text-stone-900">{p.clientName}</p>
                      <p className="mt-0.5 truncate text-xs text-stone-500">
                        {p.projectNumber} · {p.city}
                      </p>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between text-xs text-stone-500">
                    <span className="truncate">{p.labourHead.name}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-stone-700">
                      {p.status === "ASSIGNED" ? "No quotation yet" : formatPKR(p.payoutPKR ?? p.proposedMaterialsTotalPKR + p.proposedLabourFeePKR)}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            <div className={selected ? "" : "hidden xl:block"}>
              {selected ? (
                <ProjectReview
                  // Rebuild the editable lines whenever the labour head's
                  // quotation or the status changes (a resubmit replaces the
                  // material rows with new ids).
                  key={`${selected.id}:${selected.status}:${selected.materials.map((m) => m.id).join(",")}`}
                  project={selected}
                  onBack={() => setSelectedId(null)}
                  onEdit={() => openForm(selected)}
                  onChanged={replaceProject}
                  onUnauthorized={onUnauthorized}
                />
              ) : (
                <div className={`${CARD} py-16 text-center text-sm text-stone-400`}>Select a project to review it.</div>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

// ============================================================================
// Review panel
// ============================================================================

const digitsOnly = (v: string) => v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");

function ProjectReview({
  project,
  onBack,
  onEdit,
  onChanged,
  onUnauthorized,
}: {
  project: SiteProjectDTO;
  onBack: () => void;
  onEdit: () => void;
  onChanged: (p: SiteProjectDTO) => void;
  onUnauthorized: (reason?: string) => void;
}) {
  const reviewable = project.status === "SUBMITTED" || project.status === "COUNTER_OFFERED";
  const canApprove = project.status === "SUBMITTED";

  // Approved quantity/price per line, starting from the labour head's own
  // proposal (or the already-approved values once reviewed).
  const [draft, setDraft] = useState<Record<string, { qty: string; price: string }>>(() =>
    Object.fromEntries(
      project.materials.map((m) => [
        m.id,
        {
          qty: String(m.approvedQuantity ?? m.quantity),
          price: String(m.approvedUnitPricePKR ?? m.proposedUnitPricePKR),
        },
      ]),
    ),
  );
  const [labourFee, setLabourFee] = useState(
    project.labourFeePKR !== null
      ? String(project.labourFeePKR)
      : project.proposedLabourFeePKR > 0
        ? String(project.proposedLabourFeePKR)
        : "",
  );
  const [approveNote, setApproveNote] = useState("");
  const [customerPrice, setCustomerPrice] = useState(project.customerPricePKR !== null ? String(project.customerPricePKR) : "");
  const [mode, setMode] = useState<null | "REQUEST_REVISION" | "REJECT">(null);
  const [reason, setReason] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  // Confirmations the Super Admin gives when a money check fails. The margin one
  // is tied to the exact figures it was given for, so changing a price asks again.
  const [ackedMarginKey, setAckedMarginKey] = useState("");
  const [ackUnpaid, setAckUnpaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const approvedTotal = sumLinesPKR(
    project.materials.map((m) => ({
      quantity: Number(draft[m.id]?.qty) || 0,
      unitPricePKR: Number(draft[m.id]?.price) || 0,
    })),
  );
  const fee = Number(labourFee) || 0;
  const payout = computePayoutPKR(approvedTotal, fee);
  const difference = roundMoney(approvedTotal - project.proposedMaterialsTotalPKR);

  // Money checks: does the job still make money at this payout, and has the
  // customer paid what they owe before the labour head is paid out.
  const marginCheck = checkJobMargin(project.customerPricePKR, payout);
  const marginKey = `${marginCheck.level}|${payout}|${project.customerPricePKR}`;
  const needsMarginAck = marginCheck.level !== "OK";
  const marginAcked = ackedMarginKey === marginKey;
  const paymentCheck = checkCustomerPaid(project.customerPricePKR, project.customerPaidPKR ?? 0);
  const priceSaved = customerPrice === (project.customerPricePKR !== null ? String(project.customerPricePKR) : "");

  async function post(path: string, body: unknown, failMessage: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await internalFetch("ADMIN", `/api/admin/projects/${project.id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) return onUnauthorized();
      const data = (await res.json()) as ApiJson<{ project?: SiteProjectDTO }>;
      if (!res.ok || !data.project) return setError(data?.error ?? failMessage);
      onChanged(data.project);
      setMode(null);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const approve = () =>
    post(
      "review",
      {
        decision: "APPROVE",
        labourFeePKR: fee,
        note: approveNote || null,
        confirmLowMargin: needsMarginAck && marginAcked,
        materials: project.materials.map((m) => ({
          id: m.id,
          approvedQuantity: Number(draft[m.id].qty) || 0,
          approvedUnitPricePKR: Number(draft[m.id].price) || 0,
        })),
      },
      "Could not approve the project.",
    );

  const counterOffer = () =>
    post(
      "review",
      {
        decision: "COUNTER_OFFER",
        labourFeePKR: fee,
        note: approveNote || null,
        confirmLowMargin: needsMarginAck && marginAcked,
        materials: project.materials.map((m) => ({
          id: m.id,
          approvedQuantity: Number(draft[m.id].qty) || 0,
          approvedUnitPricePKR: Number(draft[m.id].price) || 0,
        })),
      },
      "Could not send the offer.",
    );

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex min-h-11 items-center gap-1.5 text-sm text-stone-500 hover:text-stone-900 xl:hidden">
        <ArrowLeft className="h-4 w-4" /> All projects
      </button>

      <div className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-stone-400">{project.projectNumber}</p>
            <h2 className="text-lg font-semibold text-stone-900">{project.clientName}</h2>
            <p className="mt-1 flex items-start gap-1.5 text-sm text-stone-600">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {project.siteAddress}, {project.city}
              </span>
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <StatusBadge status={project.status} />
            {PRE_APPROVAL.includes(project.status) && (
              <button
                type="button"
                onClick={onEdit}
                className="flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-600 transition hover:border-stone-300 hover:text-stone-900"
              >
                <Pencil className="h-3.5 w-3.5" /> Edit details
              </button>
            )}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <Fact label="Labour head" value={project.labourHead.name} />
          {project.systemSizeKw !== null && <Fact label="System size" value={`${project.systemSizeKw} kW`} />}
          {project.plannedStartDate && <Fact label="Planned start" value={formatDate(project.plannedStartDate)} />}
          {project.crewSize !== null && <Fact label="Crew" value={`${project.crewSize} people`} />}
          {project.estimatedDays !== null && <Fact label="Estimated" value={`${project.estimatedDays} days`} />}
          {project.quote && <Fact label="Customer quote" value={project.quote.quoteNumber} />}
          <Fact label="Created" value={formatDateTime(project.createdAt)} />
          {project.submittedAt && <Fact label="Materials submitted" value={formatDateTime(project.submittedAt)} />}
        </dl>
        {project.scopeNotes && <p className="mt-3 whitespace-pre-line text-sm text-stone-600">{project.scopeNotes}</p>}
      </div>

      {/* Waiting for the labour head, or revision requested: the admin's only
          options here are to cancel (everything else is the labour head's move). */}
      {(project.status === "ASSIGNED" || project.status === "REVISION_REQUESTED") && (
        <CancelCard project={project} onChanged={onChanged} onUnauthorized={onUnauthorized} />
      )}

      {/* Materials: proposed vs approved */}
      {project.materials.length > 0 && (
      <div className={CARD}>
        <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">
          {reviewable ? "Verify the quotation" : "Materials"}
        </p>
        <div className="mt-3">
          <div className={`hidden gap-3 pb-2 text-xs font-medium text-stone-400 sm:grid ${MATERIAL_GRID}`}>
            <span>Material</span>
            <span>Proposed</span>
            <span>Qty</span>
            <span>Price / unit</span>
            <span className="text-right">Approved total</span>
          </div>
          <ul className="divide-y divide-stone-100">
            {project.materials.map((m) => {
              const d = draft[m.id];
              const qtyChanged = Number(d.qty) !== m.quantity;
              const priceChanged = Number(d.price) !== m.proposedUnitPricePKR;
              const readOnlyQty = m.approvedQuantity ?? m.quantity;
              const readOnlyPrice = m.approvedUnitPricePKR ?? m.proposedUnitPricePKR;
              const approvedLine = formatPKR(
                reviewable ? lineTotalPKR(Number(d.qty) || 0, Number(d.price) || 0) : lineTotalPKR(readOnlyQty, readOnlyPrice),
              );
              // Phones: name + total on top, proposal underneath, then the
              // two editable fields side by side. sm+: one table-like row.
              return (
                <li key={m.id} className={`grid grid-cols-2 gap-x-3 gap-y-2 py-3 sm:items-center ${MATERIAL_GRID}`}>
                  <div className="col-span-2 flex items-start justify-between gap-3 sm:col-span-1 sm:block">
                    <p className="min-w-0 text-sm font-medium text-stone-900 sm:font-normal">{m.name}</p>
                    <p className="shrink-0 text-sm font-semibold tabular-nums text-stone-900 sm:hidden">{approvedLine}</p>
                  </div>
                  <p className="col-span-2 text-xs tabular-nums text-stone-500 sm:col-span-1">
                    <span className="sm:hidden">Proposed </span>
                    {m.quantity} {m.unit} × {formatPKR(m.proposedUnitPricePKR)}
                    <span className="hidden sm:inline">
                      <br />
                    </span>
                    <span className="sm:hidden"> = </span>
                    {formatPKR(lineTotalPKR(m.quantity, m.proposedUnitPricePKR))}
                  </p>
                  <div>
                    <label htmlFor={`q-${m.id}`} className="mb-1 block text-[11px] text-stone-400 sm:sr-only">
                      Approved qty
                    </label>
                    {reviewable ? (
                      <input
                        id={`q-${m.id}`}
                        aria-label={`Approved quantity for ${m.name}`}
                        inputMode="decimal"
                        value={d.qty}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [m.id]: { ...prev[m.id], qty: digitsOnly(e.target.value) } }))}
                        className={`${FIELD} ${qtyChanged ? "border-amber-400 bg-amber-50" : ""}`}
                      />
                    ) : (
                      <p id={`q-${m.id}`} className="text-sm tabular-nums text-stone-900">
                        {readOnlyQty} {m.unit}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor={`p-${m.id}`} className="mb-1 block text-[11px] text-stone-400 sm:sr-only">
                      Approved price / unit
                    </label>
                    {reviewable ? (
                      <input
                        id={`p-${m.id}`}
                        aria-label={`Approved price per unit for ${m.name}`}
                        inputMode="decimal"
                        value={d.price}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [m.id]: { ...prev[m.id], price: digitsOnly(e.target.value) } }))}
                        className={`${FIELD} ${priceChanged ? "border-amber-400 bg-amber-50" : ""}`}
                      />
                    ) : (
                      <p id={`p-${m.id}`} className="text-sm tabular-nums text-stone-900">
                        {formatPKR(readOnlyPrice)}
                      </p>
                    )}
                  </div>
                  <p className="hidden text-right text-sm font-medium tabular-nums text-stone-900 sm:block">{approvedLine}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      )}

      {/* Payout */}
      {reviewable && (
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Payout to {project.labourHead.name}</p>
          <dl className="mt-3 space-y-2 text-sm">
            <Row label="Proposed materials" value={formatPKR(project.proposedMaterialsTotalPKR)} muted />
            <Row label="Proposed service fee" value={formatPKR(project.proposedLabourFeePKR)} muted />
            <Row
              label="Offered materials"
              value={formatPKR(approvedTotal)}
              hint={difference === 0 ? null : `${formatPKR(Math.abs(difference))} ${difference < 0 ? "less" : "more"} than proposed`}
            />
            <div className="flex items-center justify-between gap-3">
              <dt className="text-stone-600">
                <label htmlFor="labourFee">Service fee</label>
              </dt>
              <dd>
                <input
                  id="labourFee"
                  inputMode="decimal"
                  value={labourFee}
                  onChange={(e) => setLabourFee(digitsOnly(e.target.value))}
                  placeholder="0"
                  className={`${FIELD} w-36 text-right`}
                />
              </dd>
            </div>
            <div className="flex items-baseline justify-between border-t border-stone-100 pt-3">
              <dt className="font-semibold text-stone-900">Total once the site ends</dt>
              <dd className="text-xl font-bold tabular-nums text-emerald-700">{formatPKR(payout)}</dd>
            </div>
          </dl>

          <MarginGuard
            check={marginCheck}
            acked={marginAcked}
            onAck={(v) => setAckedMarginKey(v ? marginKey : "")}
            priceSaved={priceSaved}
          />

          <label htmlFor="approveNote" className="mt-4 block text-xs font-medium text-stone-500">
            Note for the record (optional)
          </label>
          <input id="approveNote" value={approveNote} onChange={(e) => setApproveNote(e.target.value)} className={`${FIELD} mt-1`} />

          {mode === null ? (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {canApprove && (
                <button
                  type="button"
                  onClick={approve}
                  disabled={busy || payout <= 0 || (needsMarginAck && !marginAcked)}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60 sm:w-auto"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Approve as quoted
                </button>
              )}
              <button
                type="button"
                onClick={counterOffer}
                disabled={busy || payout <= 0 || (needsMarginAck && !marginAcked)}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 disabled:opacity-60 sm:w-auto"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquareWarning className="h-4 w-4" />}
                {project.status === "COUNTER_OFFERED" ? "Update the offer" : "Send my edits as an offer"}
              </button>
              {canApprove && (
                <button
                  type="button"
                  onClick={() => setMode("REQUEST_REVISION")}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:border-stone-300 sm:w-auto"
                >
                  <MessageSquareWarning className="h-4 w-4" /> Ask for changes
                </button>
              )}
              <button
                type="button"
                onClick={() => setMode("REJECT")}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-medium text-red-700 transition hover:bg-red-50 sm:w-auto"
              >
                <XCircle className="h-4 w-4" /> Reject
              </button>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3">
              <label htmlFor="reason" className="block text-sm font-medium text-stone-700">
                {mode === "REJECT" ? "Why are you rejecting this project?" : "What should the labour head change?"}
              </label>
              <textarea
                id="reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={mode === "REJECT" ? "e.g. Customer cancelled" : "e.g. Cable price is too high, get a second quote"}
                className={`${FIELD} mt-1.5`}
              />
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  disabled={busy || !reason.trim()}
                  onClick={() => post("review", { decision: mode, note: reason }, "Could not send that.")}
                  className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition disabled:opacity-60 sm:flex-none ${
                    mode === "REJECT" ? "bg-red-600 hover:bg-red-700" : "bg-violet-600 hover:bg-violet-700"
                  }`}
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {mode === "REJECT" ? "Reject project" : "Send back"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode(null);
                    setReason("");
                  }}
                  className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {project.status === "COUNTER_OFFERED" && (
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Waiting for {project.labourHead.name} to answer your offer</p>
          {project.reviewNote && <p className="mt-1 whitespace-pre-line text-sm text-stone-700">{project.reviewNote}</p>}
        </div>
      )}

      {(project.payoutPKR !== null || reviewable) && project.status !== "REJECTED" && (
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Margin on this job</p>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <dt className="text-stone-600">
                <label htmlFor="customerPrice">What the customer pays (Rs)</label>
              </dt>
              <dd className="flex items-center gap-2">
                <input
                  id="customerPrice"
                  inputMode="decimal"
                  value={customerPrice}
                  onChange={(e) => setCustomerPrice(digitsOnly(e.target.value))}
                  placeholder="Your price to the customer"
                  className={`${FIELD} w-44 text-right`}
                />
                <button
                  type="button"
                  disabled={busy || (customerPrice === "" ? project.customerPricePKR === null : Number(customerPrice) === project.customerPricePKR)}
                  onClick={() => post("customer-price", { customerPricePKR: customerPrice === "" ? null : Number(customerPrice) }, "Could not save the price.")}
                  className="min-h-9 rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 transition hover:border-stone-300 disabled:opacity-50"
                >
                  Save
                </button>
              </dd>
            </div>
            <Row
              label={project.payoutPKR !== null ? `Agreed with ${project.labourHead.name}` : `Current figure for ${project.labourHead.name}`}
              value={formatPKR(project.payoutPKR ?? payout)}
            />
            {project.customerPricePKR !== null ? (
              <div className="flex items-baseline justify-between border-t border-stone-100 pt-3">
                <dt className="font-semibold text-stone-900">Your margin</dt>
                <dd
                  className={`text-xl font-bold tabular-nums ${
                    { OK: "text-emerald-700", LOW: "text-amber-600", LOSS: "text-red-600", NO_PRICE: "text-stone-500" }[
                      checkJobMargin(project.customerPricePKR, project.payoutPKR ?? payout).level
                    ]
                  }`}
                >
                  {formatPKR(roundMoney(project.customerPricePKR - (project.payoutPKR ?? payout)))}
                  <span className="ml-2 text-sm font-medium">
                    ({checkJobMargin(project.customerPricePKR, project.payoutPKR ?? payout).marginPercent}%)
                  </span>
                </dd>
              </div>
            ) : (
              <p className="border-t border-stone-100 pt-3 text-xs text-stone-500">
                Enter what the customer pays to see your margin. Nothing here is generated from a percentage.
              </p>
            )}
            {project.quotedBosPKR !== null && (
              <p className="text-xs text-stone-400">
                For reference, the linked customer quotation charges {formatPKR(project.quotedBosPKR)} for cabling, structure, installation and site works.
              </p>
            )}
          </dl>
        </div>
      )}

      {project.status !== "REJECTED" && (
        <CustomerPayments project={project} onChanged={onChanged} onUnauthorized={onUnauthorized} />
      )}

      {(project.status === "APPROVED" || project.status === "IN_PROGRESS" || project.changes.length > 0) && (
        <ChangeRequests project={project} onChanged={onChanged} onUnauthorized={onUnauthorized} />
      )}

      {project.payoutPKR !== null && project.status !== "REJECTED" && (
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Agreed payout</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{formatPKR(project.payoutPKR)}</p>
          <p className="mt-1 text-xs text-stone-500">
            Agreed materials {formatPKR(project.approvedMaterialsTotalPKR ?? 0)} + service fee {formatPKR(project.labourFeePKR ?? 0)}
            {project.originalPayoutPKR !== null && project.originalPayoutPKR !== project.payoutPKR &&
              ` ${project.payoutPKR - project.originalPayoutPKR >= 0 ? "+" : "-"} approved changes ${formatPKR(Math.abs(project.payoutPKR - project.originalPayoutPKR))}`}
          </p>
        </div>
      )}

      {project.status === "COMPLETED" && (
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">
            Completion report{project.completedAt ? ` · ${formatDateTime(project.completedAt)}` : ""}
          </p>
          <p className="mt-1 whitespace-pre-line text-sm text-stone-700">{project.completionNotes}</p>

          <label htmlFor="paymentReference" className="mt-4 block text-xs font-medium text-stone-500">
            Payment reference (optional, e.g. bank transfer or receipt number)
          </label>
          <input
            id="paymentReference"
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
            className={`${FIELD} mt-1 max-w-sm`}
          />
          {paymentCheck.level === "OK" ? (
            <p className="mt-4 flex items-center gap-1.5 text-sm text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> The customer has paid in full ({formatPKR(paymentCheck.paidPKR)}).
            </p>
          ) : (
            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="flex items-start gap-2 font-semibold">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                {paymentCheck.level === "NO_PRICE"
                  ? "No customer price is set, so the customer's payments can't be checked."
                  : `The customer has paid ${formatPKR(paymentCheck.paidPKR)} of ${formatPKR(paymentCheck.owedPKR ?? 0)}. ${formatPKR(paymentCheck.outstandingPKR ?? 0)} is still to come.`}
              </p>
              <label className="mt-2 flex min-h-9 cursor-pointer items-center gap-2 font-medium">
                <input type="checkbox" checked={ackUnpaid} onChange={(e) => setAckUnpaid(e.target.checked)} className="h-4 w-4" />
                Pay the labour head anyway
              </label>
            </div>
          )}
          <button
            type="button"
            disabled={busy || (paymentCheck.level !== "OK" && !ackUnpaid)}
            onClick={() =>
              post(
                "pay",
                { paymentReference: paymentReference || null, confirmUnpaid: paymentCheck.level !== "OK" && ackUnpaid },
                "Could not mark this as paid.",
              )
            }
            className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 disabled:opacity-60 sm:w-auto"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
            Mark {formatPKR(project.payoutPKR ?? 0)} as paid
          </button>
        </div>
      )}

      {project.status === "PAID" && (
        <div className={CARD}>
          <p className="text-sm text-stone-700">
            Paid {project.paidAt ? formatDateTime(project.paidAt) : ""}
            {project.paymentReference ? ` · Ref ${project.paymentReference}` : ""}
          </p>
          {project.completionNotes && <p className="mt-2 whitespace-pre-line text-sm text-stone-500">{project.completionNotes}</p>}
        </div>
      )}

      {(project.status === "REVISION_REQUESTED" || project.status === "REJECTED") && project.reviewNote && (
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">
            {project.status === "REJECTED" ? "Rejected because" : "Waiting for the labour head to change"}
          </p>
          <p className="mt-1 whitespace-pre-line text-sm text-stone-700">{project.reviewNote}</p>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className={CARD}>
        <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Timeline</p>
        <ol className="mt-3 space-y-3">
          {project.events.map((e) => (
            <li key={e.id} className="flex gap-3 text-sm">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" />
              <div className="min-w-0">
                <p className="text-stone-900">{EVENT_LABEL[e.type]}</p>
                <p className="text-xs text-stone-500">
                  {e.actorLabel} · {formatDateTime(e.createdAt)}
                </p>
                {e.note && <p className="mt-0.5 whitespace-pre-line text-xs text-stone-600">{e.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** The margin check shown before approving or sending an offer. When it fails,
 *  the Super Admin has to tick a box to go ahead. */
function MarginGuard({
  check,
  acked,
  onAck,
  priceSaved,
}: {
  check: ReturnType<typeof checkJobMargin>;
  acked: boolean;
  onAck: (v: boolean) => void;
  priceSaved: boolean;
}) {
  if (check.level === "OK") {
    return (
      <p className="mt-4 flex items-center gap-1.5 text-sm text-emerald-700">
        <CheckCircle2 className="h-4 w-4" /> Margin {formatPKR(check.marginPKR ?? 0)} ({check.marginPercent}%), above the {MIN_JOB_MARGIN_PERCENT}% minimum.
      </p>
    );
  }
  const text =
    check.level === "NO_PRICE"
      ? "No customer price is set, so the margin can't be checked. Set it in the Margin card below, then save."
      : check.level === "LOSS"
        ? `This job loses ${formatPKR(Math.abs(check.marginPKR ?? 0))}. The labour head costs more than the customer pays.`
        : `The margin is ${check.marginPercent}%, below the ${MIN_JOB_MARGIN_PERCENT}% minimum.`;
  const tone = check.level === "LOSS" ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50 text-amber-900";
  return (
    <div className={`mt-4 rounded-xl border p-3 text-sm ${tone}`}>
      <p className="flex items-start gap-2 font-semibold">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
        {text}
      </p>
      {!priceSaved && (
        <p className="mt-1 text-xs">You have typed a customer price that isn&apos;t saved yet. Save it so this check uses it.</p>
      )}
      <label className="mt-2 flex min-h-9 cursor-pointer items-center gap-2 font-medium">
        <input type="checkbox" checked={acked} onChange={(e) => onAck(e.target.checked)} className="h-4 w-4" />
        {check.level === "NO_PRICE" ? "Go ahead without a customer price" : check.level === "LOSS" ? "I accept this loss" : "I accept this margin"}
      </label>
    </div>
  );
}

/** Money received from the customer for this project: what they owe, what has
 *  come in, and a way to record or cancel a payment. Admin only. */
function CustomerPayments({
  project,
  onChanged,
  onUnauthorized,
}: {
  project: SiteProjectDTO;
  onChanged: (p: SiteProjectDTO) => void;
  onUnauthorized: (reason?: string) => void;
}) {
  const check = checkCustomerPaid(project.customerPricePKR, project.customerPaidPKR ?? 0);
  const [kind, setKind] = useState<PaymentKind>("ADVANCE");
  const [amount, setAmount] = useState("");
  const [receivedOn, setReceivedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(path: string, body: unknown, failMessage: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await internalFetch("ADMIN", `/api/admin/projects/${project.id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.status === 401) {
        onUnauthorized();
        return false;
      }
      const data = (await res.json()) as ApiJson<{ project?: SiteProjectDTO }>;
      if (!res.ok || !data.project) {
        setError(data?.error ?? failMessage);
        return false;
      }
      onChanged(data.project);
      return true;
    } catch {
      setError("Network error. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const ok = await send("payments", { kind, amountPKR: Number(amount), receivedOn, reference: reference || null }, "Could not save the payment.");
    if (ok) {
      setAmount("");
      setReference("");
    }
  }

  const percentPaid = check.owedPKR ? Math.min(100, Math.round((check.paidPKR / check.owedPKR) * 100)) : 0;

  return (
    <div className={CARD}>
      <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Customer payments</p>
      <dl className="mt-3 space-y-2 text-sm">
        <Row label="Customer pays" value={project.customerPricePKR !== null ? formatPKR(project.customerPricePKR) : "Not set"} />
        <Row label="Received so far" value={formatPKR(check.paidPKR)} />
        {check.outstandingPKR !== null && (
          <div className="flex items-baseline justify-between border-t border-stone-100 pt-2">
            <dt className="font-semibold text-stone-900">Still to come</dt>
            <dd className={`text-lg font-bold tabular-nums ${check.outstandingPKR > 0 ? "text-amber-700" : "text-emerald-700"}`}>
              {formatPKR(check.outstandingPKR)}
            </dd>
          </div>
        )}
      </dl>
      {project.customerPricePKR !== null ? (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100" role="img" aria-label={`${percentPaid}% received`}>
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percentPaid}%` }} />
        </div>
      ) : (
        <p className="mt-2 text-xs text-stone-500">Set what the customer pays in the Margin card so I can show what is still to come.</p>
      )}

      {project.customerPayments.length > 0 && (
        <ul className="mt-4 divide-y divide-stone-100 text-sm">
          {project.customerPayments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <div className={`min-w-0 ${p.voided ? "text-stone-400 line-through" : "text-stone-900"}`}>
                <p>
                  {PAYMENT_KIND_LABEL[p.kind]} · {formatDate(p.receivedOn)}
                </p>
                {p.reference && <p className="truncate text-xs text-stone-500">Ref {p.reference}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className={`tabular-nums font-medium ${p.voided ? "text-stone-400 line-through" : "text-stone-900"}`}>{formatPKR(p.amountPKR)}</span>
                {p.voided ? (
                  <span className="text-[11px] text-stone-400">Cancelled</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void send(`payments/${p.id}/void`, undefined, "Could not cancel that payment.")}
                    className="min-h-9 rounded-lg px-2 text-xs font-medium text-stone-400 transition hover:text-red-600"
                    aria-label={`Cancel ${PAYMENT_KIND_LABEL[p.kind]} of ${formatPKR(p.amountPKR)}`}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div>
          <label htmlFor="payKind" className="mb-1 block text-[11px] text-stone-400">
            Type
          </label>
          <select id="payKind" value={kind} onChange={(e) => setKind(e.target.value as PaymentKind)} className={FIELD}>
            {PAYMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {PAYMENT_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="payAmount" className="mb-1 block text-[11px] text-stone-400">
            Amount (Rs)
          </label>
          <input id="payAmount" inputMode="decimal" value={amount} onChange={(e) => setAmount(digitsOnly(e.target.value))} className={FIELD} />
        </div>
        <div>
          <label htmlFor="payDate" className="mb-1 block text-[11px] text-stone-400">
            Received on
          </label>
          <input id="payDate" type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} className={FIELD} />
        </div>
        <div>
          <label htmlFor="payRef" className="mb-1 block text-[11px] text-stone-400">
            Reference (optional)
          </label>
          <input id="payRef" value={reference} onChange={(e) => setReference(e.target.value)} className={FIELD} />
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy || !(Number(amount) > 0) || !receivedOn}
        onClick={add}
        className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 transition hover:border-stone-300 disabled:opacity-50 sm:w-auto"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
        Add payment
      </button>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-stone-400">{label}</dt>
      <dd className="text-stone-900">{value}</dd>
    </div>
  );
}

function Row({ label, value, hint, muted }: { label: string; value: string; hint?: string | null; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={muted ? "text-stone-400" : "text-stone-600"}>{label}</dt>
      <dd className="text-right">
        <span className={`tabular-nums ${muted ? "text-stone-400" : "font-medium text-stone-900"}`}>{value}</span>
        {hint && <span className="block text-xs text-amber-700">{hint}</span>}
      </dd>
    </div>
  );
}

// ============================================================================
// Cancel (project still waiting on the labour head)
// ============================================================================

function CancelCard({
  project,
  onChanged,
  onUnauthorized,
}: {
  project: SiteProjectDTO;
  onChanged: (p: SiteProjectDTO) => void;
  onUnauthorized: (reason?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const res = await internalFetch("ADMIN", `/api/admin/projects/${project.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "REJECT", note: reason }),
      });
      if (res.status === 401) return onUnauthorized();
      const data = (await res.json()) as ApiJson<{ project?: SiteProjectDTO }>;
      if (!res.ok || !data.project) return setError(data?.error ?? "Could not cancel the project.");
      onChanged(data.project);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={CARD}>
      {project.status === "ASSIGNED" && (
        <p className="text-sm text-stone-700">
          Waiting for <span className="font-semibold">{project.labourHead.name}</span> to open this project and enter the
          materials and prices.
        </p>
      )}
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-medium text-red-700 transition hover:bg-red-50 sm:w-auto ${
            project.status === "ASSIGNED" ? "mt-3" : ""
          }`}
        >
          <XCircle className="h-4 w-4" /> Cancel project
        </button>
      ) : (
        <div className={`rounded-xl border border-stone-200 bg-stone-50 p-3 ${project.status === "ASSIGNED" ? "mt-3" : ""}`}>
          <label htmlFor="cancelReason" className="block text-sm font-medium text-stone-700">
            Why are you cancelling this project?
          </label>
          <textarea
            id="cancelReason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Customer cancelled"
            className={`${FIELD} mt-1.5`}
          />
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={cancel}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-60 sm:flex-none"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Cancel project
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setReason("");
              }}
              className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-600"
            >
              Keep it
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

// ============================================================================
// New / edit project form
// ============================================================================

function ProjectForm({
  editing,
  initialQuoteId,
  options,
  optionsError,
  onUnauthorized,
  onCancel,
  onSaved,
}: {
  editing: SiteProjectDTO | null;
  /** A quote to start from (the Checker's "Create site project" button). */
  initialQuoteId: string | null;
  options: ProjectOptionsDTO | null;
  optionsError: string | null;
  onUnauthorized: (reason?: string) => void;
  onCancel: () => void;
  onSaved: (p: SiteProjectDTO) => void;
}) {
  const [labourHeadId, setLabourHeadId] = useState(editing?.labourHead.id ?? "");
  const [quoteId, setQuoteId] = useState(editing?.quote?.id ?? "");
  const [clientName, setClientName] = useState(editing?.clientName ?? "");
  const [siteAddress, setSiteAddress] = useState(editing?.siteAddress ?? "");
  const [city, setCity] = useState(editing?.city ?? "Lahore");
  const [systemSizeKw, setSystemSizeKw] = useState(editing?.systemSizeKw?.toString() ?? "");
  const [plannedStartDate, setPlannedStartDate] = useState(editing?.plannedStartDate ?? "");
  const [crewSize, setCrewSize] = useState(editing?.crewSize?.toString() ?? "");
  const [estimatedDays, setEstimatedDays] = useState(editing?.estimatedDays?.toString() ?? "");
  const [scopeNotes, setScopeNotes] = useState(editing?.scopeNotes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The labour head and quote link are fixed once materials have been entered.
  const assignmentLocked = editing !== null && editing.status !== "ASSIGNED";

  function pickQuote(id: string) {
    setQuoteId(id);
    const q = options?.quotes.find((x) => x.id === id);
    if (!q) return;
    setClientName(q.clientName);
    setCity(q.city);
    if (q.address) setSiteAddress(q.address);
    setSystemSizeKw(String(q.systemKw));
  }

  // Started from a quote: fill the form in once the quote list has loaded, or say
  // why it can't be (it already has a project, or it isn't approved).
  const [startedFrom, setStartedFrom] = useState<{ ok: boolean; quoteNumber?: string } | null>(null);
  useEffect(() => {
    if (!initialQuoteId || editing || !options || startedFrom) return;
    const id = setTimeout(() => {
      const q = options.quotes.find((x) => x.id === initialQuoteId);
      if (q) {
        pickQuote(initialQuoteId);
        setStartedFrom({ ok: true, quoteNumber: q.quoteNumber });
      } else {
        setStartedFrom({ ok: false });
      }
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuoteId, options]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await internalFetch("ADMIN", editing ? `/api/admin/projects/${editing.id}` : "/api/admin/projects", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          labourHeadId,
          quoteId: quoteId || null,
          clientName,
          siteAddress,
          city,
          systemSizeKw: systemSizeKw ? Number(systemSizeKw) : null,
          plannedStartDate: plannedStartDate || null,
          crewSize: crewSize ? Number(crewSize) : null,
          estimatedDays: estimatedDays ? Number(estimatedDays) : null,
          scopeNotes: scopeNotes || null,
        }),
      });
      if (res.status === 401) return onUnauthorized();
      const data = (await res.json()) as ApiJson<{ project?: SiteProjectDTO }>;
      if (!res.ok || !data.project) return setError(data?.error ?? "Could not save the project.");
      onSaved(data.project);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const label = "mb-1 block text-xs font-medium text-stone-500";

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-3xl space-y-4">
      <button type="button" onClick={onCancel} className="flex min-h-11 items-center gap-1.5 text-sm text-stone-500 hover:text-stone-900">
        <ArrowLeft className="h-4 w-4" /> Back to projects
      </button>

      {startedFrom?.ok && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          Filled in from quote {startedFrom.quoteNumber}. Choose the labour head and save.
        </p>
      )}
      {startedFrom && !startedFrom.ok && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          That quote already has a project, or it isn&apos;t approved yet. You can still fill the form in by hand.
        </p>
      )}

      <div className={`${CARD} space-y-4`}>
        <div>
          <h2 className="text-lg font-semibold text-stone-900">{editing ? "Edit project details" : "New project"}</h2>
          <p className="mt-0.5 text-sm text-stone-500">
            {editing
              ? "The labour head sees these details. Materials and prices are entered by them."
              : "Fill in the site details and pick the labour head. They will only need to enter the materials."}
          </p>
        </div>

        {optionsError && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {optionsError}
          </p>
        )}

        <div>
          <label htmlFor="labourHeadId" className={label}>
            Labour head
          </label>
          <select
            id="labourHeadId"
            value={labourHeadId}
            onChange={(e) => setLabourHeadId(e.target.value)}
            disabled={assignmentLocked}
            required
            className={`${FIELD} disabled:bg-stone-100 disabled:text-stone-500`}
          >
            <option value="">{options ? "Select a labour head…" : "Loading…"}</option>
            {/* Keep the current labour head selectable even if they were
                deactivated since, so an edit doesn't silently blank it. */}
            {editing && !options?.labourHeads.some((l) => l.id === editing.labourHead.id) && (
              <option value={editing.labourHead.id}>{editing.labourHead.name}</option>
            )}
            {options?.labourHeads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          {options && options.labourHeads.length === 0 && (
            <p className="mt-1 text-xs text-amber-700">No labour heads yet. Add one under Team, in the Field Engineers section.</p>
          )}
          {assignmentLocked && (
            <p className="mt-1 text-xs text-stone-400">Fixed once the labour head has entered materials.</p>
          )}
        </div>

        <div>
          <label htmlFor="quoteId" className={label}>
            Customer quote <span className="text-stone-400">(optional, fills in the details below)</span>
          </label>
          <select
            id="quoteId"
            value={quoteId}
            onChange={(e) => pickQuote(e.target.value)}
            disabled={assignmentLocked}
            className={`${FIELD} disabled:bg-stone-100 disabled:text-stone-500`}
          >
            <option value="">Not linked</option>
            {editing?.quote && !options?.quotes.some((q) => q.id === editing.quote?.id) && (
              <option value={editing.quote.id}>{editing.quote.quoteNumber}</option>
            )}
            {options?.quotes.map((q) => (
              <option key={q.id} value={q.id}>
                {q.quoteNumber} · {q.clientName} · {q.systemKw} kW
              </option>
            ))}
          </select>
          {options && options.quotes.length === 0 && !editing?.quote && (
            <p className="mt-1 text-xs text-stone-400">No approved quotes are waiting for a site project.</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="clientName" className={label}>
              Client name
            </label>
            <input id="clientName" value={clientName} onChange={(e) => setClientName(e.target.value)} required className={FIELD} />
          </div>
          <div>
            <label htmlFor="city" className={label}>
              City
            </label>
            <input id="city" value={city} onChange={(e) => setCity(e.target.value)} required className={FIELD} />
          </div>
        </div>
        <div>
          <label htmlFor="siteAddress" className={label}>
            Site address
          </label>
          <input id="siteAddress" value={siteAddress} onChange={(e) => setSiteAddress(e.target.value)} required className={FIELD} />
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label htmlFor="systemSizeKw" className={label}>
              System size (kW)
            </label>
            <input id="systemSizeKw" inputMode="decimal" value={systemSizeKw} onChange={(e) => setSystemSizeKw(digitsOnly(e.target.value))} className={FIELD} />
          </div>
          <div>
            <label htmlFor="plannedStartDate" className={label}>
              Planned start
            </label>
            <input id="plannedStartDate" type="date" value={plannedStartDate} onChange={(e) => setPlannedStartDate(e.target.value)} className={FIELD} />
          </div>
          <div>
            <label htmlFor="crewSize" className={label}>
              Crew size
            </label>
            <input id="crewSize" inputMode="numeric" value={crewSize} onChange={(e) => setCrewSize(digitsOnly(e.target.value))} className={FIELD} />
          </div>
          <div>
            <label htmlFor="estimatedDays" className={label}>
              Estimated days
            </label>
            <input id="estimatedDays" inputMode="numeric" value={estimatedDays} onChange={(e) => setEstimatedDays(digitsOnly(e.target.value))} className={FIELD} />
          </div>
        </div>

        <div>
          <label htmlFor="scopeNotes" className={label}>
            Scope of work <span className="text-stone-400">(optional)</span>
          </label>
          <textarea id="scopeNotes" rows={3} value={scopeNotes} onChange={(e) => setScopeNotes(e.target.value)} className={FIELD} />
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="submit"
            disabled={busy || !labourHeadId}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 disabled:opacity-60 sm:w-auto"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {editing ? "Save changes" : "Create and assign"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 w-full rounded-xl border border-stone-200 bg-white px-5 py-2.5 text-sm font-medium text-stone-600 sm:w-auto"
          >
            Cancel
          </button>
        </div>
      </div>
    </form>
  );
}

// ============================================================================
// Customer changes after approval (its own maker-checker round per change)
// ============================================================================

const CHANGE_TONE: Record<SiteChangeDTO["status"], string> = {
  REQUESTED: "bg-indigo-100 text-indigo-800",
  SUBMITTED: "bg-amber-100 text-amber-800",
  REVISION_REQUESTED: "bg-orange-100 text-orange-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-red-100 text-red-800",
};

function ChangeRequests({
  project,
  onChanged,
  onUnauthorized,
}: {
  project: SiteProjectDTO;
  onChanged: (p: SiteProjectDTO) => void;
  onUnauthorized: (reason?: string) => void;
}) {
  const canRaise = project.status === "APPROVED" || project.status === "IN_PROGRESS";
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [openRows, setOpenRows] = useState<AdminLine[]>([newAdminLine(0)]);
  const [openFee, setOpenFee] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** One POST helper for every change action: opening a request and the review. */
  async function post(path: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await internalFetch("ADMIN", `/api/admin/projects/${project.id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        onUnauthorized();
        return false;
      }
      const data = (await res.json()) as ApiJson<{ project?: SiteProjectDTO }>;
      if (!res.ok || !data.project) {
        setError(data?.error ?? "Could not save the change.");
        return false;
      }
      onChanged(data.project);
      return true;
    } catch {
      setError("Network error. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function openRequest() {
    if (await post("changes", { description, lines: validAdminLines(openRows), labourFeePKR: Number(openFee) || 0 })) {
      setDescription("");
      setOpenRows([newAdminLine(0)]);
      setOpenFee("");
      setOpen(false);
    }
  }

  const approvedDelta = roundMoney(project.changes.reduce((sum, c) => sum + (c.status === "APPROVED" ? (c.payoutDeltaPKR ?? 0) : 0), 0));
  const openCount = project.changes.filter((c) => OPEN_CHANGE_STATUSES.includes(c.status)).length;

  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400">Customer changes</p>
          {openCount > 0 && <p className="mt-0.5 text-xs text-amber-700">{openCount} open. End the site only after they are decided.</p>}
        </div>
        {canRaise && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-sm font-medium text-violet-800 hover:bg-violet-100"
          >
            <Plus className="h-4 w-4" /> New change request
          </button>
        )}
      </div>

      {open && (
        <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
          <label htmlFor="changeDescription" className="text-sm font-medium text-stone-700">
            What does the customer want changed?
          </label>
          <textarea
            id="changeDescription"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="For example: a bigger battery, one more panel row, a longer cable run"
            className={`${FIELD} mt-1.5`}
          />
          <p className="mt-3 text-sm font-medium text-stone-700">Items (optional)</p>
          <p className="mb-1.5 text-xs text-stone-500">Enter them yourself if you already know them. Leave empty to ask the labour head to enter them. The approved quotation stays as it is.</p>
          <AdminLineRows rows={openRows} onChange={setOpenRows} idPrefix="open" />
          {validAdminLines(openRows).length > 0 && (
            <div className="mt-2">
              <label htmlFor="openChangeFee" className="text-xs font-medium text-stone-600">Labour head extra fee (Rs)</label>
              <input id="openChangeFee" inputMode="decimal" value={openFee} onChange={(e) => setOpenFee(digitsOnly(e.target.value))} className={`${FIELD} mt-1 sm:!w-48`} />
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy || description.trim().length < 3}
              onClick={() => void openRequest()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} {validAdminLines(openRows).length > 0 ? "Open for review" : "Send to labour head"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-700 hover:bg-stone-100">
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">
          {error}
        </p>
      )}

      {project.changes.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500">No changes yet. Raise one here when the customer asks for something extra after approval.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {project.changes.map((c) => (
            <ChangeItem key={c.id} change={c} busy={busy} onReview={(body) => post(`changes/${c.id}/review`, body)} />
          ))}
        </ul>
      )}

      {project.payoutPKR !== null && approvedDelta !== 0 && (
        <dl className="mt-4 space-y-1 border-t border-stone-100 pt-3 text-sm">
          <Row label="Original payout" value={formatPKR(project.originalPayoutPKR ?? 0)} />
          <Row label="Approved changes" value={`${approvedDelta >= 0 ? "+" : "-"}${formatPKR(Math.abs(approvedDelta))}`} />
          <Row label="Payout now" value={formatPKR(project.payoutPKR)} />
        </dl>
      )}
    </div>
  );
}

function ChangeItem({
  change,
  busy,
  onReview,
}: {
  change: SiteChangeDTO;
  busy: boolean;
  onReview: (body: unknown) => Promise<boolean>;
}) {
  const reviewable = change.status === "SUBMITTED";
  const [draft, setDraft] = useState<Record<string, { qty: string; price: string }>>(() =>
    Object.fromEntries(change.lines.map((l) => [l.id, { qty: String(l.approvedQuantity ?? l.quantity), price: String(l.approvedUnitPricePKR ?? l.proposedUnitPricePKR) }])),
  );
  const [fee, setFee] = useState(String(change.labourFeePKR ?? change.proposedLabourFeePKR));
  const [customerExtra, setCustomerExtra] = useState(change.customerExtraPKR === null ? "" : String(change.customerExtraPKR));
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState("");
  const [extraRows, setExtraRows] = useState<AdminLine[]>([]);
  const extraLines = validAdminLines(extraRows);

  const materialsDelta = sumChangeLinesPKR([
    ...change.lines.map((l) => ({ kind: l.kind, quantity: Number(draft[l.id]?.qty) || 0, unitPricePKR: Number(draft[l.id]?.price) || 0 })),
    ...extraLines,
  ]);
  const payoutDelta = roundMoney(materialsDelta + (Number(fee) || 0));
  const customerExtraNum = Number(customerExtra) || 0;
  const margin = roundMoney(customerExtraNum - payoutDelta);
  const signed = (n: number) => `${n >= 0 ? "+" : "-"}${formatPKR(Math.abs(n))}`;

  return (
    <li className="rounded-xl border border-stone-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-stone-900">Change {change.number}</p>
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none ${CHANGE_TONE[change.status]}`}>{SITE_CHANGE_STATUS_LABEL[change.status]}</span>
      </div>
      <p className="mt-1 whitespace-pre-line text-sm text-stone-700">{change.description}</p>
      <p className="mt-0.5 text-xs text-stone-500">
        Raised by {change.requestedByLabel} · {formatDateTime(change.createdAt)}
      </p>

      {change.status === "REQUESTED" && <p className="mt-2 text-sm text-stone-600">Waiting for the labour head to enter the items and prices.</p>}
      {change.status === "REVISION_REQUESTED" && change.reviewNote && <p className="mt-2 text-sm text-orange-800">Sent back: {change.reviewNote}</p>}
      {change.status === "REJECTED" && change.reviewNote && <p className="mt-2 text-sm text-red-700">Rejected: {change.reviewNote}</p>}

      {change.lines.length > 0 && (
        <ul className="mt-3 divide-y divide-stone-100">
          {change.lines.map((l) => (
            <li key={l.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-stone-900">
                  <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${l.kind === "ADD" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                    {l.kind === "ADD" ? "Add" : "Remove"}
                  </span>
                  {l.name}
                </span>
                {!reviewable && (
                  <span className="tabular-nums text-stone-700">
                    {l.kind === "REMOVE" ? "-" : ""}
                    {formatPKR(lineTotalPKR(l.approvedQuantity ?? l.quantity, l.approvedUnitPricePKR ?? l.proposedUnitPricePKR))}
                  </span>
                )}
              </div>
              {reviewable ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                  <span>
                    Asked {l.quantity} {l.unit} × {formatPKR(l.proposedUnitPricePKR)}
                  </span>
                  <label className="sr-only" htmlFor={`cq-${l.id}`}>Approved quantity</label>
                  <input
                    id={`cq-${l.id}`}
                    inputMode="decimal"
                    value={draft[l.id]?.qty ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, [l.id]: { ...d[l.id], qty: digitsOnly(e.target.value) } }))}
                    className={`${FIELD} !w-20`}
                  />
                  <span>×</span>
                  <label className="sr-only" htmlFor={`cp-${l.id}`}>Approved unit price</label>
                  <input
                    id={`cp-${l.id}`}
                    inputMode="decimal"
                    value={draft[l.id]?.price ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, [l.id]: { ...d[l.id], price: digitsOnly(e.target.value) } }))}
                    className={`${FIELD} !w-28`}
                  />
                </div>
              ) : (
                <p className="text-xs text-stone-500">
                  {l.quantity} {l.unit} × {formatPKR(l.proposedUnitPricePKR)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {reviewable && (
        <div className="mt-3 space-y-3 rounded-xl bg-stone-50 p-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-stone-600">Lines you add yourself</p>
            {extraRows.length === 0 ? (
              <button
                type="button"
                onClick={() => setExtraRows([newAdminLine(0)])}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100"
              >
                <Plus className="h-4 w-4" /> Add a line
              </button>
            ) : (
              <AdminLineRows rows={extraRows} onChange={setExtraRows} idPrefix={`rv-${change.id}`} />
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`cf-${change.id}`} className="text-xs font-medium text-stone-600">Labour head extra fee (Rs)</label>
              <input id={`cf-${change.id}`} inputMode="decimal" value={fee} onChange={(e) => setFee(digitsOnly(e.target.value))} className={`${FIELD} mt-1`} />
            </div>
            <div>
              <label htmlFor={`cc-${change.id}`} className="text-xs font-medium text-stone-600">Customer pays extra (Rs)</label>
              <input id={`cc-${change.id}`} inputMode="decimal" value={customerExtra} onChange={(e) => setCustomerExtra(digitsOnly(e.target.value))} placeholder="0 if free" className={`${FIELD} mt-1`} />
            </div>
          </div>
          <dl className="space-y-1 text-sm">
            <Row label="Added to labour head payout" value={signed(payoutDelta)} />
            <Row label="Charged to customer" value={formatPKR(customerExtraNum)} />
            <Row
              label="Margin on this change"
              value={signed(margin)}
              hint={margin < 0 ? "This change loses money." : customerExtraNum > 0 && (margin / customerExtraNum) * 100 < MIN_JOB_MARGIN_PERCENT ? `Under ${MIN_JOB_MARGIN_PERCENT}% margin.` : null}
            />
          </dl>
          <label className="flex items-start gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4" />
            The customer has agreed to this change and its price.
          </label>
          <div>
            <label htmlFor={`cn-${change.id}`} className="text-xs font-medium text-stone-600">Note (required to send back or reject)</label>
            <input id={`cn-${change.id}`} value={note} onChange={(e) => setNote(e.target.value)} className={`${FIELD} mt-1`} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !agreed}
              onClick={() =>
                void onReview({
                  decision: "APPROVE",
                  labourFeePKR: Number(fee) || 0,
                  customerExtraPKR: customerExtraNum,
                  customerAgreed: agreed,
                  note: note || null,
                  newLines: extraLines,
                  lines: change.lines.map((l) => ({ id: l.id, approvedQuantity: Number(draft[l.id]?.qty) || 0, approvedUnitPricePKR: Number(draft[l.id]?.price) || 0 })),
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Approve
            </button>
            <button
              type="button"
              disabled={busy || !note.trim()}
              onClick={() => void onReview({ decision: "REVISION", note })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-3.5 py-2 text-sm font-medium text-orange-800 hover:bg-orange-100 disabled:opacity-60"
            >
              <MessageSquareWarning className="h-4 w-4" /> Send back
            </button>
            <button
              type="button"
              disabled={busy || !note.trim()}
              onClick={() => void onReview({ decision: "REJECT", note })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-60"
            >
              <XCircle className="h-4 w-4" /> Reject
            </button>
          </div>
        </div>
      )}

      {change.status === "APPROVED" && (
        <dl className="mt-3 space-y-1 border-t border-stone-100 pt-2 text-sm">
          <Row label="Added to labour head payout" value={signed(change.payoutDeltaPKR ?? 0)} />
          <Row label="Charged to customer" value={formatPKR(change.customerExtraPKR ?? 0)} />
        </dl>
      )}
    </li>
  );
}

/** Lines the Super Admin types in themselves, when opening a change or while
 *  reviewing one. Rows with a name, quantity and price count; the rest are ignored. */
interface AdminLine {
  key: number;
  kind: "ADD" | "REMOVE";
  name: string;
  unit: string;
  quantity: string;
  unitPrice: string;
}

const newAdminLine = (key: number): AdminLine => ({ key, kind: "ADD", name: "", unit: "pcs", quantity: "", unitPrice: "" });

const validAdminLines = (rows: AdminLine[]) =>
  rows
    .filter((r) => r.name.trim() && Number(r.quantity) > 0 && Number(r.unitPrice) > 0)
    .map((r) => ({ kind: r.kind, name: r.name.trim(), unit: r.unit.trim() || "pcs", quantity: Number(r.quantity), unitPricePKR: Number(r.unitPrice) }));

function AdminLineRows({ rows, onChange, idPrefix }: { rows: AdminLine[]; onChange: (rows: AdminLine[]) => void; idPrefix: string }) {
  const patch = (key: number, p: Partial<AdminLine>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.key} className="grid gap-2 rounded-lg border border-stone-200 bg-white p-2 sm:grid-cols-[6rem_minmax(0,1fr)_4.5rem_4.5rem_6.5rem_2rem]">
          <select aria-label="Add or remove" value={r.kind} onChange={(e) => patch(r.key, { kind: e.target.value as "ADD" | "REMOVE" })} className={FIELD}>
            <option value="ADD">Add</option>
            <option value="REMOVE">Remove</option>
          </select>
          <input id={`${idPrefix}-n-${r.key}`} aria-label="Item name" placeholder="Item" value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} className={FIELD} />
          <input aria-label="Quantity" inputMode="decimal" placeholder="Qty" value={r.quantity} onChange={(e) => patch(r.key, { quantity: digitsOnly(e.target.value) })} className={FIELD} />
          <input aria-label="Unit" placeholder="Unit" value={r.unit} onChange={(e) => patch(r.key, { unit: e.target.value })} className={FIELD} />
          <input aria-label="Price each" inputMode="decimal" placeholder="Price each" value={r.unitPrice} onChange={(e) => patch(r.key, { unitPrice: digitsOnly(e.target.value) })} className={FIELD} />
          <button
            type="button"
            aria-label="Remove row"
            onClick={() => onChange(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [newAdminLine(r.key + 1)])}
            className="flex items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-500 hover:bg-stone-100"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...rows, newAdminLine(Math.max(0, ...rows.map((r) => r.key)) + 1)])}
        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100"
      >
        <Plus className="h-4 w-4" /> Add a line
      </button>
    </div>
  );
}
