/**
 * Field inspection checklist, safe to import from client and server code.
 * The ids are stored with each submission, so never reuse or renumber one.
 */

export type CheckResult = "OK" | "ISSUE" | "NA";

export const CHECKLIST_ITEMS = [
  { id: "panels", priority: "MEDIUM", label: "Solar panels free from cracks, chips, or burn marks" },
  { id: "frame", priority: "MEDIUM", label: "Mounting frame solid and tightly bolted (no loose nuts)" },
  { id: "orientation", priority: "LOW", label: "Panels facing south and free from shade" },
  { id: "waterproofing", priority: "MEDIUM", label: "Roof holes/bolts properly waterproofed (silicone/bitumen)" },
  { id: "wiring", priority: "HIGH", label: "All wires inside PVC/GI pipes (no hanging loose wires)" },
  { id: "connectors", priority: "HIGH", label: "MC4 DC/AC connectors tight, not melted or wet" },
  { id: "labels", priority: "LOW", label: "Cables properly labelled (+/- / Strings)" },
  { id: "dbBox", priority: "HIGH", label: "AC/DC breakers, SPD, and switches fitted properly in DB box" },
  { id: "earthing", priority: "HIGH", label: "Earthing wire connected to frame, inverter, and earth pit" },
  { id: "lightningArrestor", priority: "MEDIUM", label: "Lightning arrestor fitted and connected to earth" },
  // Design and quality: judgement calls an experienced inspector makes on site.
  { id: "phaseDesign", priority: "HIGH", label: "Phase setup suits the load (3 phase load not forced onto single phase, load balanced)" },
  { id: "wiringQuality", priority: "HIGH", label: "Cables are good quality and correctly sized (no cheap or undersized cable)" },
  { id: "inverterQuality", priority: "MEDIUM", label: "Inverters are genuine, good quality units (no cheap or unreliable brands)" },
  { id: "environment", priority: "MEDIUM", label: "Equipment area is clean, dry and ventilated" },
] as const;

/**
 * Checks that need a photo whenever they are answered OK or Issue Found
 * (N/A needs none). Every other check only takes a photo when it fails.
 */
export const PHOTO_REQUIRED_ITEMS: readonly string[] = ["earthing", "dbBox", "lightningArrestor"];

/** Short names for the photo prompts on the field form. */
/** Plain-language reason a failed check matters, shown to the customer under each issue in the report. */
export const IMPACT: Record<string, string> = {
  panels: "Dirty, cracked or shaded panels produce less power and can overheat.",
  frame: "A loose frame can shift in wind and damage the panels or the roof.",
  orientation: "Panels facing the wrong way or tilted badly lose daily output.",
  waterproofing: "Gaps let water in, which causes leaks and electrical faults.",
  wiring: "Poor wiring can overheat and is a fire risk.",
  connectors: "A loose or damaged connector can arc and burn.",
  labels: "Missing labels make repairs slower and less safe for technicians.",
  dbBox: "A faulty distribution box can cause shocks, trips or fire.",
  earthing: "Without good earthing, a fault can put current into the metal frame and lightning damage is more likely.",
  lightningArrestor: "Without a working arrestor, a lightning strike can destroy the inverter and panels.",
  mount: "A badly placed inverter overheats and shuts down early.",
  screen: "An error on the inverter screen means it is faulting or not producing properly.",
  terminals: "Loose or corroded terminals overheat and can start a fire.",
  operation: "The battery is not charging or discharging as it should, so backup power is unreliable.",
  condition: "Swelling, leaks or heat in a battery is a safety risk.",
  dcac: "Panels far larger than the inverters waste power on sunny days and keep the inverters at their limit, which shortens their life.",
  phaseDesign: "A 3 phase load fed from one phase, or split unevenly, overloads that phase and risks tripping and equipment damage.",
  wiringQuality: "Cheap or undersized cable wastes energy as heat and is a fire risk.",
  inverterQuality: "Low quality inverters fail early, perform poorly and may not protect the system properly.",
  environment: "Dust and heat shorten the life of inverters and batteries.",
};

export const PHOTO_PROMPT: Record<string, string> = {
  earthing: "Earth pit and connection, with the earth meter reading",
  dbBox: "Open DB box showing breakers and wiring",
  lightningArrestor: "Each lightning arrestor, one photo per unit",
};

export const VOLTAGE_PHOTO_POINT = "reading:voltage";

/** One or two words per check, for the compact tick lists on the report. */
export const SHORT_LABEL: Record<string, string> = {
  panels: "Panels",
  frame: "Frame",
  orientation: "Orientation",
  waterproofing: "Waterproofing",
  wiring: "Wiring",
  connectors: "Connectors",
  labels: "Labelling",
  dbBox: "DB box",
  earthing: "Earthing",
  lightningArrestor: "Lightning arrestor",
  phaseDesign: "Phase setup",
  wiringQuality: "Cable quality",
  inverterQuality: "Inverter quality",
  environment: "Equipment area",
  dcac: "Panel to inverter size",
  mount: "Mounting",
  screen: "Screen",
  terminals: "Terminals",
  operation: "Operation",
  condition: "Condition",
};

export const READING_SHORT: Record<string, string> = {
  stringDcVoltage: "DC volts",
  acVoltageLN: "AC line to neutral",
  acVoltageLE: "AC line to earth",
  acVoltageNE: "AC neutral to earth",
  currentGenerationKw: "Generation",
  earthResistanceOhm: "Earth resistance",
};

/** Evidence groups shown on the report, in this order. A photo's `point` says where it belongs. */
export const EVIDENCE_GROUPS = [
  { point: "site:earthing", label: "Earthing" },
  { point: "site:lightningArrestor", label: "Lightning arrestors" },
  { point: VOLTAGE_PHOTO_POINT, label: "Voltage reading" },
  { point: "site:dbBox", label: "DB box and wiring" },
  { point: "inverter", label: "Inverter screen" },
] as const;

