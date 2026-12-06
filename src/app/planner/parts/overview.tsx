"use client";

import * as React from "react";
import { IconAlertTriangle, IconChevronDown, IconCircleCheck, IconInfoCircle, IconAlertOctagon } from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { fmtDate, fmtEUR, fmtH, type Alert, type Metrics } from "@/lib/planner/calc";
import { usePlanner } from "@/lib/planner/store";
import { GARAGE_REFERENCE_HOURS, GARAGE_STARTER_HOURS } from "@/lib/planner/presets";

const HEALTH = {
  Healthy: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-300",
  "Needs Attention": "bg-amber-500/15 text-amber-800 ring-amber-500/25 dark:text-amber-300",
  "At Risk": "bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-300",
} as const;

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "bad" | "warn" | "good" }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="min-w-0 text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "font-medium whitespace-nowrap tabular-nums",
          tone === "bad" && "text-rose-600 dark:text-rose-400",
          tone === "warn" && "text-amber-600 dark:text-amber-400",
          tone === "good" && "text-emerald-600 dark:text-emerald-400"
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      <dl className="divide-y divide-border/60">{children}</dl>
    </div>
  );
}

// Collapsed by default; the open/closed choice is remembered in this browser.
function useRememberedOpen(key: string): [boolean, () => void] {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage once on mount
      if (localStorage.getItem(key) === "1") setOpen(true);
    } catch {}
  }, [key]);
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(key, o ? "0" : "1");
      } catch {}
      return !o;
    });
  return [open, toggle];
}

