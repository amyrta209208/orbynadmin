// Project Planner data model (schema v2).
// Every relationship uses stable ids, never array positions.

export const SCHEMA_VERSION = 2;

export type TaskStatus = "Not Started" | "In Progress" | "Blocked" | "Complete";
export type TaskPriority = "Low" | "Medium" | "High" | "Critical";
export type PresetId = "general-30" | "garage-16";

export const STATUSES: TaskStatus[] = ["Not Started", "In Progress", "Blocked", "Complete"];
export const PRIORITIES: TaskPriority[] = ["Low", "Medium", "High", "Critical"];

export type Settings = {
  name: string;
  start: string; // YYYY-MM-DD
  deadline: string;
  rate: number; // € per hour
  budget: number; // €
  workday: number; // hours per day
  excludeWeekends: boolean;
};

export type Task = {
  id: string;
  title: string;
  est: number;
  actual: number;
  progress: number;
  status: TaskStatus;
  priority: TaskPriority;
  start: string;
  due: string;
  dep: string; // predecessor task id, "" for none
  notes: string;
};

export type Shape = "rounded" | "square" | "pill" | "circle" | "star" | "diamond" | "hexagon";
export const SHAPES: Shape[] = ["rounded", "square", "pill", "circle", "star", "diamond", "hexagon"];

export type WbsKind = "task" | "category" | "side";

export type WbsNode = {
  id: string;
  kind: WbsKind;
  taskId?: string; // kind === "task": stable link to a main task
  parentId?: string; // kind === "side": parent node id (main box or another side job)
  title: string; // ignored for task-linked boxes (title comes from the task)
  notes: string;
  notesOpen: boolean;
  image: string; // data URL
  shape: Shape;
  color: string; // palette key
  x: number;
  y: number;
};

export type WbsLink = { id: string; from: string; to: string; label: string };

export type Wbs = {
  root: { visible: boolean; title: string; x: number; y: number; shape: Shape; color: string };
  nodes: WbsNode[];
  links: WbsLink[];
  width: number;
  height: number;
  zoom: number;
};

export type Risk = {
  id: string;
  description: string;
  impact: number;
  probability: number;
  actionPlan: string;
  responsible: string;
};

export type CostItem = {
  id: string;
  title: string;
  amount1: string;
  amount2: string;
  amount3: string;
  image: string;
  description: string;
  /** "install" = installation or building work in the hall; anything else = equipment item. */
  kind?: CostKind;
};

export type CostKind = "item" | "install";

export type Report = { id: string; title: string; content: string; updatedAt: number };

export type Attachment = { id: string; mediaId: string; name: string; type: string };
export type ResourceCategory = "sources" | "materials" | "media";
export type Resource = {
  id: string;
  title: string;
  note: string;
  url?: string;
  attachments: Attachment[];
  createdAt: number;
};

/** Optional first page of the Visual PDF (title slide + project card). */
export type Cover = {
  subtitle: string;
  authors: string;
  course: string; // one line per row
  goal: string;
  outcomeTitle: string;
  outcomes: string[];
  note: string;
  image: string; // data URL or a path under /public, e.g. /cover/rusko-halli.jpg
};

export type PlannerState = {
  schema: number;
  preset: PresetId;
  settings: Settings;
  tasks: Task[]; // array order is the task order
  wbs: Wbs;
  risks: Risk[];
  costItems: CostItem[];
  reports: Report[];
  activeReportId: string;
  resources: Record<ResourceCategory, Resource[]>;
  ganttZoom: number;
  cover?: Cover;
};

/** Binary media (report audio/video, resource attachments) live in IndexedDB. */
export type MediaRecord = { id: string; name: string; type: string; dataUrl: string };

export const PALETTE: { key: string; label: string; bg: string; border: string }[] = [
  { key: "default", label: "Default", bg: "#ffffff", border: "#d4d4d8" },
  { key: "lavender", label: "Lavender", bg: "#ede9fe", border: "#a78bfa" },
  { key: "sky", label: "Sky Blue", bg: "#e0f2fe", border: "#38bdf8" },
  { key: "sage", label: "Sage Green", bg: "#e3ede3", border: "#86a886" },
  { key: "peach", label: "Peach", bg: "#ffe8d6", border: "#f6a57a" },
  { key: "rose", label: "Rose", bg: "#ffe4e6", border: "#fb7185" },
  { key: "butter", label: "Butter", bg: "#fdf6d3", border: "#e5c75b" },
  { key: "mint", label: "Mint", bg: "#d9f7ec", border: "#4fd1a5" },
  { key: "periwinkle", label: "Periwinkle", bg: "#e2e6ff", border: "#8c9eff" },
  { key: "coral", label: "Coral", bg: "#ffe1d9", border: "#ff8a6b" },
  { key: "ruby", label: "Ruby", bg: "#fbd5dc", border: "#d6334f" },
  { key: "tangerine", label: "Tangerine", bg: "#ffe4c7", border: "#f98c1f" },
  { key: "lemon", label: "Lemon", bg: "#fdf9c4", border: "#e8d41c" },
  { key: "lime", label: "Lime", bg: "#ecfccb", border: "#84cc16" },
  { key: "emerald", label: "Emerald", bg: "#d1fae5", border: "#10b981" },
  { key: "turquoise", label: "Turquoise", bg: "#ccfbf1", border: "#14b8a6" },
  { key: "cobalt", label: "Cobalt", bg: "#dbe4ff", border: "#2f5bea" },
  { key: "navy", label: "Navy Mist", bg: "#dde3ee", border: "#3d5a80" },
  { key: "violet", label: "Violet", bg: "#ede0ff", border: "#8b5cf6" },
  { key: "plum", label: "Plum", bg: "#f3dff0", border: "#9d4b8f" },
  { key: "fuchsia", label: "Fuchsia", bg: "#fae0fb", border: "#d946ef" },
  { key: "cocoa", label: "Cocoa", bg: "#efe2d8", border: "#8b5e3c" },
  { key: "slate", label: "Slate", bg: "#e2e8f0", border: "#64748b" },
  { key: "charcoal", label: "Charcoal", bg: "#3f3f46", border: "#18181b" },
];

export function paletteOf(key: string) {
  return PALETTE.find((p) => p.key === key) ?? PALETTE[0];
}
