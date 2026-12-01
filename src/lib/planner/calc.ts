import type { PlannerState, Settings, Task } from "./types";

// ---------- dates (all date-only values are handled in UTC) ----------
const DAY = 86_400_000;

export function parseDate(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  if (back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  return t;
}
export function fmtISO(t: number) {
  return new Date(t).toISOString().slice(0, 10);
}
export function todayUTC() {
  const n = new Date();
  return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
}
export function isWeekend(t: number) {
  const d = new Date(t).getUTCDay();
  return d === 0 || d === 6;
}
export function nextWorkday(t: number, excludeWeekends: boolean) {
  let x = t;
  while (excludeWeekends && isWeekend(x)) x += DAY;
  return x;
}
/** Returns the date of the n-th working day counting `start` as day 1. */
export function addWorkingDays(start: number, n: number, excludeWeekends: boolean) {
  let x = nextWorkday(start, excludeWeekends);
  let left = Math.max(1, n) - 1;
  while (left > 0) {
    x += DAY;
    if (!excludeWeekends || !isWeekend(x)) left--;
  }
  return x;
}
export function subtractWorkingDays(end: number, n: number, excludeWeekends: boolean) {
  let x = end;
  while (excludeWeekends && isWeekend(x)) x -= DAY;
  let left = Math.max(1, n) - 1;
  while (left > 0) {
    x -= DAY;
    if (!excludeWeekends || !isWeekend(x)) left--;
  }
  return x;
}
export function daysBetween(a: number, b: number) {
  return Math.round((b - a) / DAY);
}
export function fmtDate(s: string | number | null | undefined) {
  if (s === null || s === undefined || s === "") return "—";
  const t = typeof s === "number" ? s : parseDate(s);
  if (t === null) return "—";
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

// ---------- money / numbers ----------
const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtEUR = (n: number) => eur.format(Number.isFinite(n) ? n : 0);
export const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
export const fmtH = (n: number) => `${Math.round(n * 10) / 10}h`;

// ---------- task helpers ----------
export const remaining = (t: Task) => Math.max(0, t.est - t.actual);
export const effectiveProgress = (t: Task) =>
  t.status === "Complete" ? 100 : t.status === "Not Started" ? 0 : Math.max(0, Math.min(100, t.progress));

export type DueState = "On Track" | "Due Soon" | "Overdue" | "Complete";
export const DUE_SOON_DAYS = 7;

export function dueState(t: Task, today = todayUTC()): DueState {
  if (t.status === "Complete") return "Complete";
  const d = parseDate(t.due);
  if (d === null) return "On Track";
  const diff = daysBetween(today, d);
  if (diff < 0) return "Overdue";
  if (diff <= DUE_SOON_DAYS) return "Due Soon";
  return "On Track";
}

/** Applies the status → progress rules. */
export function applyStatus(t: Task, status: Task["status"]): Task {
  if (status === "Complete") return { ...t, status, progress: 100 };
  if (status === "Not Started") return { ...t, status, progress: 0 };
  return { ...t, status };
}

export function wouldCreateCycle(tasks: Task[], taskId: string, depId: string) {
  if (!depId) return false;
  if (depId === taskId) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const seen = new Set<string>();
  let cur = byId.get(depId);
  while (cur && cur.dep && !seen.has(cur.id)) {
    if (cur.dep === taskId) return true;
    seen.add(cur.id);
    cur = byId.get(cur.dep);
  }
  return false;
}

// ---------- schedule ----------
export type Scheduled = { id: string; start: number; finish: number; days: number; auto: boolean };

export function durationDays(t: Task, s: Settings) {
  const wd = s.workday > 0 ? s.workday : 8;
  return Math.max(1, Math.ceil(t.est / wd));
}

/**
 * Explicit dates are used exactly. Missing dates are proposed from the project start,
 * task order, predecessor finish, working hours per day and the weekend setting.
 */
export function schedule(state: Pick<PlannerState, "tasks" | "settings">): Map<string, Scheduled> {
  const { tasks, settings } = state;
  const ex = settings.excludeWeekends;
  const out = new Map<string, Scheduled>();
  const projectStart = parseDate(settings.start) ?? todayUTC();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let cursor = projectStart;

  const resolve = (t: Task, stack: Set<string>): Scheduled => {
    const done = out.get(t.id);
    if (done) return done;
    const days = durationDays(t, settings);
    const s = parseDate(t.start);
    const f = parseDate(t.due);
    let res: Scheduled;
    if (s !== null && f !== null && f >= s) {
      res = { id: t.id, start: s, finish: f, days: Math.max(1, daysBetween(s, f) + 1), auto: false };
    } else if (s !== null) {
      res = { id: t.id, start: s, finish: addWorkingDays(s, days, ex), days, auto: true };
    } else if (f !== null) {
      res = { id: t.id, start: subtractWorkingDays(f, days, ex), finish: f, days, auto: true };
    } else {
      let earliest = cursor;
      const pred = t.dep ? byId.get(t.dep) : undefined;
      if (pred && !stack.has(pred.id)) {
        stack.add(t.id);
        const p = resolve(pred, stack);
        earliest = Math.max(earliest, p.finish + DAY);
      }
      const st = nextWorkday(earliest, ex);
      res = { id: t.id, start: st, finish: addWorkingDays(st, days, ex), days, auto: true };
    }
    out.set(t.id, res);
    return res;
  };

  for (const t of tasks) {
    const r = resolve(t, new Set());
    cursor = Math.max(cursor, r.finish + DAY);
  }
  return out;
}

// ---------- metrics ----------
export type Health = "Healthy" | "Needs Attention" | "At Risk";

export function computeMetrics(state: PlannerState) {
  const { tasks, settings } = state;
  const today = todayUTC();
  const count = (f: (t: Task) => boolean) => tasks.filter(f).length;
  const estHours = tasks.reduce((a, t) => a + t.est, 0);
  const actHours = tasks.reduce((a, t) => a + t.actual, 0);
  const remHours = Math.max(0, estHours - actHours);
  const progress = tasks.length ? tasks.reduce((a, t) => a + effectiveProgress(t), 0) / tasks.length : 0;
  const estCost = estHours * settings.rate;
  const actCost = actHours * settings.rate;
  const budget = settings.budget;
  const budgetRemaining = budget - actCost;
  const budgetUsage = budget > 0 ? (actCost / budget) * 100 : 0;
  const variance = actCost - estCost; // positive = over estimate
  const overdue = count((t) => dueState(t, today) === "Overdue");
  const dueSoon = count((t) => dueState(t, today) === "Due Soon");
  const blocked = count((t) => t.status === "Blocked");
  const critical = count((t) => t.priority === "Critical" && t.status !== "Complete");
  const high = count((t) => t.priority === "High" && t.status !== "Complete");
  const wd = settings.workday > 0 ? settings.workday : 8;
  const workingDays = Math.ceil(estHours / wd);
  const start = parseDate(settings.start);
  const completion = start !== null && workingDays > 0 ? addWorkingDays(start, workingDays, settings.excludeWeekends) : null;

  let health: Health = "Healthy";
  const reasons: string[] = [];
  if (critical > 0) reasons.push(`${critical} critical-priority task${critical > 1 ? "s" : ""}`);
  if (overdue > 0) reasons.push(`${overdue} overdue task${overdue > 1 ? "s" : ""}`);
  if (budget > 0 && budgetUsage >= 100) reasons.push("budget fully used");
  if (reasons.length) health = "At Risk";
  else {
    if (blocked > 0) reasons.push(`${blocked} blocked task${blocked > 1 ? "s" : ""}`);
    if (budget > 0 && budgetUsage >= 85) reasons.push(`budget ${Math.round(budgetUsage)}% used`);
    if (dueSoon > 0) reasons.push(`${dueSoon} task${dueSoon > 1 ? "s" : ""} due soon`);
    if (reasons.length) health = "Needs Attention";
  }

  return {
    total: tasks.length,
    completed: count((t) => t.status === "Complete"),
    inProgress: count((t) => t.status === "In Progress"),
    blocked,
    notStarted: count((t) => t.status === "Not Started"),
    estHours,
    actHours,
    remHours,
    progress,
    estCost,
    actCost,
    variance,
    budget,
    budgetRemaining,
    budgetUsage,
    high,
    critical,
    overdue,
    dueSoon,
    workingDays,
    completion,
    health,
    healthReasons: reasons,
  };
}
export type Metrics = ReturnType<typeof computeMetrics>;

export type Alert = { level: "critical" | "warning" | "info" | "ok"; text: string };

export function computeAlerts(state: PlannerState, m: Metrics): Alert[] {
  const a: Alert[] = [];
  const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;
  const isAre = (n: number) => (n === 1 ? "is" : "are");
  if (m.budget > 0 && m.budgetUsage > 100) a.push({ level: "critical", text: `Budget exceeded: ${Math.round(m.budgetUsage)}% used.` });
  else if (m.budget > 0 && m.budgetUsage >= 100) a.push({ level: "critical", text: "Budget has reached its limit (100% used)." });
  if (m.overdue) a.push({ level: "critical", text: `${plural(m.overdue, "task")} ${isAre(m.overdue)} overdue.` });
  if (m.critical) a.push({ level: "critical", text: `${plural(m.critical, "critical-priority task")} still open.` });
  if (m.budget > 0 && m.budgetUsage >= 85 && m.budgetUsage < 100)
    a.push({ level: "warning", text: `Budget is ${Math.round(m.budgetUsage)}% used.` });
  if (m.blocked) a.push({ level: "warning", text: `${plural(m.blocked, "task")} ${isAre(m.blocked)} blocked.` });
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  const waiting = state.tasks.filter((t) => t.status !== "Complete" && t.dep && byId.get(t.dep)?.status !== "Complete").length;
  if (waiting) a.push({ level: "warning", text: `${plural(waiting, "task")} ${isAre(waiting)} waiting for dependencies.` });
  if (m.dueSoon) a.push({ level: "warning", text: `${plural(m.dueSoon, "task")} ${isAre(m.dueSoon)} due within ${DUE_SOON_DAYS} days.` });
  const highNotStarted = state.tasks.filter((t) => (t.priority === "High" || t.priority === "Critical") && t.status === "Not Started").length;
  if (highNotStarted) a.push({ level: "info", text: `${plural(highNotStarted, "high-priority task")} ${highNotStarted === 1 ? "has" : "have"} not started.` });
  const over = state.tasks.filter((t) => t.actual > t.est).length;
  if (over) a.push({ level: "info", text: `Actual hours are above estimate on ${plural(over, "task")}.` });
  if (!a.some((x) => x.level === "critical")) a.push({ level: "ok", text: "No critical issues." });
  return a;
}

export function riskLevel(score: number): "Low" | "Moderate" | "High" | "Critical" {
  if (score >= 17) return "Critical";
  if (score >= 10) return "High";
  if (score >= 5) return "Moderate";
  return "Low";
}
