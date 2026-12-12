"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { Cover, CostItem, PlannerState } from "@/lib/planner/types";
import { fmtDate, fmtEUR, num, type Metrics } from "@/lib/planner/calc";
import { Gantt } from "./timeline-panel";
import { WbsCanvas } from "./structure-panel";
import { RiskRegister } from "./risk-panel";
import { itemTotal } from "./costing-panel";

/** One cost group (laitteet or asennustyöt) as a print table. */
function CostTable({ title, items }: { title: string; items: CostItem[] }) {
  if (!items.length) return null;
  const amt = (v: string) => (num(v) ? fmtEUR(num(v)) : "–");
  return (
    <>
      <h3>{title}</h3>
      <table className="vp-table">
        <thead>
          <tr><th>Nimike</th><th>Arvio 1</th><th>Arvio 2</th><th>Arvio 3</th><th>Yhteensä</th></tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.id}>
              <td>{c.title || "–"}</td><td>{amt(c.amount1)}</td><td>{amt(c.amount2)}</td><td>{amt(c.amount3)}</td><td><b>{fmtEUR(itemTotal(c))}</b></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={4}>Yhteensä</td><td>{fmtEUR(items.reduce((a, c) => a + itemTotal(c), 0))}</td></tr>
        </tfoot>
      </table>
    </>
  );
}

const fiDate = (iso: string) => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "–";
  const d = new Date(t);
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
};
const isoWeek = (iso: string) => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
};

/** First page: title slide on the left, project card on the right. */
function CoverPage({ name, start, end, cover }: { name: string; start: string; end: string; cover: Cover }) {
  const days = (Date.parse(end) - Date.parse(start)) / 86400000;
  const weeks = Number.isFinite(days) && days > 0 ? Math.round(days / 7) : null;
  const wk = isoWeek(start);
  return (
    <section className="vp-page vp-hero">
      <div className="vp-hero-left">
        <h1>{name}</h1>
        {cover.subtitle && <p className="vp-hero-sub">{cover.subtitle}</p>}
        {cover.authors && <p className="vp-hero-sub">{cover.authors}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL, printed as-is */}
        {cover.image && <img src={cover.image} alt="" />}
      </div>
      <div className="vp-hero-right">
        <p className="vp-kicker">Projektikortti</p>
        {cover.course.split("\n").map((l, i) => <p key={i} className="vp-hero-line">{l}</p>)}
        <p className="vp-kicker" style={{ marginTop: 22 }}>Aikataulu</p>
        {weeks !== null && <p className="vp-tl-len">n. {weeks} viikkoa</p>}
        <div className="vp-tl"><i /><span /><i /></div>
        <div className="vp-tl-dates">
          <div><b>{fiDate(start)}</b><small>Aloitus{wk ? ` (vko ${wk})` : ""}</small></div>
          <div style={{ textAlign: "right" }}><b>{fiDate(end)}</b><small>Valmis</small></div>
        </div>
        {cover.goal && (
          <div className="vp-goal"><p className="vp-kicker">Tavoite</p><b>{cover.goal}</b></div>
        )}
        {cover.outcomes.length > 0 && (
          <>
            <div className="vp-arrow" />
            <div className="vp-outcome">
              <p><span className="vp-kicker">Lopputulos</span> <b>{cover.outcomeTitle}</b></p>
              <ol>{cover.outcomes.map((o, i) => <li key={i}><span>{i + 1}</span>{o}</li>)}</ol>
            </div>
          </>
        )}
        {cover.note && <p className="vp-hero-note">{cover.note}</p>}
      </div>
    </section>
  );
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

export function VisualPrint({ state, onReady }: { state: PlannerState; metrics?: Metrics; onReady: () => void }) {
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
  // With a cover page, the Projektikortti chapter would repeat it, so it is left out.
  const reports = state.cover ? state.reports.filter((r) => !/projektikortti/i.test(r.title)) : state.reports;
  return createPortal(
    <div className="vp">
      {state.cover ? (
        <CoverPage name={state.settings.name || "Projekti"} start={state.settings.start} end={state.settings.deadline} cover={state.cover} />
      ) : (
        <section className="vp-page vp-cover">
          <h1>{state.settings.name || "Projekti"}</h1>
          <p className="vp-muted">
            {fmtDate(state.settings.start)} → {fmtDate(state.settings.deadline)}
          </p>
        </section>
      )}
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
      {state.costItems.length > 0 && (() => {
        const installs = state.costItems.filter((c) => c.kind === "install");
        const equipment = state.costItems.filter((c) => c.kind !== "install");
        const sum = (l: CostItem[]) => l.reduce((a, c) => a + itemTotal(c), 0);
        return (
          <section className="vp-page">
            <h2>Kustannukset</h2>
            <div className="vp-stats">
              <div><b>{fmtEUR(sum(equipment))}</b><span>Laitteet</span></div>
              <div><b>{fmtEUR(sum(installs))}</b><span>Asennus- ja rakennustyöt</span></div>
              <div><b>{fmtEUR(sum(state.costItems))}</b><span>Yhteensä</span></div>
            </div>
            <CostTable title="Laitteet" items={equipment} />
            <CostTable title="Asennus- ja rakennustyöt" items={installs} />
          </section>
        );
      })()}
      {reports.map((r) => (
        <section key={r.id} className="vp-page vp-doc">
          <h2>{r.title}</h2>
          <div className="planner-doc" dangerouslySetInnerHTML={{ __html: r.content.replace(/<figure[^>]*data-media-name="([^"]*)"[^>]*>[\s\S]*?<\/figure>/g, '<p class="vp-muted">[Media: $1]</p>') }} />
        </section>
      ))}
    </div>,
    host
  );
}
