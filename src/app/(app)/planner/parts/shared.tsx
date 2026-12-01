"use client";

import * as React from "react";
import { IconArrowsMaximize, IconArrowsMinimize } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TaskPriority, TaskStatus } from "@/lib/planner/types";
import type { DueState } from "@/lib/planner/calc";

export const inputCls =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm shadow-xs outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50 dark:bg-input/30";
export const selectCls = cn(inputCls, "pr-8 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23888%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:12px] bg-[right_0.65rem_center] bg-no-repeat");
export const rangeCls = "h-1.5 w-full cursor-pointer accent-primary";

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  const id = React.useId();
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {React.isValidElement(children) ? React.cloneElement(children as React.ReactElement<{ id?: string }>, { id }) : children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Text input that only commits on blur/Enter-free typing without losing the caret. */
export function NumInput({ value, onChange, min = 0, step = 1, className, ...rest }: { value: number; onChange: (n: number) => void; min?: number; step?: number; className?: string } & Omit<React.ComponentProps<"input">, "value" | "onChange">) {
  const [text, setText] = React.useState(String(value));
  const [prev, setPrev] = React.useState(value);
  if (prev !== value) {
    setPrev(value);
    if (parseFloat(text) !== value) setText(String(value));
  }
  return (
    <input
      {...rest}
      type="number"
      inputMode="decimal"
      min={min}
      step={step}
      className={cn(inputCls, "tabular-nums", className)}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseFloat(e.target.value);
        if (Number.isFinite(n)) onChange(Math.max(min, n));
        else if (e.target.value === "") onChange(min);
      }}
    />
  );
}

const STATUS_STYLE: Record<TaskStatus, string> = {
  "Not Started": "bg-muted text-muted-foreground",
  "In Progress": "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  Blocked: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  Complete: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};
const PRIORITY_STYLE: Record<TaskPriority, string> = {
  Low: "text-muted-foreground",
  Medium: "text-foreground/70",
  High: "text-orange-600 dark:text-orange-400",
  Critical: "text-rose-600 dark:text-rose-400",
};
const DUE_STYLE: Record<DueState, string> = {
  "On Track": "text-muted-foreground",
  "Due Soon": "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  Overdue: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  Complete: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};

export function Pill({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap", className)}>{children}</span>;
}
export const StatusPill = ({ s }: { s: TaskStatus }) => <Pill className={STATUS_STYLE[s]}>{s}</Pill>;
export const DuePill = ({ s }: { s: DueState }) => <Pill className={DUE_STYLE[s]}>{s}</Pill>;
export function PriorityPill({ p }: { p: TaskPriority }) {
  const strong = p === "High" || p === "Critical";
  return (
    <Pill className={cn(PRIORITY_STYLE[p], strong ? "border border-current/30" : "px-1")}>
      <span className={cn("size-1.5 rounded-full bg-current", !strong && "opacity-60")} />
      {p}
    </Pill>
  );
}
export const statusColor = (s: TaskStatus) => STATUS_STYLE[s];
export const priorityText = (p: TaskPriority) => PRIORITY_STYLE[p];

/** Panel wrapper with a header row and a Full screen toggle (Escape exits). */
export function Panel({
  title,
  description,
  actions,
  children,
  onFullscreenChange,
  bodyClassName,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode | ((fullscreen: boolean) => React.ReactNode);
  onFullscreenChange?: (fs: boolean) => void;
  bodyClassName?: string;
}) {
  const [fs, setFs] = React.useState(false);
  const scrollY = React.useRef(0);
  const toggle = React.useCallback(
    (v: boolean) => {
      if (v) scrollY.current = window.scrollY;
      setFs(v);
      onFullscreenChange?.(v);
      if (!v) requestAnimationFrame(() => window.scrollTo({ top: scrollY.current }));
    },
    [onFullscreenChange]
  );
  React.useEffect(() => {
    if (!fs) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[role=dialog],[role=alertdialog]")) toggle(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [fs, toggle]);

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground shadow-xs",
        fs && "fixed inset-0 z-40 rounded-none border-0"
      )}
      aria-label={title}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 md:px-5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <Button variant="ghost" size="sm" onClick={() => toggle(!fs)} aria-pressed={fs}>
            {fs ? <IconArrowsMinimize /> : <IconArrowsMaximize />}
            {fs ? "Exit full screen" : "Full screen"}
          </Button>
        </div>
      </header>
      <div className={cn("min-h-0 min-w-0 flex-1", fs && "overflow-auto", bodyClassName)}>
        {typeof children === "function" ? children(fs) : children}
      </div>
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="text-xs text-muted-foreground">{children}</div>}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-muted p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-7 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors",
            value === o.value && "bg-background text-foreground shadow-xs"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ZoomControls({ zoom, onZoom, min = 0.4, max = 2, step = 0.1 }: { zoom: number; onZoom: (z: number) => void; min?: number; max?: number; step?: number }) {
  const clamp = (z: number) => Math.round(Math.max(min, Math.min(max, z)) * 100) / 100;
  return (
    <div className="inline-flex items-center rounded-lg border" role="group" aria-label="Zoom">
      <Button variant="ghost" size="sm" className="rounded-r-none" onClick={() => onZoom(clamp(zoom - step))} aria-label="Zoom out">
        −
      </Button>
      <button className="h-7 min-w-14 border-x px-2 text-xs tabular-nums hover:bg-muted" onClick={() => onZoom(1)} title="Reset zoom to 100%">
        {Math.round(zoom * 100)}%
      </button>
      <Button variant="ghost" size="sm" className="rounded-l-none" onClick={() => onZoom(clamp(zoom + step))} aria-label="Zoom in">
        +
      </Button>
    </div>
  );
}
