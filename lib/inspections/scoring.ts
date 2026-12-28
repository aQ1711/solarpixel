/**
 * Inspection scoring (client and server safe, pure functions).
 *
 * Everything that decides a score lives in the constants below, so changing
 * how strict the report is means editing this block and nothing else.
 *
 * How it works:
 *  - Every checked item scores 100 (OK) or 0 (Issue Found). N/A items are left out.
 *  - Items are grouped into categories; a category's score is the mean of its items.
 *  - The overall score is the weighted mean of the categories that have data
 *    (a site with no battery simply has no battery category, and the other
 *    weights are scaled up to fill the gap).
 *  - Safety cap: if ANY high-priority item failed, the overall score cannot
 *    exceed CRITICAL_CAP, so a nice-looking site with a bad earth cannot read as "Good".
 */

import {
  BATTERY_CHECKS,
  CHECKLIST_ITEMS,
  INVERTER_CHECKS,
  type CheckResult,
  type DefectPriority,
  type InspectionDTO,
  type OverallStatus,
} from "@/lib/inspections/checklist";

export const CATEGORY_WEIGHTS = {
  panels: 20, // panels, frame, orientation, waterproofing
  electrical: 15, // wiring, connectors, labels, DB box, AC voltage
  earthing: 15, // earthing connection + earth resistance
  inverters: 15, // every inverter unit
  battery: 10, // every battery unit (left out when there is no battery)
  design: 25, // panel to inverter sizing, phase setup, cable and inverter quality, equipment area
} as const;
export type CategoryId = keyof typeof CATEGORY_WEIGHTS;

export const CATEGORY_LABEL: Record<CategoryId, string> = {
  panels: "Panels and structure",
  electrical: "Wiring and electrical",
  earthing: "Earthing",
  inverters: "Inverters",
  battery: "Batteries",
  design: "System design",
};

// Panel (DC) size divided by inverter (AC) size. Up to OK is normal; up to HIGH is
// an overload worth fixing; above that is a poor design and counts as a high-priority failure.
export const DCAC_OK_MAX = 1.3;
export const DCAC_MEDIUM_MAX = 1.5;

// Earth resistance (ohms): at or below GOOD is full marks, up to MARGINAL is half, above is a fail.
export const EARTH_GOOD_MAX_OHM = 5;
export const EARTH_MARGINAL_MAX_OHM = 10;
// Single-phase mains, 230 V nominal, plus or minus 10 percent.
export const AC_VOLTAGE_MIN = 207;
export const AC_VOLTAGE_MAX = 253;

export const CRITICAL_CAP = 59;

// Star rating from the overall score (the inspector does not pick it).
export const STAR_MIN_SCORES = [
  { stars: 5, min: 90 },
  { stars: 4, min: 75 },
  { stars: 3, min: 60 },
  { stars: 2, min: 40 },
  { stars: 1, min: 0 },
] as const;
export const GRADES = [
  { min: 85, label: "Excellent", tone: "green" },
  { min: 70, label: "Good", tone: "green" },
  { min: 50, label: "Needs attention", tone: "amber" },
  { min: 0, label: "Poor", tone: "red" },
] as const;

export interface ScoredItem {
  key: string;
  category: CategoryId;
  group: string; // "Site", "Inverter 1", "Battery 2"
  label: string;
  result: CheckResult;
  remark: string;
  priority: DefectPriority;
}

export type EarthStatus = "GOOD" | "MARGINAL" | "POOR" | "UNKNOWN";

export interface CategoryScore {
  id: CategoryId;
  label: string;
  weight: number;
  score: number | null; // null = nothing to score
  checked: number;
  issues: number;
}

export interface InspectionScore {
  overall: number | null;
  grade: string;
  tone: "green" | "amber" | "red" | "none";
  capped: boolean;
  categories: CategoryScore[];
  items: ScoredItem[];
  earthing: { status: EarthStatus; ohms: number | null };
  acVoltageOk: boolean | null;
  /** 1 to 5, worked out from the score. Null when nothing could be scored. */
  stars: number | null;
  /**
   * Worked out from the results, never chosen by the inspector:
   *  CRITICAL: a high-priority item failed, earth resistance is above the
   *            marginal limit, or the score is below 50.
   *  SAFE:     no issues at all, earth is good (or not measured), AC voltage in range.
   *  MINOR:    everything in between.
   */
  status: OverallStatus | null;
}

