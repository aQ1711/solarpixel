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
  { id: "inverterMount", priority: "MEDIUM", label: "Inverter mounted straight, shaded, with airflow gap" },
  { id: "inverterScreen", priority: "HIGH", label: "Inverter screen shows NO red light or error code" },
  { id: "dbBox", priority: "HIGH", label: "AC/DC breakers, SPD, and switches fitted properly in DB box" },
  { id: "earthing", priority: "HIGH", label: "Earthing wire connected to frame, inverter, and earth pit" },
  { id: "battery", priority: "HIGH", label: "Battery terminals tight with no corrosion (if hybrid/battery)" },
] as const;

export type DefectPriority = "HIGH" | "MEDIUM" | "LOW";
export const PRIORITY_LABEL: Record<DefectPriority, string> = { HIGH: "High priority", MEDIUM: "Medium priority", LOW: "Low priority" };
export const PRIORITY_RANK: Record<DefectPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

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

export type MediaKind = "walkthrough" | "inverter" | "dbBox" | "defect";
export const MEDIA_KIND_LABEL: Record<MediaKind, string> = {
  walkthrough: "Full walkthrough video",
  inverter: "Inverter screen",
  dbBox: "Open DB box",
  defect: "Defect close-up",
};

export interface InspectionMedia {
  kind: MediaKind;
  url: string;
  caption: string;
  isVideo: boolean;
}

export interface InspectionDTO {
  id: string;
  ticketCode: string;
  status: "PLANNED" | "COMPLETED";
  customerName: string;
  siteAddress: string;
  systemSizeKw: number;
  inverterModel: string;
  scheduledDate: string;
  installerName: string | null;
  checklist: ChecklistEntry[] | null;
  readings: Partial<Readings> | null;
  rating: number | null;
  overallStatus: OverallStatus | null;
  inspectorName: string | null;
  notes: string | null;
  media: InspectionMedia[] | null;
  completedAt: string | null;
  createdAt: string;
}

/** What the field team sees when they open a link: the planned visit only. */
export type PublicInspectionDTO = Pick<
  InspectionDTO,
  "ticketCode" | "status" | "customerName" | "siteAddress" | "systemSizeKw" | "inverterModel" | "scheduledDate" | "installerName"
>;
