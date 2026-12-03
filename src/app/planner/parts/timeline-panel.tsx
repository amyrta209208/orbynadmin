"use client";

import * as React from "react";
import { toast } from "sonner";
import { IconArrowDown, IconArrowUp, IconFileImport, IconPlus, IconTrash } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import type { PlannerState, Task } from "@/lib/planner/types";
import { daysBetween, effectiveProgress, fmtDate, fmtH, fmtISO, isWeekend, parseDate, schedule, todayUTC } from "@/lib/planner/calc";
import { newTask } from "@/lib/planner/presets";
import { Panel, ZoomControls } from "./shared";
import { moveTask, removeTaskFromState } from "./tasks-panel";

const DAY = 86_400_000;
const ROW = 40;
const HEAD = 52;

type ImportTask = { name: string; start: string; end: string; hours: number | null; notes: string };

export function parseScheduleJson(text: string): { tasks: ImportTask[]; project?: string; deadline?: string; total?: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  const d = data as Record<string, unknown>;
  if (!d || typeof d !== "object" || !Array.isArray(d.tasks) || d.tasks.length === 0)
    throw new Error("The JSON must contain a non-empty “tasks” array.");
  const tasks = (d.tasks as Record<string, unknown>[]).map((t, i) => {
    const row = `Task ${i + 1}`;
    const name = typeof t?.name === "string" ? t.name.trim() : "";
    if (!name) throw new Error(`${row}: “name” is required.`);
    const start = String(t.start ?? "");
    const end = String(t.end ?? t.finish ?? t.due ?? "");
    const s = parseDate(start);
    if (s === null) throw new Error(`${row} (${name}): “start” must be a valid date in YYYY-MM-DD format.`);
    let e: number | null = null;
    if (end) {
      e = parseDate(end);
      if (e === null) throw new Error(`${row} (${name}): “end” must be a valid date in YYYY-MM-DD format.`);
      if (e < s) throw new Error(`${row} (${name}): the end date is before the start date.`);
    }
    const hours = t.hours === undefined || t.hours === null ? null : Number(t.hours);
    if (hours !== null && (!Number.isFinite(hours) || hours < 0)) throw new Error(`${row} (${name}): “hours” must be a positive number.`);
    return { name, start, end, hours, notes: typeof t.notes === "string" ? t.notes : "" };
  });
  if (d.deadline !== undefined && d.deadline !== "" && parseDate(String(d.deadline)) === null)
    throw new Error("“deadline” must be a valid date in YYYY-MM-DD format.");
  return {
    tasks,
    project: typeof d.project === "string" ? d.project : undefined,
    deadline: d.deadline ? String(d.deadline) : undefined,
    total: typeof d.total_hours === "number" ? d.total_hours : undefined,
  };
}