function num(v: string | undefined | null): number | null {
  if (v === undefined || v === null || v.trim() === "") return null;
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function status_isMarginal(s: EarthStatus): boolean {
  return s === "MARGINAL" || s === "POOR";
}

export function earthStatus(ohms: number | null): EarthStatus {
  if (ohms === null) return "UNKNOWN";
  if (ohms <= EARTH_GOOD_MAX_OHM) return "GOOD";
  if (ohms <= EARTH_MARGINAL_MAX_OHM) return "MARGINAL";
  return "POOR";
}

/** What the sizing check needs on top of the answers. All optional: without them the check is skipped. */
type DesignInputs = Partial<Pick<InspectionDTO, "panelCount" | "panelWattageW" | "systemSizeKw">>;

/** Panel kW and inverter kW, when both can be worked out. */
export function sizing(d: Pick<InspectionDTO, "inverters"> & DesignInputs): { panelKw: number; inverterKw: number; ratio: number } | null {
  const panelKw = d.panelCount && d.panelWattageW ? (d.panelCount * d.panelWattageW) / 1000 : d.systemSizeKw ?? null;
  const inverterKw = (d.inverters ?? []).reduce((a, u) => a + (num(u.ratedKw) ?? 0), 0);
  if (!panelKw || panelKw <= 0 || inverterKw <= 0) return null;
  return { panelKw, inverterKw, ratio: panelKw / inverterKw };
}

/** Every answered item in the report, from the site checklist and each unit. */
export function collectItems(d: Pick<InspectionDTO, "checklist" | "inverters" | "batteries"> & DesignInputs): ScoredItem[] {
  const out: ScoredItem[] = [];
  const categoryOf: Record<string, CategoryId> = {
    panels: "panels",
    frame: "panels",
    orientation: "panels",
    waterproofing: "panels",
    wiring: "electrical",
    connectors: "electrical",
    labels: "electrical",
    dbBox: "electrical",
    earthing: "earthing",
    lightningArrestor: "earthing",
    phaseDesign: "design",
    wiringQuality: "design",
    inverterQuality: "design",
    environment: "design",
  };
  for (const c of d.checklist ?? []) {
    const def = CHECKLIST_ITEMS.find((i) => i.id === c.id);
    out.push({
      key: `site:${c.id}`,
      category: categoryOf[c.id] ?? "electrical",
      group: "Site",
      label: c.label,
      result: c.result,
      remark: c.remark,
      priority: def?.priority ?? "MEDIUM",
    });
  }
  const size = sizing(d);
  if (size) {
    const over = size.ratio > DCAC_OK_MAX;
    out.push({
      key: "design:dcac",
      category: "design",
      group: "Site",
      label: "Panel size is matched to the inverter size",
      result: over ? "ISSUE" : "OK",
      remark: over ? `${size.panelKw.toFixed(1)} kW of panels on ${size.inverterKw.toFixed(1)} kW of inverters (${size.ratio.toFixed(1)} to 1)` : "",
      priority: size.ratio > DCAC_MEDIUM_MAX ? "HIGH" : "MEDIUM",
    });
  }
  (d.inverters ?? []).forEach((u, i) => {
    for (const c of u.checks) {
      const def = INVERTER_CHECKS.find((x) => x.id === c.id);
      if (!def) continue;
      out.push({ key: `inv${i}:${c.id}`, category: "inverters", group: u.label || `Inverter ${i + 1}`, label: def.label, result: c.result, remark: c.remark, priority: def.priority });
    }
  });
  (d.batteries ?? []).forEach((u, i) => {
    for (const c of u.checks) {
      const def = BATTERY_CHECKS.find((x) => x.id === c.id);
      if (!def) continue;
      out.push({ key: `bat${i}:${c.id}`, category: "battery", group: u.label || `Battery ${i + 1}`, label: def.label, result: c.result, remark: c.remark, priority: def.priority });
    }
  });
  return out;
}

export function scoreInspection(d: Pick<InspectionDTO, "checklist" | "inverters" | "batteries" | "readings"> & DesignInputs): InspectionScore {
  const items = collectItems(d);
  const ohms = num(d.readings?.earthResistanceOhm);
  const acLN = num(d.readings?.acVoltageLN);
  const acVoltageOk = acLN === null ? null : acLN >= AC_VOLTAGE_MIN && acLN <= AC_VOLTAGE_MAX;

  // Per-category lists of 0..100 points.
  const points: Record<CategoryId, number[]> = { panels: [], electrical: [], earthing: [], inverters: [], battery: [], design: [] };
  const issues: Record<CategoryId, number> = { panels: 0, electrical: 0, earthing: 0, inverters: 0, battery: 0, design: 0 };
  for (const it of items) {
    if (it.result === "NA") continue;
    points[it.category].push(it.result === "OK" ? 100 : 0);
    if (it.result === "ISSUE") issues[it.category] += 1;
  }
  if (ohms !== null) {
    const pts = ohms <= EARTH_GOOD_MAX_OHM ? 100 : ohms <= EARTH_MARGINAL_MAX_OHM ? 50 : 0;
    points.earthing.push(pts);
    if (pts === 0) issues.earthing += 1;
  }
  if (acVoltageOk !== null) {
    points.electrical.push(acVoltageOk ? 100 : 0);
    if (!acVoltageOk) issues.electrical += 1;
  }

  const categories: CategoryScore[] = (Object.keys(CATEGORY_WEIGHTS) as CategoryId[]).map((id) => {
    const p = points[id];
    return {
      id,
      label: CATEGORY_LABEL[id],
      weight: CATEGORY_WEIGHTS[id],
      score: p.length ? Math.round(p.reduce((a, b) => a + b, 0) / p.length) : null,
      checked: p.length,
      issues: issues[id],
    };
  });

  const scored = categories.filter((c) => c.score !== null);
  const weightSum = scored.reduce((a, c) => a + c.weight, 0);
  let overall: number | null = weightSum ? Math.round(scored.reduce((a, c) => a + c.weight * (c.score as number), 0) / weightSum) : null;

  const highFail = items.some((i) => i.result === "ISSUE" && i.priority === "HIGH") || (ohms !== null && ohms > EARTH_MARGINAL_MAX_OHM);
  let capped = false;
  if (overall !== null && highFail && overall > CRITICAL_CAP) {
    overall = CRITICAL_CAP;
    capped = true;
  }

  const grade = overall === null ? null : GRADES.find((g) => overall! >= g.min)!;

  // Earthing status = the worse of the measurement and the connection check.
  const rank: Record<EarthStatus, number> = { UNKNOWN: 0, GOOD: 1, MARGINAL: 2, POOR: 3 };
  const connection = items.find((i) => i.key === "site:earthing");
  const fromCheck: EarthStatus = !connection || connection.result === "NA" ? "UNKNOWN" : connection.result === "OK" ? "GOOD" : "POOR";
  const fromReading = earthStatus(ohms);
  const earthingStatus = rank[fromCheck] >= rank[fromReading] ? fromCheck : fromReading;

  const anyIssue = items.some((i) => i.result === "ISSUE") || acVoltageOk === false;
  let resultStatus: OverallStatus | null = null;
  if (overall !== null) {
    if (highFail || overall < 50) resultStatus = "CRITICAL";
    else if (anyIssue || status_isMarginal(earthStatus(ohms))) resultStatus = "MINOR";
    else resultStatus = "SAFE";
  }
  const stars = overall === null ? null : STAR_MIN_SCORES.find((s) => overall! >= s.min)!.stars;

  return {
    overall,
    stars,
    status: resultStatus,
    grade: grade?.label ?? "Not scored",
    tone: grade?.tone ?? "none",
    capped,
    categories,
    items,
    earthing: { status: earthingStatus, ohms },
    acVoltageOk,
  };
}
