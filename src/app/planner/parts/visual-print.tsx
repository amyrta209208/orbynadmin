"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { PlannerState } from "@/lib/planner/types";
import { fmtDate, fmtEUR, fmtH, type Metrics } from "@/lib/planner/calc";
import { Gantt } from "./timeline-panel";
import { WbsCanvas } from "./structure-panel";
import { RiskRegister } from "./risk-panel";

const HEALTH_FI: Record<string, string> = { Healthy: "Hyvä", "Needs Attention": "Vaatii huomiota", "At Risk": "Riskissä" };

/** Calendar days from start to deadline, inclusive, e.g. "47 pv". */
function calendarDays(start: string, end: string) {
  const a = Date.parse(start), b = Date.parse(end);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return "–";
  return `${Math.round((b - a) / 86400000) + 1} pv`;
}

const PAGE_W = 1040; // printable width of an A4 landscape page in CSS px

/** Scales its child down (never up) so the real on-screen view fits the page width. */
function FitWidth({ children, maxH }: { children: React.ReactNode; maxH?: number }) {
  const inner = React.useRef<HTMLDivElement>(null);
  const [dim, setDim] = React.useState<{ s: number; h: number } | null>(null);
  React.useLayoutEffect(() => {
    const measure = () => {
      const el = inner.current;
      if (!el) return;
      const w = el.scrollWidth;
      const h = el.scrollHeight;
      let s = Math.min(1, PAGE_W / w);
      if (maxH) s = Math.min(s, maxH / h);
      setDim({ s, h: h * s });
    };
    measure();
    const t = setTimeout(measure, 300);
    return () => clearTimeout(t);
  }, [maxH]);
  return (
    <div style={{ height: dim?.h, overflow: "hidden" }}>
      <div ref={inner} style={{ transform: `scale(${dim?.s ?? 1})`, transformOrigin: "0 0", width: "max-content" }}>
        {children}
      </div>
    </div>
  );
}

function cropToContent(state: PlannerState): PlannerState {
  const xs = state.wbs.nodes.map((n) => n.x).concat(state.wbs.root.visible ? [state.wbs.root.x] : []);
  const ys = state.wbs.nodes.map((n) => n.y).concat(state.wbs.root.visible ? [state.wbs.root.y] : []);
  if (!xs.length) return state;
  const minX = Math.max(0, Math.min(...xs) - 30);
  const minY = Math.max(0, Math.min(...ys) - 30);
  return {
    ...state,
    wbs: {
      ...state.wbs,
      root: { ...state.wbs.root, x: state.wbs.root.x - minX, y: state.wbs.root.y - minY },
      nodes: state.wbs.nodes.map((n) => ({ ...n, x: n.x - minX, y: n.y - minY })),
      width: Math.max(...xs) - minX + 330,
      height: Math.max(...ys) - minY + 420,
    },
  };
}

export function VisualPrint({ state, metrics, onReady }: { state: PlannerState; metrics: Metrics; onReady: () => void }) {
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => {
    const el = document.createElement("div");
    el.id = "visual-print-root";
    document.body.appendChild(el);
    document.documentElement.classList.add("planner-printing");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount portal target
    setHost(el);
    return () => {
      document.documentElement.classList.remove("planner-printing");
      el.remove();
    };
  }, []);
  React.useEffect(() => {
    if (!host) return;
    const imgs = Array.from(host.querySelectorAll("img"));
    Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r)))))).then(() => setTimeout(onReady, 700));
  }, [host, onReady]);
  if (!host) return null;
  const wbsState = cropToContent(state);
  return createPortal(
    <div className="vp">
      <section className="vp-page vp-cover">
        <div className="vp-card">
          <p className="vp-eyebrow">Projektikortti</p>
          <h1>{state.settings.name || "Projekti"}</h1>
          <p className="vp-muted">
            {fmtDate(state.settings.start)} → {fmtDate(state.settings.deadline)} · Viety {fmtDate(new Date().toISOString().slice(0, 10))}
          </p>
          <dl className="vp-info">
            <div><dt>Aloitus</dt><dd>{fmtDate(state.settings.start)}</dd></div>
            <div><dt>Määräaika</dt><dd>{fmtDate(state.settings.deadline)}</dd></div>
            <div><dt>Kesto</dt><dd>{calendarDays(state.settings.start, state.settings.deadline)}</dd></div>
            <div><dt>Arvioitu valmistuminen</dt><dd>{metrics.completion !== null ? fmtDate(metrics.completion) : "–"}</dd></div>
            <div><dt>Tehtävät valmiina</dt><dd>{metrics.completed} / {metrics.total}</dd></div>
            <div><dt>Riskit</dt><dd>{state.risks.length}</dd></div>
            <div><dt>Tuntihinta</dt><dd>{fmtEUR(state.settings.rate)} / h</dd></div>
            <div><dt>Budjetti</dt><dd>{state.settings.budget > 0 ? fmtEUR(state.settings.budget) : "–"}</dd></div>
          </dl>
          <div className="vp-stats">
            <div><b>{Math.round(metrics.progress)}%</b><span>Edistyminen</span></div>
            <div><b>{HEALTH_FI[metrics.health] ?? metrics.health}</b><span>Tila</span></div>
            <div><b>{metrics.total}</b><span>Tehtävät</span></div>
            <div><b>{fmtH(metrics.estHours)}</b><span>Arvioitu</span></div>
            <div><b>{fmtH(metrics.actHours)}</b><span>Toteutunut</span></div>
            <div><b>{fmtEUR(metrics.estCost)}</b><span>Arvioitu työkustannus</span></div>
          </div>
        </div>
      </section>
      <section className="vp-page">
        <h2>Project Structure</h2>
        <FitWidth maxH={640}>
          <WbsCanvas state={wbsState} readOnly />
        </FitWidth>
      </section>
      <section className="vp-page">
        <h2>Timeline</h2>
        <FitWidth>
          <Gantt state={state} zoom={state.ganttZoom} full />
        </FitWidth>
      </section>
      <section className="vp-page">
        <h2>Risk Register ({state.risks.length})</h2>
        {state.risks.length ? <RiskRegister risks={[...state.risks].sort((a, b) => b.impact * b.probability - a.impact * a.probability)} /> : <p className="vp-muted">No risks registered.</p>}
      </section>
      {state.reports.map((r, i) => (
        <section key={r.id} className="vp-page vp-doc">
          <p className="vp-eyebrow">Chapter {i + 1}</p>
          <h2>{r.title}</h2>
          <div className="planner-doc" dangerouslySetInnerHTML={{ __html: r.content.replace(/<figure[^>]*data-media-name="([^"]*)"[^>]*>[\s\S]*?<\/figure>/g, '<p class="vp-muted">[Media: $1]</p>') }} />
        </section>
      ))}
    </div>,
    host
  );
}
