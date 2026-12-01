"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconChevronDown,
  IconDots,
  IconLayoutDistributeHorizontal,
  IconLink,
  IconLinkOff,
  IconNote,
  IconPhoto,
  IconPlus,
  IconTarget,
  IconTrash,
  IconX,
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
import { cn } from "@/lib/utils";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import type { PlannerState, Shape, Wbs, WbsNode } from "@/lib/planner/types";
import { PALETTE, SHAPES, paletteOf } from "@/lib/planner/types";
import { BOX_W, COL_GAP, newNode, uid } from "@/lib/planner/presets";
import { ROOT_ID } from "@/lib/planner/migrate";
import { optimiseImage } from "@/lib/planner/storage";
import { Panel, ZoomControls, selectCls } from "./shared";

const ROOT_W = 260;
const SNAP = 4;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2;
type Box = { x: number; y: number; w: number; h: number };

// ---------------------------------------------------------------------------
// Shape rendering: rectangles use CSS radius, the rest an SVG outline.
// ---------------------------------------------------------------------------
const POLY: Partial<Record<Shape, string>> = {
  diamond: "50,0 100,50 50,100 0,50",
  hexagon: "15,0 85,0 100,50 85,100 15,100 0,50",
  star: "50,0 61,35 98,35 68,57 79,91 50,70 21,91 32,57 2,35 39,35",
};
const SHAPE_PAD: Record<Shape, string> = {
  rounded: "px-3 py-2.5 rounded-xl",
  square: "px-3 py-2.5 rounded-none",
  pill: "px-5 py-2.5 rounded-full",
  circle: "px-7 py-8 rounded-full min-h-[170px] flex flex-col justify-center",
  diamond: "px-12 py-14 min-h-[200px] flex flex-col justify-center",
  hexagon: "px-9 py-5 min-h-[110px] flex flex-col justify-center",
  star: "px-14 pt-16 pb-14 min-h-[220px] flex flex-col justify-center",
};