export type DefectPriority = "HIGH" | "MEDIUM" | "LOW";
export const PRIORITY_LABEL: Record<DefectPriority, string> = { HIGH: "High priority", MEDIUM: "Medium priority", LOW: "Low priority" };
export const PRIORITY_RANK: Record<DefectPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

/**
 * Per-unit checks. A site can have several inverters and several batteries,
 * so these are answered once for EACH unit (they replaced the single
 * inverter/battery lines of the original 12-item list).
 */
export const INVERTER_CHECKS = [
  { id: "mount", priority: "MEDIUM", label: "Mounted straight, shaded, with airflow gap" },
  { id: "screen", priority: "HIGH", label: "Screen shows NO red light or error code" },
] as const;

export const BATTERY_CHECKS = [
  { id: "terminals", priority: "HIGH", label: "Terminals tight with no corrosion" },
  { id: "operation", priority: "HIGH", label: "Charges and discharges normally (operation test)" },
  { id: "condition", priority: "MEDIUM", label: "No swelling, leaks, unusual heat, and room to ventilate" },
] as const;

export interface UnitCheck {
  id: string;
  result: CheckResult;
  remark: string;
}

export interface InverterUnit {
  label: string;
  model: string;
  serial: string;
  /** Rated size from the nameplate, in kW. Older reports do not have it. */
  ratedKw?: string;
  outputKw: string;
  checks: UnitCheck[];
}

export interface BatteryUnit {
  label: string;
  model: string;
  capacityKwh: string;
  voltageV: string;
  socPercent: string;
  tempC: string;
  checks: UnitCheck[];
}

export type ChecklistId = (typeof CHECKLIST_ITEMS)[number]["id"];

export interface ChecklistEntry {
  id: ChecklistId;
  label: string;
  result: CheckResult;
  remark: string;
}

export const RESULT_LABEL: Record<CheckResult, string> = { OK: "OK", ISSUE: "Issue Found", NA: "N/A" };

export const READING_FIELDS = [
  { key: "stringDcVoltage", label: "String DC Voltage (Voc / Vmp)", unit: "V" },
  { key: "acVoltageLN", label: "AC Output Voltage, Line to Neutral", unit: "V" },
  { key: "acVoltageLE", label: "AC Output Voltage, Line to Earth", unit: "V" },
  { key: "acVoltageNE", label: "AC Output Voltage, Neutral to Earth", unit: "V" },
  { key: "currentGenerationKw", label: "Current Generation", unit: "kW" },
  { key: "earthResistanceOhm", label: "Earth Resistance", unit: "Ohm" },
] as const;

export type ReadingKey = (typeof READING_FIELDS)[number]["key"];
export type Readings = Record<ReadingKey, string>;

export type OverallStatus = "SAFE" | "MINOR" | "CRITICAL";
export const OVERALL_STATUS_LABEL: Record<OverallStatus, string> = {
  SAFE: "Safe & Operating",
  MINOR: "Minor Fixes Needed",
  CRITICAL: "Critical Issues",
};

export type MediaKind = "walkthrough" | "inverter" | "dbBox" | "defect" | "evidence";
export const MEDIA_KIND_LABEL: Record<MediaKind, string> = {
  walkthrough: "Full walkthrough video",
  inverter: "Inverter screen",
  dbBox: "Open DB box",
  defect: "Defect close-up",
  evidence: "Evidence photo",
};

export interface InspectionMedia {
  kind: MediaKind;
  /** Which check this photo belongs to: "site:earthing", "inv0:screen", "bat1:terminals", "reading:voltage", "inverter". Older records have none. */
  point?: string;
  url: string;
  caption: string;
  isVideo: boolean;
}

export type RecommendationCategory = "WIRING" | "SYSTEM" | "SAFETY" | "UPGRADE" | "OTHER";
export const RECOMMENDATION_CATEGORIES: RecommendationCategory[] = ["WIRING", "SYSTEM", "SAFETY", "UPGRADE", "OTHER"];
export const RECOMMENDATION_LABEL: Record<RecommendationCategory, string> = {
  WIRING: "Wiring",
  SYSTEM: "New system",
  SAFETY: "Safety",
  UPGRADE: "Upgrade",
  OTHER: "Other",
};

export interface Recommendation {
  category: RecommendationCategory;
  title: string;
  detail: string;
}

export interface InspectionDTO {
  id: string;
  ticketCode: string;
  reportToken: string;
  status: "PLANNED" | "COMPLETED";
  customerName: string;
  siteAddress: string;
  systemSizeKw: number;
  inverterModel: string;
  scheduledDate: string;
  installerName: string | null;
  panelBrand: string | null;
  panelWattageW: number | null;
  panelCount: number | null;
  checklist: ChecklistEntry[] | null;
  readings: Partial<Readings> | null;
  rating: number | null;
  overallStatus: OverallStatus | null;
  inspectorName: string | null;
  notes: string | null;
  media: InspectionMedia[] | null;
  inverters: InverterUnit[] | null;
  batteries: BatteryUnit[] | null;
  recommendations: Recommendation[] | null;
  completedAt: string | null;
  createdAt: string;
}

/** What the field team sees when they open a link: the planned visit only. */
export type PublicInspectionDTO = Pick<
  InspectionDTO,
  "ticketCode" | "status" | "customerName" | "siteAddress" | "systemSizeKw" | "inverterModel" | "scheduledDate" | "installerName" | "panelBrand" | "panelWattageW" | "panelCount"
>;