export function Overview({ m, alerts }: { m: Metrics; alerts: Alert[] }) {
  const { state } = usePlanner();
  const [open, setOpen] = React.useState(false);
  const [progressOpen, toggleProgress] = useRememberedOpen("planner.overview.progressOpen");
  const [alertsOpen, toggleAlerts] = useRememberedOpen("planner.overview.alertsOpen");
  const usageTone = m.budget > 0 ? (m.budgetUsage >= 100 ? "bad" : m.budgetUsage >= 85 ? "warn" : undefined) : undefined;
  // Only for the untouched 16-part starter, whose estimates sum to 125 h instead of the 135 h quoted earlier.
  const garageMismatch = state.preset === "garage-16" && state.tasks.length === 16 && m.estHours === GARAGE_STARTER_HOURS;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-3">
      <section className="planner-card p-5 xl:col-span-2" aria-label="Project dashboard">
        <button onClick={toggleProgress} aria-expanded={progressOpen} className="flex w-full items-center justify-between gap-3 text-left">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            Overall progress
            <span className="tabular-nums">{Math.round(m.progress)}%</span>
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1", HEALTH[m.health])}>
              <span className="size-1.5 rounded-full bg-current" /> {m.health}
            </span>
          </span>
          <IconChevronDown className={cn("size-4 shrink-0 transition-transform", progressOpen && "rotate-180")} />
        </button>
        {progressOpen && (
        <>
        <p className="mt-2 text-xs text-muted-foreground">
          {m.healthReasons.length ? `${m.health} because of ${m.healthReasons.join(", ")}.` : "No blockers, overdue work or budget pressure."}
        </p>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(m.progress)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${m.progress}%` }} />
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">Simple average of every task’s progress. Completed tasks count as 100%.</p>

        <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 2xl:grid-cols-4">
          <Group title="Tasks">
            <Stat label="Total" value={m.total} />
            <Stat label="Completed" value={m.completed} tone={m.completed ? "good" : undefined} />
            <Stat label="In progress" value={m.inProgress} />
            <Stat label="Blocked" value={m.blocked} tone={m.blocked ? "warn" : undefined} />
            <Stat label="Not started" value={m.notStarted} />
          </Group>
          <Group title="Hours">
            <Stat label="Estimated" value={fmtH(m.estHours)} />
            <Stat label="Actual" value={fmtH(m.actHours)} tone={m.actHours > m.estHours ? "bad" : undefined} />
            <Stat label="Remaining" value={fmtH(m.remHours)} />
            <Stat label="Working days" value={m.workingDays} />
          </Group>
          <Group title="Cost & budget">
            <Stat label="Est. labour cost" value={fmtEUR(m.estCost)} />
            <Stat label="Actual labour cost" value={fmtEUR(m.actCost)} />
            <Stat label="Variance (actual − est.)" value={(m.variance > 0 ? "+" : "") + fmtEUR(m.variance)} tone={m.variance > 0 ? "bad" : undefined} />
            <Stat label="Budget remaining" value={m.budget > 0 ? fmtEUR(m.budgetRemaining) : "No budget"} tone={m.budget > 0 && m.budgetRemaining < 0 ? "bad" : undefined} />
            <Stat label="Budget used" value={m.budget > 0 ? `${m.budgetUsage.toFixed(1)}%` : "—"} tone={usageTone} />
          </Group>
          <Group title="Attention">
            <Stat label="High priority" value={m.high} tone={m.high ? "warn" : undefined} />
            <Stat label="Critical priority" value={m.critical} tone={m.critical ? "bad" : undefined} />
            <Stat label="Overdue" value={m.overdue} tone={m.overdue ? "bad" : undefined} />
            <Stat label="Due soon (7 days)" value={m.dueSoon} tone={m.dueSoon ? "warn" : undefined} />
          </Group>
        </div>

        {garageMismatch && (
          <p className="mt-4 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            <b className="text-foreground">Hours check:</b> the 16 estimates add up to <b className="text-foreground">{fmtH(m.estHours)}</b>, while the earlier plan referred to {GARAGE_REFERENCE_HOURS}h
            (difference {fmtH(GARAGE_REFERENCE_HOURS - m.estHours)}). The real sum is used everywhere. Add the missing hours to a task only once you know what they cover.
          </p>
        )}

        <button
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="mt-5 flex w-full items-center justify-between border-t pt-4 text-sm font-medium"
        >
          Project Analysis
          <IconChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </button>
        {open && (
          <div className="mt-3 grid gap-6 sm:grid-cols-3">
            <Group title="Budget">
              <Stat label="Estimated cost" value={fmtEUR(m.estCost)} />
              <Stat label="Actual cost" value={fmtEUR(m.actCost)} />
              <Stat label="Budget remaining" value={m.budget > 0 ? fmtEUR(m.budgetRemaining) : "—"} />
              <Stat label="Budget used" value={m.budget > 0 ? `${m.budgetUsage.toFixed(1)}%` : "—"} tone={usageTone} />
            </Group>
            <Group title="Workload">
              <Stat label="Estimated hours" value={fmtH(m.estHours)} />
              <Stat label="Actual hours" value={fmtH(m.actHours)} />
              <Stat label="Remaining hours" value={fmtH(m.remHours)} />
              <Stat label="Health" value={m.health} />
            </Group>
            <Group title="Schedule & alerts">
              <Stat label="Deadline" value={fmtDate(state.settings.deadline)} />
              <Stat label="Est. completion" value={fmtDate(m.completion)} tone={m.completion && state.settings.deadline && fmtDateCmp(m.completion, state.settings.deadline) ? "bad" : undefined} />
              <Stat label="Overdue" value={m.overdue} />
              <Stat label="Due soon" value={m.dueSoon} />
              <Stat label="Blocked" value={m.blocked} />
            </Group>
            <p className="text-[11px] text-muted-foreground sm:col-span-3">
              Health: <b>At Risk</b> with any critical-priority or overdue task, or budget ≥ 100% used. <b>Needs Attention</b> with any blocked or due-soon task, or budget ≥ 85% used. Otherwise <b>Healthy</b>.
              Completion = start date + ⌈estimated hours ÷ hours per day⌉ working days{state.settings.excludeWeekends ? ", weekends excluded" : ""}.
            </p>
          </div>
        )}
        </>
        )}
      </section>

      <section className="planner-card p-5" aria-label="Project alerts">
        <button onClick={toggleAlerts} aria-expanded={alertsOpen} className="flex w-full items-center justify-between gap-3 text-left">
          <h2 className="text-sm font-semibold">
            Project Alerts <span className="font-normal text-muted-foreground">({alerts.length})</span>
          </h2>
          <IconChevronDown className={cn("size-4 shrink-0 transition-transform", alertsOpen && "rotate-180")} />
        </button>
        {alertsOpen && (
          <ul className="mt-3 space-y-2">
            {alerts.map((a) => (
              <AlertRow key={a.text} a={a} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function fmtDateCmp(completion: number, deadline: string) {
  const d = Date.parse(deadline + "T00:00:00Z");
  return Number.isFinite(d) && completion > d;
}

function AlertRow({ a }: { a: Alert }) {
  const cfg = {
    critical: { I: IconAlertOctagon, cls: "text-rose-600 dark:text-rose-400" },
    warning: { I: IconAlertTriangle, cls: "text-amber-600 dark:text-amber-400" },
    info: { I: IconInfoCircle, cls: "text-sky-600 dark:text-sky-400" },
    ok: { I: IconCircleCheck, cls: "text-emerald-600 dark:text-emerald-400" },
  }[a.level];
  return (
    <li className="flex items-start gap-2.5 rounded-lg bg-muted/50 px-3 py-2 text-sm">
      <cfg.I className={cn("mt-0.5 size-4 shrink-0", cfg.cls)} />
      <span>{a.text}</span>
    </li>
  );
}
