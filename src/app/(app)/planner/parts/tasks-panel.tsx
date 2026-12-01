"use client";

import * as React from "react";
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronDown,
  IconGripVertical,
  IconLink,
  IconPlus,
  IconSearch,
  IconTrash,
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import type { PlannerState, Task, TaskPriority, TaskStatus } from "@/lib/planner/types";
import { PRIORITIES, STATUSES } from "@/lib/planner/types";
import { applyStatus, dueState, effectiveProgress, fmtH, remaining, wouldCreateCycle } from "@/lib/planner/calc";
import { newTask } from "@/lib/planner/presets";
import { DuePill, Empty, Field, NumInput, Panel, inputCls, rangeCls, selectCls, statusColor, priorityText } from "./shared";

type Filter = "all" | TaskStatus | "high" | "critical" | "overdue";
type Sort = "number" | "priority" | "due" | "est" | "actual" | "status";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All tasks" },
  { value: "Not Started", label: "Not started" },
  { value: "In Progress", label: "In progress" },
  { value: "Blocked", label: "Blocked" },
  { value: "Complete", label: "Complete" },
  { value: "high", label: "High priority" },
  { value: "critical", label: "Critical priority" },
  { value: "overdue", label: "Overdue" },
];
const SORTS: { value: Sort; label: string }[] = [
  { value: "number", label: "Task number" },
  { value: "priority", label: "Priority" },
  { value: "due", label: "Due date" },
  { value: "est", label: "Estimated hours" },
  { value: "actual", label: "Actual hours" },
  { value: "status", label: "Status" },
];

/** Side-job titles under each task-linked structure box, for search. */
function sideTitlesByTask(state: PlannerState) {
  const kids = new Map<string, string[]>();
  state.wbs.nodes.forEach((n) => {
    if (n.kind === "side" && n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n.id]);
  });
  const byId = new Map(state.wbs.nodes.map((n) => [n.id, n]));
  const out = new Map<string, string>();
  state.wbs.nodes.forEach((n) => {
    if (n.kind !== "task" || !n.taskId) return;
    const titles: string[] = [];
    const stack = [...(kids.get(n.id) ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      titles.push(byId.get(id)?.title ?? "");
      stack.push(...(kids.get(id) ?? []));
    }
    out.set(n.taskId, (out.get(n.taskId) ?? "") + " " + titles.join(" "));
  });
  return out;
}

export function removeTaskFromState(s: PlannerState, id: string): PlannerState {
  const t = s.tasks.find((x) => x.id === id);
  return {
    ...s,
    tasks: s.tasks.filter((x) => x.id !== id).map((x) => (x.dep === id ? { ...x, dep: "" } : x)),
    // Keep the box and its side jobs, but turn it into a plain category so nothing is orphaned.
    wbs: {
      ...s.wbs,
      nodes: s.wbs.nodes.map((n) =>
        n.kind === "task" && n.taskId === id ? { ...n, kind: "category", taskId: undefined, title: t?.title || "Removed task" } : n
      ),
    },
  };
}

export function moveTask(s: PlannerState, from: number, to: number): PlannerState {
  if (from === to || to < 0 || to >= s.tasks.length) return s;
  const tasks = [...s.tasks];
  const [t] = tasks.splice(from, 1);
  tasks.splice(to, 0, t);
  return { ...s, tasks };
}

