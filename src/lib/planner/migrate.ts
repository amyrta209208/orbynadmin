/* eslint-disable @typescript-eslint/no-explicit-any */
import type { MediaRecord, PlannerState, Resource, Shape, Task, TaskPriority, TaskStatus, WbsNode } from "./types";
import { PALETTE, PRIORITIES, SCHEMA_VERSION, SHAPES, STATUSES } from "./types";
import { makePreset, uid } from "./presets";

export const ROOT_ID = "root";

export type MigrationResult = { state: PlannerState; media: MediaRecord[]; source: string; notes: string[] };

const str = (v: any, d = "") => (typeof v === "string" ? v : v == null ? d : String(v));
const n = (v: any, d = 0) => {
  const x = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(x) ? x : d;
};
const date = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : "");
const LEGACY_COLORS: Record<string, string> = {
  orange: "tangerine", scarlet: "ruby", chocolate: "cocoa", "sky blue": "sky", skyblue: "sky",
  sage: "sage", navy: "navy", "navy mist": "navy",
};
const color = (v: any) => {
  const k = str(v).toLowerCase();
  if (!k) return "default";
  if (PALETTE.some((p) => p.key === k)) return k;
  return LEGACY_COLORS[k] ?? "default";
};
const shape = (v: any): Shape => (SHAPES.includes(v) ? v : "rounded");

/** Strips scripts, event handlers and javascript: URLs from rich text. */
export function sanitizeHtml(html: string): string {
  return str(html)
    .replace(/<\s*(script|iframe|object|embed|style|link|meta)[\s\S]*?(<\s*\/\s*\1\s*>|$)/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "$1=$2#$2")
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

function cleanTask(t: any): Task {
  const status: TaskStatus = STATUSES.includes(t?.status) ? t.status : "Not Started";
  const priority: TaskPriority = PRIORITIES.includes(t?.priority) ? t.priority : "Medium";
  let progress = Math.max(0, Math.min(100, n(t?.progress)));
  if (status === "Complete") progress = 100;
  if (status === "Not Started") progress = 0;
  return {
    id: str(t?.id) || uid("task"),
    title: str(t?.title),
    est: Math.max(0, n(t?.est, 1)),
    actual: Math.max(0, n(t?.actual)),
    progress,
    status,
    priority,
    start: date(t?.start),
    due: date(t?.due) || date(t?.finish),
    dep: str(t?.dep),
    notes: str(t?.notes),
  };
}

function cleanResources(r: any): PlannerState["resources"] {
  const list = (arr: any, withUrl: boolean): Resource[] =>
    (Array.isArray(arr) ? arr : []).map((x: any) => ({
      id: str(x?.id) || uid("res"),
      title: str(x?.title),
      note: str(x?.note ?? x?.notes),
      ...(withUrl ? { url: str(x?.url) } : {}),
      attachments: withUrl
        ? []
        : (Array.isArray(x?.attachments) ? x.attachments : []).map((a: any) => ({
            id: str(a?.id) || uid("att"),
            mediaId: str(a?.mediaId),
            name: str(a?.name, "file"),
            type: str(a?.type),
          })),
      createdAt: n(x?.createdAt, Date.now()),
    }));
  return { sources: list(r?.sources, true), materials: list(r?.materials, false), media: list(r?.media, false) };
}

/** Normalises a v2 state so imported data can never break the UI. */
export function normalize(s: any): PlannerState {
  const base = makePreset(s?.preset === "general-30" ? "general-30" : "garage-16");
  const tasks: Task[] = (Array.isArray(s?.tasks) ? s.tasks : []).map(cleanTask);
  const ids = new Set(tasks.map((t) => t.id));
  tasks.forEach((t) => {
    if (t.dep && !ids.has(t.dep)) t.dep = "";
  });
  const nodes: WbsNode[] = (Array.isArray(s?.wbs?.nodes) ? s.wbs.nodes : []).map((x: any) => ({
    id: str(x?.id) || uid("node"),
    kind: x?.kind === "task" || x?.kind === "side" ? x.kind : "category",
    taskId: x?.taskId ? str(x.taskId) : undefined,
    parentId: x?.parentId ? str(x.parentId) : undefined,
    title: str(x?.title),
    notes: str(x?.notes),
    notesOpen: !!x?.notesOpen,
    image: str(x?.image),
    shape: shape(x?.shape),
    color: color(x?.color),
    x: n(x?.x),
    y: n(x?.y),
  }));
  return {
    schema: SCHEMA_VERSION,
    preset: base.preset,
    settings: {
      name: str(s?.settings?.name, base.settings.name),
      start: date(s?.settings?.start),
      deadline: date(s?.settings?.deadline),
      rate: Math.max(0, n(s?.settings?.rate, 60)),
      budget: Math.max(0, n(s?.settings?.budget)),
      workday: Math.max(0, n(s?.settings?.workday, 8)),
      excludeWeekends: s?.settings?.excludeWeekends !== false,
    },
    tasks,
    wbs: {
      root: {
        visible: s?.wbs?.root?.visible !== false,
        title: str(s?.wbs?.root?.title, "Project"),
        x: n(s?.wbs?.root?.x, 600),
        y: n(s?.wbs?.root?.y, 40),
        shape: shape(s?.wbs?.root?.shape),
        color: color(s?.wbs?.root?.color ?? "slate"),
      },
      nodes,
      links: (Array.isArray(s?.wbs?.links) ? s.wbs.links : []).map((l: any) => ({
        id: str(l?.id) || uid("link"),
        from: str(l?.from),
        to: str(l?.to),
        label: str(l?.label),
      })),
      width: Math.max(1200, n(s?.wbs?.width, 1600)),
      height: Math.max(700, n(s?.wbs?.height, 900)),
      zoom: Math.max(0.15, Math.min(2, n(s?.wbs?.zoom, 1))),
    },
    risks: (Array.isArray(s?.risks) ? s.risks : []).map((r: any) => ({
      id: str(r?.id) || uid("risk"),
      description: str(r?.description),
      impact: Math.max(1, Math.min(5, n(r?.impact, 1))),
      probability: Math.max(1, Math.min(5, n(r?.probability, 1))),
      actionPlan: str(r?.actionPlan),
      responsible: str(r?.responsible),
    })),
    costItems: (Array.isArray(s?.costItems) ? s.costItems : []).map((c: any) => ({
      id: str(c?.id) || uid("cost"),
      title: str(c?.title),
      amount1: str(c?.amount1),
      amount2: str(c?.amount2),
      amount3: str(c?.amount3),
      image: str(c?.image),
      description: str(c?.description),
      kind: c?.kind === "install" ? "install" : "item",
    })),
    reports: (Array.isArray(s?.reports) ? s.reports : []).map((r: any) => ({
      id: str(r?.id) || uid("report"),
      title: str(r?.title, "Untitled document"),
      content: sanitizeHtml(str(r?.content)),
      updatedAt: n(r?.updatedAt, Date.now()),
    })),
    activeReportId: str(s?.activeReportId),
    resources: cleanResources(s?.resources),
    ganttZoom: Math.max(0.4, Math.min(3, n(s?.ganttZoom, 1))),
    ...(s?.cover && typeof s.cover === "object"
      ? {
          cover: {
            subtitle: str(s.cover.subtitle),
            authors: str(s.cover.authors),
            course: str(s.cover.course),
            goal: str(s.cover.goal),
            outcomeTitle: str(s.cover.outcomeTitle),
            outcomes: (Array.isArray(s.cover.outcomes) ? s.cover.outcomes : []).map((o: any) => str(o)),
            note: str(s.cover.note),
            image: str(s.cover.image),
          },
        }
      : {}),
  };
}

/** Old reports referenced images kept only in that browser's IndexedDB; mark them visibly instead of leaving empty images. */
function legacyReportMedia(html: string) {
  return html.replace(/<img(?![^>]*\ssrc=)[^>]*data-report-media-name="([^"]*)"[^>]*>/gi, (_m, name) =>
    `<p class="media-missing">[Image “${name}” was not included in the imported file. Insert it again here.]</p>`
  );
}