export function Gantt({ state, zoom, selected, onSelect, full }: { state: PlannerState; zoom: number; selected?: string; onSelect?: (id: string) => void; full?: boolean }) {
  const sched = React.useMemo(() => schedule(state), [state]);
  const { tasks, settings } = state;
  const today = todayUTC();
  const deadline = parseDate(settings.deadline);
  const items = tasks.map((t) => sched.get(t.id)!).filter(Boolean);
  const min = Math.min(today, ...items.map((s) => s.start), parseDate(settings.start) ?? today) - 2 * DAY;
  const max = Math.max(today, ...items.map((s) => s.finish), deadline ?? 0) + 5 * DAY;
  const days = daysBetween(min, max) + 1;
  const dw = Math.max(16, 52 * zoom); // same day width as the original planner
  const width = days * dw;
  const x = (t: number) => daysBetween(min, t) * dw;
  const rowOf = new Map(tasks.map((t, i) => [t.id, i]));
  const height = tasks.length * ROW;

  const months: { label: string; left: number; w: number }[] = [];
  for (let d = min; d <= max; d += DAY) {
    const dt = new Date(d);
    if (d === min || dt.getUTCDate() === 1) {
      const end = Math.min(max + DAY, Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1));
      months.push({ label: dt.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }), left: x(d), w: (daysBetween(d, end)) * dw });
    }
  }

  return (
    <div className={cn("overflow-auto", full ? "" : "max-h-[620px]")} data-gantt>
      <div className="grid" style={{ gridTemplateColumns: `auto ${width}px` }}>
        {/* table header */}
        <div className="sticky top-0 left-0 z-30 flex items-end border-r border-b bg-card text-[11px] font-medium text-muted-foreground md:sticky" style={{ height: HEAD }}>
          <div className="w-9 px-2 pb-2">ID</div>
          <div className="w-44 px-2 pb-2 md:w-56">Task name</div>
          <div className="w-16 px-2 pb-2 text-right">Duration</div>
          <div className="w-14 px-2 pb-2 text-right">% Done</div>
          <div className="w-16 px-2 pb-2 text-center">Pred.</div>
          <div className="w-24 px-2 pb-2">Start</div>
          <div className="w-24 px-2 pb-2">Finish</div>
        </div>
        {/* timeline header */}
        <div className="sticky top-0 z-20 border-b bg-card" style={{ height: HEAD }}>
          {months.map((m) => (
            <div key={m.left} className="absolute top-0 truncate border-l px-2 pt-1.5 text-xs font-medium" style={{ left: m.left, width: m.w }}>
              {m.label}
            </div>
          ))}
          {Array.from({ length: days }, (_, i) => {
            const d = min + i * DAY;
            const we = isWeekend(d);
            const show = dw >= 18 || new Date(d).getUTCDay() === 1;
            return (
              <div
                key={i}
                className={cn("absolute bottom-0 text-center text-[10px] text-muted-foreground tabular-nums", we && settings.excludeWeekends && "text-muted-foreground/50")}
                style={{ left: i * dw, width: dw, height: 22 }}
              >
                {show ? new Date(d).getUTCDate() : ""}
              </div>
            );
          })}
        </div>

        {/* table rows */}
        <div className="sticky left-0 z-10 border-r bg-card md:sticky">
          {tasks.map((t, i) => {
            const s = sched.get(t.id)!;
            const pred = t.dep ? rowOf.get(t.dep) : undefined;
            return (
              <div
                key={t.id}
                onClick={() => onSelect?.(t.id)}
                className={cn("flex cursor-default items-center border-b text-xs", selected === t.id && "bg-primary/5")}
                style={{ height: ROW }}
              >
                <div className="w-9 px-2 text-muted-foreground tabular-nums">{i + 1}</div>
                <div className="w-44 truncate px-2 font-medium md:w-56" title={t.title}>{t.title || "Untitled"}</div>
                <div className="w-16 px-2 text-right tabular-nums">{s.days}d</div>
                <div className="w-14 px-2 text-right tabular-nums">{effectiveProgress(t)}%</div>
                <div className="w-16 px-2 text-center tabular-nums">{pred !== undefined ? pred + 1 : "—"}</div>
                <div className={cn("w-24 px-2 tabular-nums", s.auto && !t.start && "text-muted-foreground italic")}>{fmtShort(s.start)}</div>
                <div className={cn("w-24 px-2 tabular-nums", s.auto && !t.due && "text-muted-foreground italic")}>{fmtShort(s.finish)}</div>
              </div>
            );
          })}
        </div>

        {/* chart body */}
        <div className="relative" style={{ height }}>
          {settings.excludeWeekends &&
            Array.from({ length: days }, (_, i) => (isWeekend(min + i * DAY) ? <div key={i} className="absolute inset-y-0 bg-muted/60" style={{ left: i * dw, width: dw }} /> : null))}
          {tasks.map((t, i) => (
            <div key={t.id} className={cn("absolute inset-x-0 border-b border-border/50", selected === t.id && "bg-primary/5")} style={{ top: i * ROW, height: ROW }} />
          ))}
          {/* today + deadline */}
          <div className="absolute inset-y-0 z-[6] w-px bg-rose-500" style={{ left: x(today) + dw / 2 }}>
            <span className="absolute top-1 left-1 rounded bg-rose-500 px-1 text-[10px] font-medium text-white">Today</span>
          </div>
          {deadline !== null && (
            <div className="absolute inset-y-0 z-[6] w-px border-l border-dashed border-foreground/50" style={{ left: x(deadline) + dw }}>
              <span className="absolute bottom-1 left-1 rounded bg-foreground px-1 text-[10px] font-medium text-background">Deadline</span>
            </div>
          )}
          {/* dependency arrows */}
          <svg className="pointer-events-none absolute inset-0 z-[6]" width={width} height={height}>
            <defs>
              <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0 L8 4 L0 8z" className="fill-muted-foreground" />
              </marker>
            </defs>
            {tasks.map((t, i) => {
              if (!t.dep || !sched.get(t.dep)) return null;
              const p = sched.get(t.dep)!;
              const s = sched.get(t.id)!;
              const pr = rowOf.get(t.dep)!;
              const x1 = x(p.finish) + dw;
              const y1 = pr * ROW + ROW / 2;
              const x2 = x(s.start);
              const y2 = i * ROW + ROW / 2;
              // Leave the predecessor's end, then enter the task from its start. When the task starts
              // right after (or before) the predecessor ends, detour between the rows instead of
              // doubling back through the bars.
              const out = x1 + 8;
              const d =
                x2 - 10 >= out
                  ? `M${x1} ${y1} H${out} V${y2} H${x2 - 1}`
                  : `M${x1} ${y1} H${out} V${y2 + (y2 > y1 ? -ROW / 2 : ROW / 2)} H${x2 - 10} V${y2} H${x2 - 1}`;
              return (
                <path
                  key={t.id}
                  d={d}
                  fill="none"
                  className="stroke-muted-foreground"
                  strokeWidth={1.3}
                  markerEnd="url(#arr)"
                />
              );
            })}
          </svg>
          {/* bars */}
          {tasks.map((t, i) => {
            const s = sched.get(t.id)!;
            const left = x(s.start);
            const w = Math.max(dw, x(s.finish) + dw - left);
            const prog = effectiveProgress(t);
            const tone =
              t.status === "Complete"
                ? "bg-emerald-500/25 border-emerald-500 [--fill:var(--color-emerald-500)]"
                : t.status === "Blocked" || t.priority === "Critical"
                  ? "bg-rose-500/20 border-rose-500 [--fill:var(--color-rose-500)]"
                  : "bg-primary/15 border-primary/70 [--fill:var(--primary)]";
            // Like the original planner: hours spent / estimated on every bar; outside the bar when it's too short.
            const label = `${fmtNum(t.actual)}h / ${fmtNum(t.est)}h`;
            const fits = w >= label.length * 6.2 + 14;
            return (
              <React.Fragment key={t.id}>
                <div
                  onClick={() => onSelect?.(t.id)}
                  className={cn("absolute z-[5] overflow-hidden rounded-md border", tone, s.auto && !t.start && !t.due && "border-dashed")}
                  style={{ left, width: w, top: i * ROW + 9, height: ROW - 18 }}
                  title={`${t.title || "Untitled"} · ${fmtDate(s.start)} → ${fmtDate(s.finish)} · ${fmtH(t.actual)} / ${fmtH(t.est)} · ${prog}%`}
                >
                  <div className="h-full opacity-35" style={{ width: `${prog}%`, background: "var(--fill)" }} />
                  {fits && <span className="absolute inset-y-0 left-2 flex items-center truncate text-[11px] font-medium tabular-nums" style={{ right: 4 }}>{label}</span>}
                </div>
                {!fits && (
                  <span
                    className="pointer-events-none absolute z-[5] flex items-center text-[11px] font-medium whitespace-nowrap text-muted-foreground tabular-nums"
                    style={{ left: left + w + 6, top: i * ROW, height: ROW }}
                  >
                    {label}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const fmtNum = (n: number) => String(Math.round((Number(n) || 0) * 10) / 10);
const fmtShort = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });

export function TimelinePanel() {
  const { state, update } = usePlanner();
  const confirm = useConfirm();
  const [selected, setSelected] = React.useState<string>();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const selIndex = state.tasks.findIndex((t) => t.id === selected);

  const importFile = async (file: File) => {
    let parsed;
    try {
      parsed = parseScheduleJson(await file.text());
    } catch (e) {
      toast.error(`Import failed: ${e instanceof Error ? e.message : e}`);
      return;
    }
    const total = parsed.tasks.reduce((a, t) => a + (t.hours ?? 0), 0);
    const ok = await confirm({
      title: "Replace the current task list?",
      description: `The file has ${parsed.tasks.length} tasks totalling ${fmtH(total)}${parsed.total !== undefined && parsed.total !== total ? ` (the file states ${parsed.total}h)` : ""}. Your ${state.tasks.length} current tasks will be replaced; structure boxes linked to them are kept as categories.`,
      confirmLabel: "Import schedule",
      destructive: true,
    });
    if (!ok) return;
    update((s) => {
      let next = s;
      for (const t of s.tasks) next = removeTaskFromState(next, t.id);
      const tasks: Task[] = parsed.tasks.map((t) => ({
        ...newTask(t.name, t.hours ?? 1),
        start: t.start,
        due: t.end,
        notes: t.notes,
      }));
      return {
        ...next,
        tasks,
        settings: {
          ...next.settings,
          name: parsed.project || next.settings.name,
          deadline: parsed.deadline || next.settings.deadline,
          start: tasks.map((t) => t.start).sort()[0] || next.settings.start,
        },
      };
    });
    toast.success(`Imported ${parsed.tasks.length} tasks.`);
  };

  const removeSelected = async () => {
    const t = state.tasks[selIndex];
    if (!t) return;
    const ok = await confirm({ title: `Remove task ${selIndex + 1}?`, description: `“${t.title || "Untitled"}” will be removed from Tasks and Timeline.`, confirmLabel: "Remove", destructive: true });
    if (ok) {
      update((s) => removeTaskFromState(s, t.id));
      setSelected(undefined);
    }
  };

  return (
    <Panel
      title="Timeline"
      description="Explicit dates are used as entered; dashed bars and italic dates are proposed from duration, order and dependencies."
      actions={
        <>
          <ZoomControls zoom={state.ganttZoom} min={0.3} max={3} onZoom={(z) => update((s) => ({ ...s, ganttZoom: z }))} />
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
            <IconFileImport /> Import JSON
          </Button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importFile(f); }} />
        </>
      }
    >
      {(fs) => (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 md:px-5">
            <Button size="sm" variant="outline" onClick={() => { const t = newTask(""); update((s) => ({ ...s, tasks: [...s.tasks, t] })); setSelected(t.id); }}>
              <IconPlus /> Add Task
            </Button>
            <div className="mx-1 h-5 w-px bg-border" />
            <span className="text-xs text-muted-foreground">{selIndex >= 0 ? `Selected: Task ${selIndex + 1}` : "Click a row to select it"}</span>
            <Button size="sm" variant="ghost" disabled={selIndex <= 0} onClick={() => update((s) => moveTask(s, selIndex, selIndex - 1))}>
              <IconArrowUp /> Move up
            </Button>
            <Button size="sm" variant="ghost" disabled={selIndex < 0 || selIndex >= state.tasks.length - 1} onClick={() => update((s) => moveTask(s, selIndex, selIndex + 1))}>
              <IconArrowDown /> Move down
            </Button>
            <Button size="sm" variant="destructive" disabled={selIndex < 0} onClick={removeSelected}>
              <IconTrash /> Remove
            </Button>
            <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              <Legend cls="bg-primary/15 border-primary/70" label="Planned" />
              <Legend cls="bg-rose-500/20 border-rose-500" label="Critical / blocked" />
              <Legend cls="bg-emerald-500/25 border-emerald-500" label="Complete" />
              <Legend cls="border-dashed border-muted-foreground" label="Proposed dates" />
            </div>
          </div>
          <Gantt state={state} zoom={state.ganttZoom} selected={selected} onSelect={setSelected} full={fs} />
          <p className="border-t px-5 py-2 text-[11px] text-muted-foreground">
            Import format: {"{ \"project\": \"…\", \"deadline\": \"YYYY-MM-DD\", \"tasks\": [{ \"name\": \"…\", \"start\": \"YYYY-MM-DD\", \"end\": \"YYYY-MM-DD\", \"hours\": 8, \"notes\": \"…\" }] }"}
            . Today: {fmtISO(todayUTC())}.
          </p>
        </>
      )}
    </Panel>
  );
}

const Legend = ({ cls, label }: { cls: string; label: string }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className={cn("h-2.5 w-5 rounded-sm border", cls)} />
    {label}
  </span>
);