export function TasksPanel() {
  const { state, update } = usePlanner();
  const confirm = useConfirm();
  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>("all");
  const [sort, setSort] = React.useState<Sort>("number");
  const [openIds, setOpenIds] = React.useState<Set<string>>(new Set());
  const [drag, setDrag] = React.useState<{ id: string; over: number } | null>(null);
  const cardRefs = React.useRef(new Map<string, HTMLElement>());

  const index = React.useMemo(() => new Map(state.tasks.map((t, i) => [t.id, i])), [state.tasks]);
  const sides = React.useMemo(() => sideTitlesByTask(state), [state]);

  const visible = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = state.tasks.filter((t) => {
      if (needle && !`${t.title} ${t.notes} ${sides.get(t.id) ?? ""}`.toLowerCase().includes(needle)) return false;
      if (filter === "all") return true;
      if (filter === "high") return t.priority === "High";
      if (filter === "critical") return t.priority === "Critical";
      if (filter === "overdue") return dueState(t) === "Overdue";
      return t.status === filter;
    });
    const pr = (p: TaskPriority) => PRIORITIES.indexOf(p);
    const cmp: Record<Sort, (a: Task, b: Task) => number> = {
      number: (a, b) => index.get(a.id)! - index.get(b.id)!,
      priority: (a, b) => pr(b.priority) - pr(a.priority),
      due: (a, b) => (a.due || "9999").localeCompare(b.due || "9999"),
      est: (a, b) => b.est - a.est,
      actual: (a, b) => b.actual - a.actual,
      status: (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status),
    };
    list = [...list].sort((a, b) => cmp[sort](a, b) || index.get(a.id)! - index.get(b.id)!);
    return list;
  }, [state.tasks, q, filter, sort, index, sides]);

  const canReorder = sort === "number" && filter === "all" && !q.trim();

  const patch = (id: string, fn: (t: Task) => Task) =>
    update((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? fn(t) : t)) }));

  const addTask = () => {
    const t = newTask("");
    update((s) => ({ ...s, tasks: [...s.tasks, t] }));
    setOpenIds((o) => new Set(o).add(t.id));
    requestAnimationFrame(() => {
      const el = cardRefs.current.get(t.id);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.querySelector<HTMLInputElement>("input[data-title]")?.focus();
    });
  };

  const remove = async (t: Task) => {
    const n = index.get(t.id)! + 1;
    const ok = await confirm({
      title: `Remove task ${n}?`,
      description: `“${t.title || "Untitled task"}” will be removed. Tasks that depend on it lose that dependency. Its structure box and side jobs are kept as a category.`,
      confirmLabel: "Remove task",
      destructive: true,
    });
    if (ok) update((s) => removeTaskFromState(s, t.id));
  };

  // ----- pointer drag (mouse + touch) on the dedicated handle -----
  const onHandleDown = (e: React.PointerEvent, id: string) => {
    if (!canReorder) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id, over: index.get(id)! });
  };
  const onHandleMove = (e: React.PointerEvent) => {
    if (!drag) return;
    let over = state.tasks.length;
    for (let i = 0; i < state.tasks.length; i++) {
      const el = cardRefs.current.get(state.tasks[i].id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        over = i;
        break;
      }
    }
    if (over !== drag.over) setDrag({ ...drag, over });
    if (e.clientY < 80) window.scrollBy(0, -12);
    if (e.clientY > window.innerHeight - 80) window.scrollBy(0, 12);
  };
  const onHandleUp = () => {
    if (!drag) return;
    const from = index.get(drag.id)!;
    const to = drag.over > from ? drag.over - 1 : drag.over;
    update((s) => moveTask(s, from, to));
    setDrag(null);
  };

  return (
    <Panel
      title="Tasks"
      description={`${state.tasks.length} main tasks · drag the handle or use Move up/down to reorder`}
      actions={
        <Button size="sm" onClick={addTask}>
          <IconPlus /> Add Task
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 md:px-5">
        <div className="relative min-w-48 flex-1">
          <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className={cn(inputCls, "pl-9")}
            placeholder="Search tasks, side jobs and notes"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search tasks"
          />
        </div>
        <select className={cn(selectCls, "w-auto")} value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Filter">
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
        <select className={cn(selectCls, "w-auto")} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by">
          {SORTS.map((f) => (
            <option key={f.value} value={f.value}>Sort: {f.label}</option>
          ))}
        </select>
      </div>
      {!canReorder && (
        <p className="border-b bg-muted/40 px-5 py-2 text-xs text-muted-foreground">
          Showing {visible.length} of {state.tasks.length} tasks. Reordering is available when sorted by task number with no search or filter.{" "}
          <button className="underline" onClick={() => (setQ(""), setFilter("all"), setSort("number"))}>Reset view</button>
        </p>
      )}

      <div className="space-y-2.5 p-3 md:p-4" onPointerMove={onHandleMove} onPointerUp={onHandleUp} onPointerCancel={() => setDrag(null)}>
        {visible.length === 0 && <Empty title="No tasks match">Try another search or filter.</Empty>}
        {visible.map((t) => {
          const i = index.get(t.id)!;
          return (
            <React.Fragment key={t.id}>
              {drag && drag.over === i && drag.id !== t.id && <DropLine />}
              <TaskCard
                ref={(el) => {
                  if (el) cardRefs.current.set(t.id, el);
                  else cardRefs.current.delete(t.id);
                }}
                task={t}
                number={i + 1}
                tasks={state.tasks}
                open={openIds.has(t.id)}
                dragging={drag?.id === t.id}
                canReorder={canReorder}
                onToggle={() =>
                  setOpenIds((o) => {
                    const n = new Set(o);
                    if (n.has(t.id)) n.delete(t.id);
                    else n.add(t.id);
                    return n;
                  })
                }
                onPatch={(fn) => patch(t.id, fn)}
                onRemove={() => remove(t)}
                onMove={(d) => update((s) => moveTask(s, i, i + d))}
                onHandleDown={(e) => onHandleDown(e, t.id)}
              />
            </React.Fragment>
          );
        })}
        {drag && drag.over === state.tasks.length && <DropLine />}
      </div>
    </Panel>
  );
}