/** Converts a v1 ("Project Planning Dashboard Backup") data object. */
function fromLegacy(d: any): { state: PlannerState; notes: string[] } {
  const notes: string[] = ["Converted from an older planner version."];
  const rawTasks: any[] = Array.isArray(d?.tasks) ? d.tasks : [];
  const order: string[] = Array.isArray(d?.order) ? d.order : [];
  const pos = new Map(order.map((id, i) => [id, i]));
  rawTasks.sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9) || n(a.num) - n(b.num));
  // The old planner kept progress on "Not Started" tasks. Here Not Started always means 0%, so a task
  // that already has progress is imported as In Progress to keep its percentage and the overall progress.
  const restarted: string[] = [];
  rawTasks.forEach((t, i) => {
    if (t?.status === "Not Started" && n(t?.progress) > 0) {
      rawTasks[i] = { ...t, status: "In Progress" };
      restarted.push(`${str(t.title) || "Untitled"} (${Math.round(n(t.progress))}%)`);
    }
  });
  if (restarted.length)
    notes.push(`${restarted.length} task(s) were marked Not Started but had progress, so they are now In Progress to keep it: ${restarted.join(", ")}.`);
  const taskIds = new Set(rawTasks.map((t) => str(t.id)));
  const nodes: any[] = [];
  (Array.isArray(d?.structureNodes) ? d.structureNodes : []).forEach((x: any) => {
    const linked = x?.taskId && taskIds.has(x.taskId);
    nodes.push({
      id: x.id, kind: linked ? "task" : "category", taskId: linked ? x.taskId : undefined, title: x.title,
      notes: x.notes, notesOpen: x.notesOpen, image: x.image, shape: x.shape, color: x.styleColor || x.color,
      x: x?.pos?.x, y: x?.pos?.y,
    });
  });
  (Array.isArray(d?.sides) ? d.sides : []).forEach((x: any) => {
    nodes.push({
      id: x.id, kind: "side", parentId: x.parentSide || x.parentNode, title: x.title, notes: x.notes,
      notesOpen: x.notesOpen, image: x.image, shape: x.shape, color: x.styleColor || x.color,
      x: x?.pos?.x, y: x?.pos?.y,
    });
  });
  const linkEnd = (v: any) => {
    const s = str(v);
    if (s === "project" || s.startsWith("project")) return ROOT_ID;
    return s.replace(/^(side|node|main):/, "");
  };
  const workday = n(d?.settings?.workday);
  if (!workday) notes.push("Working hours per day was 0; set to 8 h so durations can be calculated.");
  const v2 = {
    preset: d?.taskPlanPreset === "general-30" ? "general-30" : "garage-16",
    settings: { ...d?.settings, workday: workday || 8 },
    tasks: rawTasks,
    wbs: {
      root: {
        visible: d?.structureProject?.visible !== false,
        title: d?.structureProject?.title || d?.settings?.name || "Project",
        x: d?.structureProject?.pos?.x,
        y: d?.structureProject?.pos?.y,
        shape: d?.structureProject?.shape,
        color: "slate",
      },
      nodes,
      links: (Array.isArray(d?.structureLinks) ? d.structureLinks : []).map((l: any) => ({
        id: l.id, from: linkEnd(l.from), to: linkEnd(l.to), label: l.title ?? l.label,
      })),
      width: d?.structureWorkspace?.width,
      height: d?.structureWorkspace?.height,
      zoom: 1,
    },
    risks: d?.risks,
    costItems: d?.costItems,
    reports: (Array.isArray(d?.reports) ? d.reports : []).map((r: any) => ({ ...r, content: legacyReportMedia(str(r?.content)) })),
    activeReportId: d?.activeReportId,
    resources: d?.resources,
    ganttZoom: Math.max(0.5, n(d?.ganttZoom, 1)),
  };
  const missing = ["sources", "materials", "media"].reduce(
    (a, k) => a + (Array.isArray(d?.resources?.[k]) ? d.resources[k].reduce((b: number, r: any) => b + (r.attachments?.length ?? 0), 0) : 0),
    0
  );
  const lostImages = (Array.isArray(d?.reports) ? d.reports : []).reduce(
    (a: number, r: any) => a + (str(r?.content).match(/<img(?![^>]*\ssrc=)[^>]*data-report-media-id=/gi)?.length ?? 0),
    0
  );
  if (lostImages) notes.push(`${lostImages} report image(s) were stored only in the old browser and are not inside this file; each is marked in its chapter so you can re-insert it.`);
  if (missing) notes.push(`${missing} resource attachment(s) were stored only in the old browser and are not inside this file; they will show as unavailable.`);
  return { state: normalize(v2), notes };
}

