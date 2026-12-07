"use client";

import * as React from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { fmtH } from "@/lib/planner/calc";
import { PlannerProvider, usePlanner } from "@/lib/planner/store";
import { computeAlerts, computeMetrics } from "@/lib/planner/calc";
import { PlannerHeader } from "./parts/header";
import { Overview } from "./parts/overview";
import { TasksPanel } from "./parts/tasks-panel";
import { TimelinePanel } from "./parts/timeline-panel";
import { StructurePanel } from "./parts/structure-panel";
import { RiskPanel } from "./parts/risk-panel";
import { CostingPanel } from "./parts/costing-panel";
import { ReportingPanel } from "./parts/reporting-panel";
import { ResourcesSheet } from "./parts/resources-sheet";
import { VisualPrint } from "./parts/visual-print";
import "./planner.css";

const VIEWS = [
  { value: "tasks", label: "Tasks", hint: "Main tasks and progress" },
  { value: "timeline", label: "Timeline", hint: "Gantt schedule" },
  { value: "structure", label: "Project Structure", hint: "Build your hierarchy" },
  { value: "risks", label: "Risk Analysis", hint: "Identify and manage risks" },
  { value: "costing", label: "Costing Account", hint: "Itemised estimates and totals" },
  { value: "reporting", label: "Reporting", hint: "Write and manage documents" },
] as const;

export function PlannerApp() {
  return (
    <PlannerProvider>
      <Planner />
    </PlannerProvider>
  );
}

function Planner() {
  const { state, hydrated } = usePlanner();
  const [view, setView] = React.useState<string>("tasks");
  const [resources, setResources] = React.useState(false);
  const [printing, setPrinting] = React.useState(false);
  const metrics = React.useMemo(() => computeMetrics(state), [state]);
  const alerts = React.useMemo(() => computeAlerts(state, metrics), [state, metrics]);

  React.useEffect(() => {
    const v = window.localStorage.getItem("project-planner:view");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore last opened workspace
    if (v && VIEWS.some((x) => x.value === v)) setView(v);
  }, []);
  const changeView = (v: string) => {
    setView(v);
    window.localStorage.setItem("project-planner:view", v);
  };

  const onPrintReady = React.useCallback(() => {
    const done = () => {
      setPrinting(false);
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
    toast("Print dialog opened. Choose “Save as PDF” as the printer to create the Visual PDF.");
    setTimeout(done, 60_000);
  }, []);

  if (!hydrated) return <div className="h-96 animate-pulse rounded-xl bg-muted/50" aria-label="Loading planner" />;

  return (
    <div className="planner mx-auto flex max-w-[1600px] flex-col gap-5">
      <PlannerHeader metrics={metrics} onResources={() => setResources(true)} onVisualPdf={() => setPrinting(true)} />
      <Overview m={metrics} alerts={alerts} />
      <div role="tablist" aria-label="Workspaces" className="flex w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1">
        {VIEWS.map((v) => (
          <button
            key={v.value}
            role="tab"
            aria-selected={view === v.value}
            title={v.hint}
            onClick={() => changeView(v.value)}
            className={cn(
              "inline-flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
              view === v.value && "bg-background text-foreground shadow-sm",
            )}
          >
            {v.label}
            {v.value === "tasks" && (
              <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary tabular-nums">
                {state.tasks.length} · {fmtH(metrics.estHours)}
              </span>
            )}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {view === "tasks" && <TasksPanel />}
        {view === "timeline" && <TimelinePanel />}
        {view === "structure" && <StructurePanel />}
        {view === "risks" && <RiskPanel />}
        {view === "costing" && <CostingPanel />}
        {view === "reporting" && <ReportingPanel />}
      </div>
      <ResourcesSheet open={resources} onOpenChange={setResources} />
      {printing && <VisualPrint state={state} metrics={metrics} onReady={onPrintReady} />}
    </div>
  );
}