const DropLine = () => <div className="h-0.5 rounded-full bg-primary" aria-hidden />;

type CardProps = {
  task: Task;
  number: number;
  tasks: Task[];
  open: boolean;
  dragging: boolean;
  canReorder: boolean;
  onToggle: () => void;
  onPatch: (fn: (t: Task) => Task) => void;
  onRemove: () => void;
  onMove: (d: -1 | 1) => void;
  onHandleDown: (e: React.PointerEvent) => void;
};

const TaskCard = React.forwardRef<HTMLElement, CardProps>(function TaskCard(
  { task: t, number, tasks, open, dragging, canReorder, onToggle, onPatch, onRemove, onMove, onHandleDown },
  ref
) {
  const due = dueState(t);
  const prog = effectiveProgress(t);
  const byId = new Map(tasks.map((x, i) => [x.id, { t: x, n: i + 1 }]));
  const pred = t.dep ? byId.get(t.dep) : undefined;
  const dependents = tasks.map((x, i) => ({ x, n: i + 1 })).filter(({ x }) => x.dep === t.id);
  const strong = t.priority === "High" || t.priority === "Critical";

  return (
    <article
      ref={ref}
      className={cn(
        "rounded-xl border bg-background transition-shadow",
        dragging && "opacity-60 shadow-lg ring-2 ring-primary/40",
        t.priority === "Critical" && "border-l-4 border-l-rose-500",
        t.priority === "High" && "border-l-4 border-l-orange-400"
      )}
      aria-label={`Task ${number}`}
    >
      {/* At-a-glance row */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pt-3 pb-2 md:flex-nowrap">
        <button
          className={cn(
            "flex size-7 shrink-0 touch-none items-center justify-center rounded-md text-muted-foreground",
            canReorder ? "cursor-grab hover:bg-muted active:cursor-grabbing" : "cursor-not-allowed opacity-30"
          )}
          onPointerDown={onHandleDown}
          aria-label={`Drag to reorder task ${number}`}
          title={canReorder ? "Hold and drag to reorder" : "Clear search, filter and sort to reorder"}
        >
          <IconGripVertical className="size-4" />
        </button>
        <span className="w-6 shrink-0 text-center text-sm font-semibold text-muted-foreground tabular-nums">{number}</span>
        <input
          data-title
          className="h-9 min-w-0 flex-1 basis-52 rounded-md border border-transparent bg-transparent px-2 text-[15px] font-medium outline-none hover:border-input focus:border-ring focus:bg-background"
          value={t.title}
          placeholder="Untitled task"
          onChange={(e) => onPatch((x) => ({ ...x, title: e.target.value }))}
          aria-label="Task title"
        />
        <div className="flex w-full flex-wrap items-center gap-2 pl-10 md:w-auto md:flex-nowrap md:pl-0">
          <span className="w-24 text-xs text-muted-foreground tabular-nums" title="Actual / estimated hours">
            <b className="font-medium text-foreground">{fmtH(t.actual)}</b> / {fmtH(t.est)}
          </span>
          <select
            className={cn("h-7 rounded-full border-0 px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", statusColor(t.status))}
            value={t.status}
            onChange={(e) => onPatch((x) => applyStatus(x, e.target.value as TaskStatus))}
            aria-label="Status"
          >
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            className={cn(
              "h-7 rounded-full border bg-transparent px-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
              priorityText(t.priority),
              strong ? "border-current/40" : "border-transparent"
            )}
            value={t.priority}
            onChange={(e) => onPatch((x) => ({ ...x, priority: e.target.value as TaskPriority }))}
            aria-label="Priority"
          >
            {PRIORITIES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <DuePill s={due} />
          <div className="flex w-24 items-center gap-2" title={`${prog}% complete`}>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", t.status === "Complete" ? "bg-emerald-500" : "bg-primary")} style={{ width: `${prog}%` }} />
            </div>
            <span className="w-8 text-right text-xs tabular-nums">{prog}%</span>
          </div>
        </div>
      </div>

      {open && (
        <div className="grid gap-4 border-t px-4 py-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={`Estimated: ${fmtH(t.est)}`}>
            <input type="range" min={1} max={30} step={1} className={cn(rangeCls, "mt-3")} value={Math.min(30, Math.max(1, t.est))} onChange={(e) => onPatch((x) => ({ ...x, est: Number(e.target.value) }))} />
          </Field>
          <Field label="Actual hours" hint={`Remaining: ${fmtH(remaining(t))}`}>
            <NumInput value={t.actual} step={0.5} onChange={(n) => onPatch((x) => ({ ...x, actual: n }))} />
          </Field>
          <Field label={`Progress: ${prog}%`} hint={t.status === "In Progress" ? undefined : t.status === "Blocked" ? "Kept while blocked" : `Set by status (${t.status})`}>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              className={cn(rangeCls, "mt-3")}
              disabled={t.status !== "In Progress"}
              value={prog}
              onChange={(e) => onPatch((x) => ({ ...x, progress: Number(e.target.value) }))}
            />
          </Field>
          <Field label="Depends on">
            <select className={selectCls} value={t.dep} onChange={(e) => onPatch((x) => ({ ...x, dep: e.target.value }))}>
              <option value="">No dependency</option>
              {tasks.map((x, i) =>
                x.id === t.id ? null : (
                  <option key={x.id} value={x.id} disabled={wouldCreateCycle(tasks, t.id, x.id)}>
                    Task {i + 1} — {x.title || "Untitled"}
                    {wouldCreateCycle(tasks, t.id, x.id) ? " (circular)" : ""}
                  </option>
                )
              )}
            </select>
          </Field>
          <Field label="Start date">
            <input type="date" className={inputCls} value={t.start} onChange={(e) => onPatch((x) => ({ ...x, start: e.target.value }))} />
          </Field>
          <Field label="Due / finish date">
            <input type="date" className={inputCls} value={t.due} min={t.start || undefined} onChange={(e) => onPatch((x) => ({ ...x, due: e.target.value }))} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea
              className={cn(inputCls, "h-auto min-h-9 py-2")}
              rows={2}
              value={t.notes}
              placeholder="e.g. waiting for client approval"
              onChange={(e) => onPatch((x) => ({ ...x, notes: e.target.value }))}
            />
          </Field>
          {dependents.length > 0 && (
            <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
              Tasks that depend on this one: {dependents.map(({ x, n }) => `Task ${n} — ${x.title || "Untitled"}`).join(", ")}
            </p>
          )}
        </div>
      )}

      {/* Footer: details toggle + dependency state on the left, Remove always bottom-right */}
      <footer className="flex items-center gap-2 border-t border-dashed px-3 py-1.5">
        <Button variant="ghost" size="xs" onClick={onToggle} aria-expanded={open}>
          <IconChevronDown className={cn("transition-transform", open && "rotate-180")} />
          {open ? "Hide details" : "Details"}
        </Button>
        {pred && (
          <span
            className={cn(
              "inline-flex min-w-0 items-center gap-1 truncate text-xs",
              pred.t.status === "Complete" ? "text-emerald-600 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"
            )}
          >
            <IconLink className="size-3.5 shrink-0" />
            <span className="truncate">
              {pred.t.status === "Complete"
                ? `Task ${pred.n} complete — ready to proceed`
                : `Waiting for Task ${pred.n} — ${pred.t.title || "Untitled"}`}
            </span>
          </span>
        )}
        {!open && t.notes && <span className="hidden truncate text-xs text-muted-foreground md:inline">· {t.notes}</span>}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="icon-xs" onClick={() => onMove(-1)} disabled={!canReorder || number === 1} aria-label="Move up" title="Move up">
            <IconArrowUp />
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={() => onMove(1)} disabled={!canReorder || number === tasks.length} aria-label="Move down" title="Move down">
            <IconArrowDown />
          </Button>
          <Button variant="destructive" size="xs" onClick={onRemove} className="ml-2">
            <IconTrash /> Remove
          </Button>
        </div>
      </footer>
    </article>
  );
});