/** Accepts a v2 backup, a raw v2 state, a v1 backup/data object, or an exported HTML file. */
export function migrate(input: any): MigrationResult {
  if (typeof input === "string") {
    const shared = input.match(/<script id="planner-share-data" type="application\/json">([\s\S]*?)<\/script>/);
    if (shared) return migrate(JSON.parse(shared[1]));
    const legacy = input.match(/<script id="embeddedPlannerState" type="application\/json">([\s\S]*?)<\/script>/);
    if (legacy) return { ...withMedia(fromLegacy(JSON.parse(legacy[1])), []), source: "older planner HTML" };
    return migrate(JSON.parse(input));
  }
  if (!input || typeof input !== "object") throw new Error("The file does not contain planner data.");
  if (input.format === "Project Planner Backup" && input.state) {
    if (n(input.schema) > SCHEMA_VERSION) throw new Error("This backup was made by a newer planner version.");
    const media = (Array.isArray(input.media) ? input.media : []).filter((m: any) => m?.id && typeof m?.dataUrl === "string");
    return { state: normalize(input.state), media, source: "backup", notes: [] };
  }
  if (input.format === "Project Planning Dashboard Backup" && input.data) {
    return { ...withMedia(fromLegacy(input.data), []), source: "older planner backup" };
  }
  if (input.schema === SCHEMA_VERSION && Array.isArray(input.tasks)) return { state: normalize(input), media: [], source: "state", notes: [] };
  if (Array.isArray(input.tasks) && (input.structureNodes || input.sides || input.settings)) {
    return { ...withMedia(fromLegacy(input), []), source: "older planner data" };
  }
  throw new Error("Unrecognised file. Choose a Project Planner backup (.json) or a shared planner HTML file.");
}

function withMedia(r: { state: PlannerState; notes: string[] }, media: MediaRecord[]) {
  return { state: r.state, notes: r.notes, media };
}
