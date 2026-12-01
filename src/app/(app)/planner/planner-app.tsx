"use client";

import * as React from "react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  { value: "tasks", label: "Tasks" },
  { value: "timeline", label: "Timeline" },
  { value: "structure", label: "Project Structure" },
  { value: "risks", label: "Risk Analysis" },
  { value: "costing", label: "Costing Account" },
  { value: "reporting", label: "Reporting" },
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
      <Tabs value={view} onValueChange={changeView} className="gap-4">
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList className="w-max">
            {VIEWS.map((v) => (
              <TabsTrigger key={v.value} value={v.value} className="px-3">
                {v.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="tasks"><TasksPanel /></TabsContent>
        <TabsContent value="timeline"><TimelinePanel /></TabsContent>
        <TabsContent value="structure"><StructurePanel /></TabsContent>
        <TabsContent value="risks"><RiskPanel /></TabsContent>
        <TabsContent value="costing"><CostingPanel /></TabsContent>
        <TabsContent value="reporting"><ReportingPanel /></TabsContent>
      </Tabs>
      <ResourcesSheet open={resources} onOpenChange={setResources} />
      {printing && <VisualPrint state={state} metrics={metrics} onReady={onPrintReady} />}
    </div>
  );
}