function ShapeBg({ shape, color, selected }: { shape: Shape; color: string; selected: boolean }) {
  const p = paletteOf(color);
  if (shape === "rounded" || shape === "square" || shape === "pill") return null;
  return (
    <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      {shape === "circle" ? (
        <ellipse cx="50" cy="50" rx="49.5" ry="49.5" fill={p.bg} stroke={selected ? "var(--primary)" : p.border} strokeWidth={selected ? 2.5 : 1.5} vectorEffect="non-scaling-stroke" />
      ) : (
        <polygon points={POLY[shape]} fill={p.bg} stroke={selected ? "var(--primary)" : p.border} strokeWidth={selected ? 2.5 : 1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Canvas (used both interactively and read-only for the Visual PDF)
// ---------------------------------------------------------------------------
type CanvasProps = {
  state: PlannerState;
  readOnly?: boolean;
  selection?: Set<string>;
  connectFrom?: string | null;
  connecting?: boolean;
  selectedLink?: string | null;
  onNodePointerDown?: (e: React.PointerEvent, id: string) => void;
  onBackgroundPointerDown?: (e: React.PointerEvent) => void;
  onLinkClick?: (id: string) => void;
  renderNodeExtras?: (id: string) => React.ReactNode;
  renderLinkEditor?: (id: string, mid: { x: number; y: number }) => React.ReactNode;
  onEditTitle?: (id: string, title: string) => void;
  onEditNotes?: (id: string, notes: string) => void;
  band?: Box | null;
};

export function nodeTitle(state: PlannerState, n: WbsNode) {
  if (n.kind === "task" && n.taskId) return state.tasks.find((t) => t.id === n.taskId)?.title ?? "";
  return n.title;
}

export function WbsCanvas(props: CanvasProps) {
  const { state, readOnly, selection, connectFrom, connecting } = props;
  const wbs = state.wbs;
  const size = canvasSize(wbs);
  const [sizes, setSizes] = React.useState<Record<string, { w: number; h: number }>>({});
  const observer = React.useRef<ResizeObserver | null>(null);
  const elements = React.useRef(new Map<string, HTMLElement>());

  React.useEffect(() => {
    observer.current = new ResizeObserver((entries) => {
      setSizes((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.nodeId!;
          const el = e.target as HTMLElement;
          const w = el.offsetWidth;
          const h = el.offsetHeight;
          if (!prev[id] || prev[id].w !== w || prev[id].h !== h) {
            next[id] = { w, h };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
    elements.current.forEach((el) => observer.current!.observe(el));
    return () => observer.current?.disconnect();
  }, []);

  const refFor = (id: string) => (el: HTMLElement | null) => {
    const prev = elements.current.get(id);
    if (prev && prev !== el) observer.current?.unobserve(prev);
    if (el) {
      elements.current.set(id, el);
      observer.current?.observe(el);
    } else elements.current.delete(id);
  };

  const box = (id: string): Box | null => {
    if (id === ROOT_ID) {
      if (!wbs.root.visible) return null;
      const s = sizes[ROOT_ID];
      return { x: wbs.root.x, y: wbs.root.y, w: s?.w ?? ROOT_W, h: s?.h ?? 56 };
    }
    const n = wbs.nodes.find((x) => x.id === id);
    if (!n) return null;
    const s = sizes[id];
    return { x: n.x, y: n.y, w: s?.w ?? BOX_W, h: s?.h ?? 48 };
  };

  // parent-child connectors
  const tree: { id: string; d: string }[] = [];
  for (const n of wbs.nodes) {
    const parentId = n.kind === "side" ? n.parentId : ROOT_ID;
    if (!parentId) continue;
    const a = box(parentId);
    const b = box(n.id);
    if (!a || !b) continue;
    tree.push({ id: n.id, d: connector(a, b) });
  }

  const links = wbs.links
    .map((l) => {
      const a = box(l.from);
      const b = box(l.to);
      if (!a || !b) return null;
      const p1 = edgePoint(a, b);
      const p2 = edgePoint(b, a);
      return { l, p1, p2, mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } };
    })
    .filter(Boolean) as { l: Wbs["links"][number]; p1: { x: number; y: number }; p2: { x: number; y: number }; mid: { x: number; y: number } }[];

  const taskNum = new Map(state.tasks.map((t, i) => [t.id, i + 1]));
  const renderNode = (id: string, n: WbsNode | null) => {
    const isRoot = !n;
    const shape: Shape = isRoot ? wbs.root.shape : n.shape;
    const color = isRoot ? wbs.root.color : n.color;
    const p = paletteOf(color);
    const selected = !!selection?.has(id);
    const rect = shape === "rounded" || shape === "square" || shape === "pill";
    const dark = color === "charcoal";
    const title = isRoot ? wbs.root.title : nodeTitle(state, n);
    const linkedNum = n?.kind === "task" && n.taskId ? taskNum.get(n.taskId) : undefined;
    const x = isRoot ? wbs.root.x : n.x;
    const y = isRoot ? wbs.root.y : n.y;
    return (
      <div
        key={id}
        ref={refFor(id)}
        data-node-id={id}
        onPointerDown={readOnly ? undefined : (e) => props.onNodePointerDown?.(e, id)}
        className={cn(
          "group absolute touch-none text-sm select-none",
          SHAPE_PAD[shape],
          rect && "border-[1.5px] shadow-xs",
          !readOnly && (connecting ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"),
          selected && rect && "ring-2 ring-primary ring-offset-2 ring-offset-transparent",
          connectFrom === id && "ring-2 ring-indigo-500",
          dark && "text-white"
        )}
        style={{
          left: x,
          top: y,
          width: isRoot ? ROOT_W : shape === "circle" ? 190 : shape === "star" ? 250 : shape === "diamond" ? 240 : BOX_W,
          background: rect ? p.bg : undefined,
          borderColor: rect ? p.border : undefined,
        }}
      >
        <ShapeBg shape={shape} color={color} selected={selected} />
        <div className="relative">
          {isRoot && <div className={cn("mb-0.5 text-[10px] font-semibold tracking-wider uppercase", dark ? "text-white/70" : "text-muted-foreground")}>Project</div>}
          {n?.kind === "task" && (
            <div className={cn("mb-0.5 inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase", dark ? "text-white/70" : "text-muted-foreground")} title="Linked to a main task">
              <IconLink className="size-3" /> Task {linkedNum}
            </div>
          )}
          {n?.kind === "category" && (
            <div className={cn("mb-0.5 text-[10px] font-semibold tracking-wide uppercase", dark ? "text-white/70" : "text-muted-foreground")}>Category</div>
          )}
          {readOnly ? (
            <div className={cn("font-medium break-words whitespace-pre-wrap", (isRoot || n?.kind !== "side") && "font-semibold", isRoot && "text-base")}>{title || "Untitled"}</div>
          ) : (
            <textarea
              rows={1}
              value={title}
              placeholder={isRoot ? "Project name" : n?.kind === "side" ? "Side job" : "Untitled"}
              onChange={(e) => props.onEditTitle?.(id, e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              className={cn(
                "block w-full resize-none overflow-hidden bg-transparent leading-snug outline-none [field-sizing:content] placeholder:text-current/40",
                n?.kind === "side" ? "font-medium" : "font-semibold",
                isRoot && "text-base",
                shape !== "rounded" && shape !== "square" && "text-center"
              )}
              aria-label="Box title"
            />
          )}
          {n?.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={n.image} alt="" className="mt-2 max-h-36 w-full rounded-md object-contain" draggable={false} />
          )}
          {n && n.notes && !n.notesOpen && (
            <p className={cn("mt-1 line-clamp-3 text-xs whitespace-pre-wrap", dark ? "text-white/75" : "text-muted-foreground")}>{n.notes}</p>
          )}
          {n && n.notesOpen && !readOnly && (
            <textarea
              value={n.notes}
              placeholder="Notes"
              onChange={(e) => props.onEditNotes?.(id, e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              className="mt-2 block min-h-16 w-full resize-y rounded-md border border-black/10 bg-white/70 p-1.5 text-xs text-foreground outline-none"
            />
          )}
          {!readOnly && props.renderNodeExtras?.(id)}
        </div>
      </div>
    );
  };

  return (
    <div
      className="relative"
      style={{
        width: size.width,
        height: size.height,
        backgroundImage: "radial-gradient(color-mix(in oklch, var(--foreground) 14%, transparent) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
      }}
      onPointerDown={readOnly ? undefined : props.onBackgroundPointerDown}
      data-wbs-canvas
    >
      <svg className="pointer-events-none absolute inset-0" width={size.width} height={size.height} aria-hidden>
        <defs>
          <marker id="wbs-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 0 L8 4 L0 8z" fill="#6366f1" />
          </marker>
        </defs>
        {tree.map((t) => (
          <path key={t.id} d={t.d} fill="none" stroke="#a3acbd" strokeWidth={2} strokeLinecap="round" />
        ))}
        {links.map(({ l, p1, p2 }) => (
          <g key={l.id}>
            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#6366f1" strokeWidth={props.selectedLink === l.id ? 2.5 : 1.6} strokeDasharray="6 4" markerEnd="url(#wbs-arrow)" />
          </g>
        ))}
      </svg>
      {/* link hit-areas + labels */}
      {links.map(({ l, mid }) => (
        <React.Fragment key={l.id}>
          <button
            type="button"
            disabled={readOnly}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => props.onLinkClick?.(l.id)}
            className={cn(
              "absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-indigo-300 bg-white px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-indigo-700 shadow-xs",
              !l.label && (readOnly ? "hidden" : "px-1 text-indigo-400"),
              props.selectedLink === l.id && "ring-2 ring-indigo-400"
            )}
            style={{ left: mid.x, top: mid.y }}
            title="Edit or remove this connection"
          >
            {l.label || (readOnly ? "" : "label")}
          </button>
          {props.selectedLink === l.id && props.renderLinkEditor?.(l.id, mid)}
        </React.Fragment>
      ))}
      {wbs.root.visible && renderNode(ROOT_ID, null)}
      {wbs.nodes.map((n) => renderNode(n.id, n))}
      {props.band && <div className="pointer-events-none absolute border border-primary/60 bg-primary/10" style={{ left: props.band.x, top: props.band.y, width: props.band.w, height: props.band.h }} />}
    </div>
  );
}

/** A smooth curve from parent to child, like the original planner: bottom-centre to top-centre when the
 * child is below, top to bottom when it is above, and side to side when the boxes overlap vertically. */
/** The canvas always grows to hold every box, so boxes and lines placed past the saved size are not cut off. */
export function canvasSize(wbs: Wbs) {
  const xs = wbs.nodes.map((n) => n.x).concat(wbs.root.visible ? [wbs.root.x] : []);
  const ys = wbs.nodes.map((n) => n.y).concat(wbs.root.visible ? [wbs.root.y] : []);
  return {
    width: Math.max(wbs.width, xs.length ? Math.max(...xs) + 520 : 0),
    height: Math.max(wbs.height, ys.length ? Math.max(...ys) + 360 : 0),
  };
}

function connector(a: Box, b: Box) {
  const acx = a.x + a.w / 2;
  const bcx = b.x + b.w / 2;
  if (b.y >= a.y + a.h + 4) {
    const y1 = a.y + a.h, y2 = b.y, my = (y1 + y2) / 2;
    return `M${acx} ${y1} C${acx} ${my} ${bcx} ${my} ${bcx} ${y2}`;
  }
  if (b.y + b.h <= a.y - 4) {
    const y1 = a.y, y2 = b.y + b.h, my = (y1 + y2) / 2;
    return `M${acx} ${y1} C${acx} ${my} ${bcx} ${my} ${bcx} ${y2}`;
  }
  const right = bcx >= acx;
  const x1 = right ? a.x + a.w : a.x;
  const x2 = right ? b.x : b.x + b.w;
  const y1 = a.y + a.h / 2, y2 = b.y + b.h / 2, mx = (x1 + x2) / 2;
  return `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
}

function edgePoint(a: Box, b: Box) {
  const cx = a.x + a.w / 2;
  const cy = a.y + a.h / 2;
  const dx = b.x + b.w / 2 - cx;
  const dy = b.y + b.h / 2 - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const sx = Math.abs(dx) / (a.w / 2);
  const sy = Math.abs(dy) / (a.h / 2);
  const s = Math.max(sx, sy);
  return { x: cx + dx / s, y: cy + dy / s };
}

// ---------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------
function descendants(nodes: WbsNode[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of nodes) if (n.kind === "side" && n.parentId === cur && !out.has(n.id)) {
      out.add(n.id);
      stack.push(n.id);
    }
  }
  return out;
}

function arrange(state: PlannerState, heights: Map<string, number>): Wbs {
  const wbs = state.wbs;
  const mains = wbs.nodes.filter((n) => n.kind !== "side");
  // keep task-linked boxes in task order, categories after in their current order
  const order = new Map(state.tasks.map((t, i) => [t.id, i]));
  mains.sort((a, b) => (a.kind === "task" ? order.get(a.taskId!) ?? 999 : 1000) - (b.kind === "task" ? order.get(b.taskId!) ?? 999 : 1000) || a.x - b.x);
  const pos = new Map<string, { x: number; y: number }>();
  const top = wbs.root.visible ? 200 : 40;
  let maxY = 0;
  mains.forEach((m, i) => {
    const x = 40 + i * (BOX_W + COL_GAP);
    let y = top;
    pos.set(m.id, { x, y });
    y += (heights.get(m.id) ?? 60) + 28;
    const walk = (parent: string, depth: number) => {
      wbs.nodes
        .filter((n) => n.kind === "side" && n.parentId === parent)
        .sort((a, b) => a.y - b.y)
        .forEach((c) => {
          pos.set(c.id, { x: x + 24 * Math.min(depth, 3), y });
          y += (heights.get(c.id) ?? 48) + 16;
          walk(c.id, depth + 1);
        });
    };
    walk(m.id, 1);
    maxY = Math.max(maxY, y);
  });
  const width = Math.max(1200, 80 + mains.length * (BOX_W + COL_GAP));
  return {
    ...wbs,
    root: { ...wbs.root, x: Math.round(width / 2 - ROOT_W / 2), y: 40 },
    nodes: wbs.nodes.map((n) => (pos.has(n.id) ? { ...n, ...pos.get(n.id)! } : n)),
    width,
    height: Math.max(wbs.height > maxY + 200 ? 700 : 700, maxY + 200),
  };
}

// ---------------------------------------------------------------------------
// Interactive panel
// ---------------------------------------------------------------------------
export function StructurePanel() {
  const { state, update } = usePlanner();
  const confirm = useConfirm();
  const wbs = state.wbs;
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const [connecting, setConnecting] = React.useState(false);
  const [connectFrom, setConnectFrom] = React.useState<string | null>(null);
  const [selLink, setSelLink] = React.useState<string | null>(null);
  const [band, setBand] = React.useState<Box | null>(null);
  const viewport = React.useRef<HTMLDivElement>(null);
  const imageInput = React.useRef<HTMLInputElement>(null);
  const imageTarget = React.useRef<string | null>(null);
  const past = React.useRef<Wbs[]>([]);
  const future = React.useRef<Wbs[]>([]);
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  const dragRef = React.useRef<{ startX: number; startY: number; orig: Map<string, { x: number; y: number }>; moved: boolean; snapshot: Wbs } | null>(null);
  const bandRef = React.useRef<{ x0: number; y0: number; add: boolean } | null>(null);
  const prevZoom = React.useRef(wbs.zoom);
  const zoom = wbs.zoom;
  const canvas = canvasSize(wbs);

  const setWbs = (fn: (w: Wbs) => Wbs, record = true) =>
    update((s) => {
      const next = fn(s.wbs);
      if (record && next !== s.wbs) {
        past.current.push(s.wbs);
        if (past.current.length > 100) past.current.shift();
        future.current = [];
      }
      return { ...s, wbs: next };
    });

  const undo = React.useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    update((s) => {
      future.current.push(s.wbs);
      return { ...s, wbs: { ...prev, zoom: s.wbs.zoom } };
    });
    force();
  }, [update]);
  const redo = React.useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    update((s) => {
      past.current.push(s.wbs);
      return { ...s, wbs: { ...next, zoom: s.wbs.zoom } };
    });
    force();
  }, [update]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input,textarea,select,[contenteditable=true]")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (e.key === "Escape") {
        setConnecting(false);
        setConnectFrom(null);
        setSelLink(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const r = viewport.current!.querySelector("[data-wbs-canvas]")!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };
  const nodeBoxes = () => {
    const m = new Map<string, Box>();
    viewport.current?.querySelectorAll<HTMLElement>("[data-node-id]").forEach((el) => {
      m.set(el.dataset.nodeId!, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    });
    return m;
  };

  // ----- node pointer: select, connect, drag -----
  const onNodePointerDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button,input,textarea,select,a")) return;
    e.stopPropagation();
    setSelLink(null);
    if (connecting) {
      if (!connectFrom) setConnectFrom(id);
      else if (connectFrom !== id) {
        const from = connectFrom;
        setWbs((w) => ({ ...w, links: [...w.links, { id: uid("link"), from, to: id, label: "" }] }));
        setConnectFrom(null);
        setConnecting(false);
        toast.success("Connection added. Click its label to name or remove it.");
      }
      return;
    }
    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    let next = sel;
    if (multi) {
      next = new Set(sel);
      if (next.has(id)) next.delete(id);
      else next.add(id);
    } else if (!sel.has(id)) next = new Set([id]);
    setSel(next);
    const orig = new Map<string, { x: number; y: number }>();
    next.forEach((nid) => {
      if (nid === ROOT_ID) orig.set(nid, { x: wbs.root.x, y: wbs.root.y });
      else {
        const n = wbs.nodes.find((x) => x.id === nid);
        if (n) orig.set(nid, { x: n.x, y: n.y });
      }
    });
    const p = toCanvas(e);
    dragRef.current = { startX: p.x, startY: p.y, orig, moved: false, snapshot: wbs };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (d) {
      const p = toCanvas(e);
      const dx = p.x - d.startX;
      const dy = p.y - d.startY;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      const snap = (v: number) => (e.altKey ? v : Math.round(v / SNAP) * SNAP);
      update((s) => {
        const w = s.wbs;
        let maxX = 0;
        let maxY = 0;
        const nodes = w.nodes.map((n) => {
          const o = d.orig.get(n.id);
          if (!o) return n;
          const x = Math.max(0, snap(o.x + dx));
          const y = Math.max(0, snap(o.y + dy));
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
          return { ...n, x, y };
        });
        const ro = d.orig.get(ROOT_ID);
        const root = ro ? { ...w.root, x: Math.max(0, snap(ro.x + dx)), y: Math.max(0, snap(ro.y + dy)) } : w.root;
        // grow the workspace to the right / down when boxes approach the edge
        const width = Math.max(w.width, maxX + 420, root.x + ROOT_W + 300);
        const height = Math.max(w.height, maxY + 320, root.y + 300);
        return { ...s, wbs: { ...w, nodes, root, width, height } };
      });
      return;
    }
    const b = bandRef.current;
    if (b) {
      const p = toCanvas(e);
      setBand({ x: Math.min(b.x0, p.x), y: Math.min(b.y0, p.y), w: Math.abs(p.x - b.x0), h: Math.abs(p.y - b.y0) });
    }
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    if (d?.moved) {
      past.current.push(d.snapshot);
      future.current = [];
      force();
    }
    dragRef.current = null;
    if (bandRef.current && band) {
      const boxes = nodeBoxes();
      const hit = new Set(bandRef.current.add ? sel : []);
      boxes.forEach((r, id) => {
        if (r.x < band.x + band.w && r.x + r.w > band.x && r.y < band.y + band.h && r.y + r.h > band.y) hit.add(id);
      });
      setSel(hit);
    }
    bandRef.current = null;
    setBand(null);
  };

  const onBackgroundPointerDown = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget) return;
    setSelLink(null);
    if (connecting) return;
    if (e.pointerType !== "mouse") return; // touch scrolls the canvas
    const p = toCanvas(e);
    bandRef.current = { x0: p.x, y0: p.y, add: e.shiftKey || e.ctrlKey || e.metaKey };
    if (!bandRef.current.add) setSel(new Set());
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  // ----- editing -----
  const editTitle = (id: string, title: string) => {
    if (id === ROOT_ID) return update((s) => ({ ...s, wbs: { ...s.wbs, root: { ...s.wbs.root, title } } }));
    const n = wbs.nodes.find((x) => x.id === id);
    if (n?.kind === "task" && n.taskId) {
      // linked box: edit the real task title so Tasks/Timeline stay in sync
      return update((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === n.taskId ? { ...t, title } : t)) }));
    }
    update((s) => ({ ...s, wbs: { ...s.wbs, nodes: s.wbs.nodes.map((x) => (x.id === id ? { ...x, title } : x)) } }));
  };
  const patchNode = (id: string, patch: Partial<WbsNode>, record = true) =>
    setWbs((w) => ({ ...w, nodes: w.nodes.map((x) => (x.id === id ? { ...x, ...patch } : x)) }), record);

  const addSide = (parentId: string) => {
    const boxes = nodeBoxes();
    const parent = boxes.get(parentId);
    const siblings = wbs.nodes.filter((n) => n.kind === "side" && n.parentId === parentId);
    const lowest = Math.max(parent ? parent.y + parent.h : 0, ...siblings.map((s) => (boxes.get(s.id)?.y ?? s.y) + (boxes.get(s.id)?.h ?? 48)));
    const parentNode = wbs.nodes.find((n) => n.id === parentId);
    const node = newNode({
      kind: "side",
      parentId,
      x: (parent?.x ?? 40) + 24,
      y: lowest + 16,
      color: parentNode?.color ?? "default",
    });
    setWbs((w) => ({ ...w, nodes: [...w.nodes, node], height: Math.max(w.height, node.y + 300) }));
    setSel(new Set([node.id]));
    requestAnimationFrame(() => viewport.current?.querySelector<HTMLTextAreaElement>(`[data-node-id="${node.id}"] textarea`)?.focus());
  };

  const deleteNode = async (id: string) => {
    if (id === ROOT_ID) {
      setWbs((w) => ({ ...w, root: { ...w.root, visible: false }, links: w.links.filter((l) => l.from !== ROOT_ID && l.to !== ROOT_ID) }));
      return;
    }
    const kids = descendants(wbs.nodes, id);
    const n = wbs.nodes.find((x) => x.id === id);
    if (kids.size) {
      const ok = await confirm({
        title: "Delete this box and its side jobs?",
        description: `${kids.size} nested side job${kids.size === 1 ? "" : "s"} will be deleted too.${n?.kind === "task" ? " The main task itself stays in the Tasks list." : ""}`,
        confirmLabel: "Delete",
        destructive: true,
      });
      if (!ok) return;
    }
    const gone = new Set([id, ...kids]);
    setWbs((w) => ({ ...w, nodes: w.nodes.filter((x) => !gone.has(x.id)), links: w.links.filter((l) => !gone.has(l.from) && !gone.has(l.to)) }));
    setSel((s) => new Set([...s].filter((x) => !gone.has(x))));
  };

  const unlinkedTasks = state.tasks.filter((t) => !wbs.nodes.some((n) => n.kind === "task" && n.taskId === t.id));
  const freeSpot = (i = 0) => {
    const mains = wbs.nodes.filter((n) => n.kind !== "side");
    const maxX = mains.length ? Math.max(...mains.map((n) => n.x)) : -BOX_W;
    return { x: maxX + BOX_W + COL_GAP + i * (BOX_W + COL_GAP), y: wbs.root.visible ? 200 : 40 };
  };
  const addTaskBox = (taskIds: string[]) => {
    const nodes = taskIds.map((taskId, i) => newNode({ kind: "task", taskId, ...freeSpot(i) }));
    setWbs((w) => ({ ...w, nodes: [...w.nodes, ...nodes], width: Math.max(w.width, Math.max(...nodes.map((n) => n.x)) + 400) }));
    setSel(new Set(nodes.map((n) => n.id)));
  };
  const addCategory = () => {
    const node = newNode({ kind: "category", title: "", ...freeSpot() });
    setWbs((w) => ({ ...w, nodes: [...w.nodes, node], width: Math.max(w.width, node.x + 400) }));
    setSel(new Set([node.id]));
    requestAnimationFrame(() => viewport.current?.querySelector<HTMLTextAreaElement>(`[data-node-id="${node.id}"] textarea`)?.focus());
  };

  const styleSelected = (patch: { shape?: Shape; color?: string }) => {
    setWbs((w) => ({
      ...w,
      root: sel.has(ROOT_ID) ? { ...w.root, ...patch } : w.root,
      nodes: w.nodes.map((n) => (sel.has(n.id) ? { ...n, ...patch } : n)),
    }));
  };

  const contentBounds = () => {
    const boxes = [...nodeBoxes().values()];
    if (!boxes.length) return { x: 0, y: 0, w: 400, h: 300 };
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  };
  const center = (z = zoom) => {
    const v = viewport.current;
    if (!v) return;
    const b = contentBounds();
    v.scrollTo({ left: (b.x + b.w / 2) * z - v.clientWidth / 2, top: (b.y + b.h / 2) * z - v.clientHeight / 2, behavior: "smooth" });
  };
  const fit = () => {
    const v = viewport.current;
    if (!v) return;
    const b = contentBounds();
        const z = Math.max(MIN_ZOOM, Math.min(1.2, Math.min((v.clientWidth - 48) / b.w, (v.clientHeight - 48) / b.h)));
    const r = Math.round(z * 100) / 100;
    setWbs((w) => ({ ...w, zoom: r }), false);
    requestAnimationFrame(() => center(r));
  };

  /** Zooms around a point in the viewport (default: its centre) so the content under it stays put. */
  const zoomTo = (z: number, at?: { x: number; y: number }) => {
    const v = viewport.current;
    const next = Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)) * 100) / 100;
    if (!v || next === zoom) return;
    const px = at?.x ?? v.clientWidth / 2;
    const py = at?.y ?? v.clientHeight / 2;
    const cx = (v.scrollLeft + px) / zoom;
    const cy = (v.scrollTop + py) / zoom;
    setWbs((w) => ({ ...w, zoom: next }), false);
    requestAnimationFrame(() => v.scrollTo({ left: cx * next - px, top: cy * next - py }));
  };
  const zoomRef = React.useRef(zoomTo);
  React.useEffect(() => {
    zoomRef.current = zoomTo;
  });
  // Ctrl/⌘ + wheel or a trackpad pinch zooms the canvas instead of the whole page.
  React.useEffect(() => {
    const v = viewport.current;
    if (!v) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
      e.preventDefault();
      const r = v.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002));
      zoomRef.current(Number(v.dataset.zoom) * factor, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    v.addEventListener("wheel", onWheel, { passive: false });
    return () => v.removeEventListener("wheel", onWheel);
  }, []);

  const doArrange = () => {
    const boxes = nodeBoxes();
    const heights = new Map([...boxes].map(([k, v]) => [k, v.h]));
    setWbs(() => arrange(state, heights));
    requestAnimationFrame(() => center());
  };

  const clearAll = async () => {
    const ok = await confirm({
      title: "Clear the whole structure?",
      description: "All boxes, side jobs and connections are removed. Your main tasks are not affected. You can undo this with Ctrl+Z while this view is open.",
      confirmLabel: "Clear structure",
      destructive: true,
    });
    if (ok) {
      setWbs((w) => ({ ...w, nodes: [], links: [] }));
      setSel(new Set());
    }
  };

  const selected = [...sel];
  const first = selected[0] === ROOT_ID ? wbs.root : wbs.nodes.find((n) => n.id === selected[0]);
  const selCount = selected.length;

  return (
    <Panel
      title="Project Structure"
      description="Project → main tasks / categories → side jobs → nested side jobs"
      onFullscreenChange={(fs) => {
        if (fs) {
          prevZoom.current = zoom;
          setTimeout(fit, 60);
        } else setWbs((w) => ({ ...w, zoom: prevZoom.current }), false);
      }}
      actions={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <IconPlus /> Add box <IconChevronDown className="opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 w-72 overflow-y-auto">
              <DropdownMenuItem onSelect={addCategory}>Category box</DropdownMenuItem>
              {!wbs.root.visible && <DropdownMenuItem onSelect={() => setWbs((w) => ({ ...w, root: { ...w.root, visible: true } }))}>Project root box</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-muted-foreground">Task box (linked to a main task)</DropdownMenuLabel>
              {unlinkedTasks.length === 0 && <DropdownMenuItem disabled>Every task already has a box</DropdownMenuItem>}
              {unlinkedTasks.length > 1 && <DropdownMenuItem onSelect={() => addTaskBox(unlinkedTasks.map((t) => t.id))}>All {unlinkedTasks.length} unlinked tasks</DropdownMenuItem>}
              {unlinkedTasks.map((t) => (
                <DropdownMenuItem key={t.id} onSelect={() => addTaskBox([t.id])}>
                  <span className="w-6 text-muted-foreground tabular-nums">{state.tasks.indexOf(t) + 1}</span>
                  <span className="truncate">{t.title || "Untitled"}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {connecting ? (
            <Button size="sm" variant="secondary" onClick={() => (setConnecting(false), setConnectFrom(null))}>
              <IconX /> Cancel connect
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => (setConnecting(true), setConnectFrom(null), setSel(new Set()))}>
              <IconLink /> Connect boxes
            </Button>
          )}
        </>
      }
    >
      {(fs) => (
        <div className={cn("flex flex-col", fs && "h-full")}>
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 md:px-5">
            <Button size="sm" variant="ghost" onClick={doArrange}>
              <IconLayoutDistributeHorizontal /> Arrange
            </Button>
            <Button size="sm" variant="ghost" onClick={() => center()}>
              <IconTarget /> Center
            </Button>
            <Button size="sm" variant="ghost" onClick={fit}>Fit</Button>
            <div className="mx-1 h-5 w-px bg-border" />
            <Button size="icon-sm" variant="ghost" onClick={undo} disabled={!past.current.length} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)">
              <IconArrowBackUp />
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={redo} disabled={!future.current.length} aria-label="Redo (Ctrl+Y)" title="Redo (Ctrl+Y)">
              <IconArrowForwardUp />
            </Button>
            <ZoomControls zoom={zoom} min={MIN_ZOOM} max={MAX_ZOOM} onZoom={(z) => zoomTo(z)} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost">
                  <IconDots /> More
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuItem onSelect={() => setWbs((w) => ({ ...w, width: w.width + 600 }))}>Expand workspace right</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setWbs((w) => ({ ...w, height: w.height + 400 }))}>Expand workspace down</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={clearAll}>Clear structure…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground" role="status">
                {connecting
                  ? connectFrom
                    ? "Now click the box to connect to"
                    : "Click the first box to connect"
                  : selCount === 0
                    ? "No boxes selected · Shift-click or drag on empty space to multi-select"
                    : `${selCount} box${selCount === 1 ? "" : "es"} selected`}
              </span>
              <select
                className={cn(selectCls, "h-8 w-32 text-xs")}
                disabled={!selCount}
                value={first?.shape ?? ""}
                onChange={(e) => styleSelected({ shape: e.target.value as Shape })}
                aria-label="Shape of selected boxes"
              >
                {!selCount && <option value="">Shape</option>}
                {SHAPES.map((s) => (
                  <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
                ))}
              </select>
              <ColorPicker disabled={!selCount} value={first?.color ?? "default"} onChange={(color) => styleSelected({ color })} />
            </div>
          </div>

          <div
            ref={viewport}
            data-zoom={zoom}
            className={cn("relative overflow-auto bg-muted/30", fs ? "min-h-0 flex-1" : "h-[640px]")}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <div style={{ width: canvas.width * zoom, height: canvas.height * zoom }}>
              <div style={{ transform: `scale(${zoom})`, transformOrigin: "0 0", width: canvas.width, height: canvas.height }}>
                <WbsCanvas
                  state={state}
                  selection={sel}
                  connecting={connecting}
                  connectFrom={connectFrom}
                  selectedLink={selLink}
                  band={band}
                  onNodePointerDown={onNodePointerDown}
                  onBackgroundPointerDown={onBackgroundPointerDown}
                  onEditTitle={editTitle}
                  onEditNotes={(id, notes) => patchNode(id, { notes }, false)}
                  onLinkClick={(id) => setSelLink(id)}
                  renderLinkEditor={(id, mid) => {
                    const l = wbs.links.find((x) => x.id === id)!;
                    return (
                      <div
                        className="absolute z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border bg-popover p-1.5 shadow-md"
                        style={{ left: mid.x, top: mid.y + 18 }}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <input
                          autoFocus
                          className="h-7 w-40 rounded-md border px-2 text-xs outline-none focus:border-ring"
                          placeholder="Connection label"
                          value={l.label}
                          onChange={(e) => setWbs((w) => ({ ...w, links: w.links.map((x) => (x.id === id ? { ...x, label: e.target.value } : x)) }), false)}
                          onKeyDown={(e) => e.key === "Enter" && setSelLink(null)}
                        />
                        <Button
                          size="xs"
                          variant="destructive"
                          onClick={() => {
                            setWbs((w) => ({ ...w, links: w.links.filter((x) => x.id !== id) }));
                            setSelLink(null);
                          }}
                        >
                          <IconLinkOff /> Remove
                        </Button>
                      </div>
                    );
                  }}
                  renderNodeExtras={(id) => {
                    const n = wbs.nodes.find((x) => x.id === id);
                    const isSel = sel.has(id) && selCount === 1;
                    return (
                      <div
                        className={cn(
                          "absolute -bottom-11 left-1/2 z-20 hidden -translate-x-1/2 items-center gap-0.5 rounded-lg border bg-popover p-0.5 text-foreground shadow-md",
                          isSel && !connecting && "flex"
                        )}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        {id !== ROOT_ID && (
                          <Button size="xs" variant="ghost" onClick={() => addSide(id)} title="Add side job">
                            <IconPlus /> Side job
                          </Button>
                        )}
                        {n && (
                          <>
                            <Button size="icon-xs" variant="ghost" onClick={() => patchNode(id, { notesOpen: !n.notesOpen })} aria-label="Notes" title={n.notesOpen ? "Hide notes" : "Notes"}>
                              <IconNote />
                            </Button>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              onClick={() => (n.image ? patchNode(id, { image: "" }) : ((imageTarget.current = id), imageInput.current?.click()))}
                              aria-label={n.image ? "Remove image" : "Add image"}
                              title={n.image ? "Remove image" : "Add image"}
                            >
                              <IconPhoto />
                            </Button>
                          </>
                        )}
                        <Button size="icon-xs" variant="ghost" className="text-destructive" onClick={() => deleteNode(id)} aria-label="Delete box" title="Delete box">
                          <IconTrash />
                        </Button>
                      </div>
                    );
                  }}
                />
              </div>
            </div>
          </div>
          <input
            ref={imageInput}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              const id = imageTarget.current;
              if (!f || !id) return;
              try {
                patchNode(id, { image: await optimiseImage(f, 900) });
              } catch {
                toast.error("That image could not be loaded.");
              }
            }}
          />
        </div>
      )}
    </Panel>
  );
}

function ColorPicker({ value, onChange, disabled }: { value: string; onChange: (c: string) => void; disabled?: boolean }) {
  const p = paletteOf(value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button size="sm" variant="outline" className="h-8" aria-label="Colour of selected boxes">
          <span className="size-3.5 rounded-full border" style={{ background: p.bg, borderColor: p.border }} />
          {disabled ? "Colour" : p.label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 p-2">
        <div className="grid grid-cols-6 gap-1.5">
          {PALETTE.map((c) => (
            <button
              key={c.key}
              title={c.label}
              aria-label={c.label}
              onClick={() => onChange(c.key)}
              className={cn("size-8 rounded-md border-2 transition-transform hover:scale-110", value === c.key && "ring-2 ring-primary ring-offset-1")}
              style={{ background: c.bg, borderColor: c.border }}
            />
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
