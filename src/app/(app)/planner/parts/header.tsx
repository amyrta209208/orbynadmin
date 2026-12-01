"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  IconBooks,
  IconChevronDown,
  IconCloudCheck,
  IconCloudUpload,
  IconCloudX,
  IconDownload,
  IconFileTypePdf,
  IconSettings,
  IconShare,
  IconUpload,
  IconDots,
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import { daysBetween, fmtDate, parseDate, todayUTC, type Metrics } from "@/lib/planner/calc";
import { buildBackup, download, putMedia, safeFileName } from "@/lib/planner/storage";
import { migrate } from "@/lib/planner/migrate";
import { printHtml, reportingPrintHtml, shareHtml } from "@/lib/planner/exports";
import { PRESETS, makePreset } from "@/lib/planner/presets";
import type { PresetId } from "@/lib/planner/types";
import { Field, NumInput, inputCls, selectCls } from "./shared";
import { cn } from "@/lib/utils";
import { CloudButton } from "./cloud-dialog";

export function PlannerHeader({ metrics, onResources, onVisualPdf }: { metrics: Metrics; onResources: () => void; onVisualPdf: () => void }) {
  const { state, update, replace, saveStatus, saveError } = usePlanner();
  const confirm = useConfirm();
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const s = state.settings;

  const doBackup = async () => {
    try {
      const b = await buildBackup(state);
      download(`${safeFileName(s.name)}-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b), "application/json");
      toast.success(`Backup downloaded with ${b.media.length} media file${b.media.length === 1 ? "" : "s"}.`);
    } catch (e) {
      toast.error(`Backup failed: ${e instanceof Error ? e.message : e}`);
    }
  };

  const doShare = async () => {
    try {
      const b = await buildBackup(state);
      download(`${safeFileName(s.name)}-shared.html`, shareHtml(b), "text/html");
      toast.success("Shared HTML downloaded. It contains all data and media; edits on other devices do not sync back.");
    } catch (e) {
      toast.error(`Share failed: ${e instanceof Error ? e.message : e}`);
    }
  };

  const doRestore = async (file: File) => {
    let result;
    try {
      const text = await file.text();
      result = migrate(file.name.endsWith(".html") || text.trimStart().startsWith("<") ? text : JSON.parse(text));
    } catch (e) {
      toast.error(`Could not read that file. ${e instanceof Error ? e.message : ""}`);
      return;
    }
    const r = result;
    const ok = await confirm({
      title: "Replace the current project?",
      description: (
        <div className="space-y-2">
          <p>
            “{r.state.settings.name}” from this {r.source} has {r.state.tasks.length} tasks, {r.state.reports.length} chapters and {r.media.length} media files. Your current project will be replaced.
          </p>
          {r.notes.map((n) => (
            <p key={n} className="text-xs">• {n}</p>
          ))}
        </div>
      ),
      confirmLabel: "Restore",
      destructive: true,
    });
    if (!ok) return;
    try {
      for (const m of r.media) await putMedia(m);
      replace(r.state);
      toast.success("Project restored.");
    } catch (e) {
      toast.error(`Restore failed; your project was left unchanged. ${e instanceof Error ? e.message : ""}`);
    }
  };

  const doReportPdf = async () => {
    if (!state.reports.length) return toast.error("There are no Reporting chapters to export.");
    try {
      await printHtml(reportingPrintHtml(state));
      toast("Print dialog opened. Choose “Save as PDF” to create the file.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Printing failed.");
    }
  };

  const doClearTitles = async () => {
    const ok = await confirm({
      title: "Clear all main-task titles?",
      description: "Only the task titles are emptied. Hours, status, dates, notes, side jobs, structure, risks, costs, chapters and resources stay exactly as they are.",
      confirmLabel: "Clear titles",
      destructive: true,
    });
    if (ok) update((st) => ({ ...st, tasks: st.tasks.map((t) => ({ ...t, title: "" })) }));
  };

  const resetPreset = React.useRef<PresetId>(state.preset);
  const doReset = async () => {
    resetPreset.current = state.preset;
    const ok = await confirm({
      title: "Reset the whole planner?",
      description: (
        <div className="space-y-3">
          <p>Everything is replaced by the starter preset: tasks, structure, settings, risks, cost items, chapters and resources. Download a backup first if you may need this data.</p>
          <select className={selectCls} defaultValue={state.preset} onChange={(e) => (resetPreset.current = e.target.value as PresetId)} aria-label="Starter preset">
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </div>
      ),
      confirmLabel: "Reset planner",
      destructive: true,
    });
    if (ok) {
      replace(makePreset(resetPreset.current));
      toast.success("Planner reset to the starter preset.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Project Planner</p>
          <h1 className="truncate text-2xl font-semibold tracking-tight">{s.name || "Untitled project"}</h1>
          <p className="text-sm text-muted-foreground">Plan tasks, track progress, organise side jobs and stay on schedule.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SaveBadge status={saveStatus} error={saveError} />
          <CloudButton />
          <Button variant="outline" onClick={() => setSettingsOpen(true)}>
            <IconSettings /> Settings
          </Button>
          <Button variant="outline" onClick={onResources}>
            <IconBooks /> Resources
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <IconFileTypePdf /> Export <IconChevronDown className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onSelect={onVisualPdf}>
                <IconFileTypePdf /> Visual PDF
                <span className="ml-auto text-[11px] text-muted-foreground">all views</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={doReportPdf}>
                <IconFileTypePdf /> Reporting PDF
                <span className="ml-auto text-[11px] text-muted-foreground">chapters</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <IconCloudUpload /> Backup <IconChevronDown className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={doBackup}>
                <IconDownload /> Download Backup
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => fileRef.current?.click()}>
                <IconUpload /> Restore Backup
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={doShare}>
                <IconShare /> Share HTML
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="More actions">
                <IconDots />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="text-xs text-muted-foreground">Destructive actions</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={doClearTitles}>Clear Titles</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={doReset}>Reset Planner…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json,.html,text/html"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) doRestore(f);
            }}
          />
        </div>
      </div>
      <TimelineStrip start={s.start} deadline={s.deadline} completion={metrics.completion} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

function SaveBadge({ status, error }: { status: "saved" | "saving" | "error"; error: string }) {
  const map = {
    saved: { icon: IconCloudCheck, text: "Saved in browser", cls: "text-emerald-600 dark:text-emerald-400" },
    saving: { icon: IconCloudUpload, text: "Saving…", cls: "text-muted-foreground" },
    error: { icon: IconCloudX, text: "Save unavailable", cls: "text-rose-600" },
  }[status];
  const I = map.icon;
  return (
    <span role="status" title={status === "error" ? error : "Saved in this browser"} className={cn("mr-1 inline-flex items-center gap-1.5 text-xs font-medium", map.cls)}>
      <I className="size-4" /> {map.text}
    </span>
  );
}

function TimelineStrip({ start, deadline, completion }: { start: string; deadline: string; completion: number | null }) {
  const a = parseDate(start);
  const b = parseDate(deadline);
  const today = todayUTC();
  if (a === null || b === null || b <= a) {
    return (
      <div className="rounded-xl border border-dashed px-4 py-3 text-xs text-muted-foreground">
        Set a project start date and deadline in Settings to see the project timeline.
      </div>
    );
  }
  const total = daysBetween(a, b);
  const pct = Math.max(0, Math.min(100, (daysBetween(a, today) / total) * 100));
  const left = daysBetween(today, b);
  const compPct = completion !== null ? Math.max(0, Math.min(100, (daysBetween(a, completion) / total) * 100)) : null;
  return (
    <div className="rounded-xl border bg-card px-4 py-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">
          Start <b className="font-medium text-foreground">{fmtDate(start)}</b>
        </span>
        <span className="font-medium">
          {today < a ? `Starts in ${daysBetween(today, a)} days` : left >= 0 ? `${left} days to deadline · ${Math.round(pct)}% of time elapsed` : `Deadline passed ${-left} days ago`}
        </span>
        <span className="text-muted-foreground">
          Deadline <b className="font-medium text-foreground">{fmtDate(deadline)}</b>
        </span>
      </div>
      <div className="relative mt-2.5 h-2 rounded-full bg-muted">
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary/70" style={{ width: `${pct}%` }} />
        {compPct !== null && completion !== null && (
          <div
            className={cn("absolute -top-1 h-4 w-0.5 rounded", completion > b ? "bg-rose-500" : "bg-emerald-500")}
            style={{ left: `${compPct}%` }}
            title={`Estimated completion ${fmtDate(completion)}`}
          />
        )}
        <div className="absolute -top-1.5 size-5 -translate-x-1/2 rounded-full border-2 border-background bg-primary shadow" style={{ left: `${pct}%` }} title="Today" />
      </div>
    </div>
  );
}

function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { state, update } = usePlanner();
  const s = state.settings;
  const set = (patch: Partial<typeof s>) => update((st) => ({ ...st, settings: { ...st.settings, ...patch } }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Project settings</DialogTitle>
          <DialogDescription>Changes save automatically. Project health is calculated from your tasks and budget.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project name" className="sm:col-span-2">
            <input className={inputCls} value={s.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Project start date">
            <input type="date" className={inputCls} value={s.start} onChange={(e) => set({ start: e.target.value })} />
          </Field>
          <Field label="Project deadline">
            <input type="date" className={inputCls} value={s.deadline} onChange={(e) => set({ deadline: e.target.value })} />
          </Field>
          <Field label="Hourly rate (€)">
            <NumInput value={s.rate} step={0.5} onChange={(rate) => set({ rate })} />
          </Field>
          <Field label="Project budget (€)" hint="0 means no budget is tracked.">
            <NumInput value={s.budget} step={100} onChange={(budget) => set({ budget })} />
          </Field>
          <Field label="Working hours per day">
            <NumInput value={s.workday} min={0} step={0.5} onChange={(workday) => set({ workday })} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={s.excludeWeekends} onChange={(e) => set({ excludeWeekends: e.target.checked })} />
            Exclude weekends
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
}
