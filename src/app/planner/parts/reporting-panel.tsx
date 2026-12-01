"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  IconAlignCenter,
  IconAlignLeft,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBold,
  IconDeviceFloppy,
  IconFileWord,
  IconGripVertical,
  IconIndentDecrease,
  IconIndentIncrease,
  IconItalic,
  IconList,
  IconListNumbers,
  IconMicrophone,
  IconMovie,
  IconPhoto,
  IconPlus,
  IconTextDecrease,
  IconTextIncrease,
  IconTrash,
  IconUnderline,
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import type { Report } from "@/lib/planner/types";
import { uid } from "@/lib/planner/presets";
import { download, getMedia, optimiseImage, putMedia, readFileAsDataURL, safeFileName } from "@/lib/planner/storage";
import { mediaFigureHtml, wordDocument } from "@/lib/planner/exports";
import { sanitizeHtml } from "@/lib/planner/migrate";
import { Empty, Panel, ZoomControls } from "./shared";

const snippet = (html: string) =>
  html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, 90);

/** Serialises editor HTML for storage: media src are dropped (kept in IndexedDB by id). */
function serialize(root: HTMLElement) {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("figure[data-media-id] video, figure[data-media-id] audio").forEach((m) => m.removeAttribute("src"));
  clone.querySelectorAll("figure[data-media-id] .media-missing").forEach((m) => m.remove());
  clone.querySelectorAll("img[data-selected]").forEach((m) => m.removeAttribute("data-selected"));
  return sanitizeHtml(clone.innerHTML);
}

async function hydrateMedia(root: HTMLElement) {
  const figs = root.querySelectorAll<HTMLElement>("figure[data-media-id]");
  for (const f of figs) {
    const id = f.dataset.mediaId!;
    const player = f.querySelector<HTMLMediaElement>("video,audio");
    const rec = await getMedia(id).catch(() => undefined);
    if (rec && player) player.src = rec.dataUrl;
    else if (!f.querySelector(".media-missing")) {
      const p = document.createElement("p");
      p.className = "media-missing";
      p.textContent = "This media file is not available in this browser. Restore a full backup that includes it.";
      f.appendChild(p);
    }
  }
}

export function ReportingPanel() {
  const { state, update } = usePlanner();
  const confirm = useConfirm();
  const reports = state.reports;
  const active = reports.find((r) => r.id === state.activeReportId) ?? reports[0];
  const [zoom, setZoom] = React.useState(1);
  const [dragId, setDragId] = React.useState<string | null>(null);

  const setActive = (id: string) => update((s) => ({ ...s, activeReportId: id }));
  const patch = React.useCallback(
    (id: string, p: Partial<Report>) => update((s) => ({ ...s, reports: s.reports.map((r) => (r.id === id ? { ...r, ...p, updatedAt: Date.now() } : r)) })),
    [update]
  );
  const create = () => {
    const r: Report = { id: uid("report"), title: "Untitled chapter", content: "<p><br></p>", updatedAt: Date.now() };
    update((s) => ({ ...s, reports: [...s.reports, r], activeReportId: r.id }));
  };
  const remove = async (r: Report) => {
    if (!(await confirm({ title: "Delete this chapter?", description: `“${r.title}” and its content will be deleted.`, confirmLabel: "Delete", destructive: true }))) return;
    update((s) => {
      const rest = s.reports.filter((x) => x.id !== r.id);
      return { ...s, reports: rest, activeReportId: s.activeReportId === r.id ? rest[0]?.id ?? "" : s.activeReportId };
    });
  };
  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    update((s) => {
      const list = [...s.reports];
      const from = list.findIndex((r) => r.id === dragId);
      const to = list.findIndex((r) => r.id === targetId);
      const [m] = list.splice(from, 1);
      list.splice(to, 0, m);
      return { ...s, reports: list };
    });
    setDragId(null);
  };

  return (
    <Panel
      title="Reporting"
      description="Write chapters, then export them as a Reporting PDF or Word document."
      actions={
        <Button size="sm" onClick={create}>
          <IconPlus /> New chapter
        </Button>
      }
    >
      {(fs) => (
        <div className={cn("grid min-h-[640px] md:grid-cols-[260px_minmax(0,1fr)]", fs && "h-full")}>
          <aside className="border-b md:border-r md:border-b-0">
            <ol className="max-h-72 space-y-1 overflow-y-auto p-2 md:max-h-none">
              {reports.map((r, i) => (
                <li
                  key={r.id}
                  draggable
                  onDragStart={() => setDragId(r.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dropOn(r.id)}
                  onDragEnd={() => setDragId(null)}
                  className={cn(
                    "group flex cursor-pointer items-start gap-1.5 rounded-lg px-2 py-2 transition-colors",
                    r.id === active?.id ? "bg-muted" : "hover:bg-muted/50",
                    dragId && dragId !== r.id && "outline-1 outline-dashed outline-transparent hover:outline-primary/50"
                  )}
                  onClick={() => setActive(r.id)}
                >
                  <IconGripVertical className="mt-0.5 size-4 shrink-0 cursor-grab text-muted-foreground/60" aria-label="Drag to reorder" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      <span className="mr-1.5 text-muted-foreground tabular-nums">{i + 1}</span>
                      {r.title || "Untitled"}
                    </p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{snippet(r.content) || "Empty"}</p>
                  </div>
                  <button
                    className="rounded p-1 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus:opacity-100"
                    onClick={(e) => (e.stopPropagation(), remove(r))}
                    aria-label={`Delete ${r.title}`}
                  >
                    <IconTrash className="size-3.5" />
                  </button>
                </li>
              ))}
            </ol>
          </aside>
          <div className="flex min-w-0 flex-col">
            {active ? (
              <Editor key={active.id} report={active} zoom={zoom} setZoom={setZoom} onPatch={(p) => patch(active.id, p)} fullscreen={fs} />
            ) : (
              <div className="p-6">
                <Empty title="No chapters yet">Create a chapter to start writing.</Empty>
              </div>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

function Tb({ title, onClick, children, active }: { title: string; onClick: () => void; children: React.ReactNode; active?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground", active && "bg-muted text-foreground")}
    >
      {children}
    </button>
  );
}
const Sep = () => <span className="mx-1 h-5 w-px shrink-0 bg-border" />;

function Editor({ report, zoom, setZoom, onPatch, fullscreen }: { report: Report; zoom: number; setZoom: (z: number) => void; onPatch: (p: Partial<Report>) => void; fullscreen: boolean }) {
  const ed = React.useRef<HTMLDivElement>(null);
  const page = React.useRef<HTMLDivElement>(null);
  const range = React.useRef<Range | null>(null);
  const timer = React.useRef<number | undefined>(undefined);
  const [img, setImg] = React.useState<HTMLImageElement | null>(null);
  const [, tick] = React.useReducer((x: number) => x + 1, 0);
  const imageFile = React.useRef<HTMLInputElement>(null);
  const audioFile = React.useRef<HTMLInputElement>(null);
  const videoFile = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const el = ed.current!;
    el.innerHTML = report.content || "<p><br></p>";
    hydrateMedia(el);
    try {
      document.execCommand("styleWithCSS", false, "false");
    } catch {}
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- content is loaded once per chapter (component is keyed by id)
  }, []);

  const patchRef = React.useRef(onPatch);
  React.useEffect(() => {
    patchRef.current = onPatch;
  });
  const lastSaved = React.useRef(report.content);
  const flush = React.useCallback(() => {
    window.clearTimeout(timer.current);
    if (!ed.current) return;
    const html = serialize(ed.current);
    if (html === lastSaved.current) return;
    lastSaved.current = html;
    patchRef.current({ content: html });
  }, []);
  const scheduleSave = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 500);
  };
  React.useEffect(() => () => flush(), [flush]);

  const saveRange = () => {
    const s = window.getSelection();
    if (s && s.rangeCount && ed.current?.contains(s.anchorNode)) range.current = s.getRangeAt(0).cloneRange();
  };
  const restoreRange = () => {
    ed.current?.focus();
    const s = window.getSelection();
    if (range.current && s) {
      s.removeAllRanges();
      s.addRange(range.current);
    }
  };
  const exec = (cmd: string, value?: string) => {
    restoreRange();
    document.execCommand(cmd, false, value);
    saveRange();
    scheduleSave();
    tick();
  };
  const insertHtml = (html: string) => {
    restoreRange();
    document.execCommand("insertHTML", false, html);
    saveRange();
    hydrateMedia(ed.current!);
    scheduleSave();
  };
  const fontStep = (d: number) => {
    restoreRange();
    const cur = parseInt(document.queryCommandValue("fontSize") || "3", 10) || 3;
    document.execCommand("fontSize", false, String(Math.max(1, Math.min(7, cur + d))));
    scheduleSave();
  };

  const insertImageFile = async (f: File) => {
    try {
      const src = await optimiseImage(f, 1800);
      insertHtml(`<img src="${src}" alt="" style="width:min(100%, 560px)"><p><br></p>`);
    } catch {
      toast.error("That image could not be inserted.");
    }
  };
  const insertMediaFile = async (f: File) => {
    if (f.size > 150 * 1024 * 1024) return toast.error("Media files over 150 MB are too large to store in the browser.");
    try {
      const rec = { id: uid("media"), name: f.name, type: f.type || "application/octet-stream", dataUrl: await readFileAsDataURL(f) };
      await putMedia(rec);
      insertHtml(mediaFigureHtml(rec, rec.dataUrl));
    } catch (e) {
      toast.error(`Could not store the file: ${e instanceof Error ? e.message : e}`);
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const imgs = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (imgs.length) {
      e.preventDefault();
      saveRange();
      imgs.forEach(insertImageFile);
    }
  };

  // ----- image selection + resize handles (outside the editable flow) -----
  const onClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    setImg(t.tagName === "IMG" ? (t as HTMLImageElement) : null);
  };
  const resizeStart = (e: React.PointerEvent, dir: 1 | -1) => {
    if (!img) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = img.offsetWidth;
    const maxW = ed.current!.clientWidth;
    const move = (ev: PointerEvent) => {
      const w = Math.max(40, Math.min(maxW, startW + ((ev.clientX - startX) / zoom) * dir));
      img.style.width = `${Math.round(w)}px`;
      img.style.height = "auto";
      tick();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      scheduleSave();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const q = (c: string) => {
    try {
      return document.queryCommandState(c);
    } catch {
      return false;
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <input
          className="h-9 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-lg font-semibold outline-none hover:border-input focus:border-ring"
          value={report.title}
          onChange={(e) => onPatch({ title: e.target.value })}
          aria-label="Chapter title"
        />
        <Button size="sm" variant="outline" onClick={() => (flush(), toast.success("Chapter saved"))}>
          <IconDeviceFloppy /> Save
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            flush();
            download(`${safeFileName(report.title)}.doc`, wordDocument(report.title, serialize(ed.current!)), "application/msword");
          }}
        >
          <IconFileWord /> Download Word (.doc)
        </Button>
      </div>
      <div className="flex items-center gap-0.5 overflow-x-auto border-b px-3 py-1.5" role="toolbar" aria-label="Formatting">
        <select
          className="h-8 shrink-0 rounded-md border-0 bg-transparent px-2 text-sm hover:bg-muted"
          onMouseDown={saveRange}
          onChange={(e) => (exec("formatBlock", e.target.value), (e.target.value = ""))}
          defaultValue=""
          aria-label="Text style"
        >
          <option value="" disabled>Style</option>
          <option value="<p>">Normal text</option>
          <option value="<h1>">Title</option>
          <option value="<h2>">Heading</option>
          <option value="<h3>">Subheading</option>
        </select>
        <Sep />
        <Tb title="Bold" onClick={() => exec("bold")} active={q("bold")}><IconBold className="size-4" /></Tb>
        <Tb title="Italic" onClick={() => exec("italic")} active={q("italic")}><IconItalic className="size-4" /></Tb>
        <Tb title="Underline" onClick={() => exec("underline")} active={q("underline")}><IconUnderline className="size-4" /></Tb>
        <Tb title="Decrease text size" onClick={() => fontStep(-1)}><IconTextDecrease className="size-4" /></Tb>
        <Tb title="Increase text size" onClick={() => fontStep(1)}><IconTextIncrease className="size-4" /></Tb>
        <label className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-muted" title="Text colour" onMouseDown={saveRange}>
          <span className="text-sm font-semibold underline decoration-[3px] decoration-indigo-500 underline-offset-2">A</span>
          <input type="color" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => exec("foreColor", e.target.value)} aria-label="Text colour" />
        </label>
        <Sep />
        <Tb title="Bulleted list" onClick={() => exec("insertUnorderedList")}><IconList className="size-4" /></Tb>
        <Tb title="Numbered list" onClick={() => exec("insertOrderedList")}><IconListNumbers className="size-4" /></Tb>
        <Tb title="Align left" onClick={() => exec("justifyLeft")}><IconAlignLeft className="size-4" /></Tb>
        <Tb title="Align centre" onClick={() => exec("justifyCenter")}><IconAlignCenter className="size-4" /></Tb>
        <Tb title="Outdent" onClick={() => exec("outdent")}><IconIndentDecrease className="size-4" /></Tb>
        <Tb title="Indent" onClick={() => exec("indent")}><IconIndentIncrease className="size-4" /></Tb>
        <Sep />
        <Tb title="Undo" onClick={() => exec("undo")}><IconArrowBackUp className="size-4" /></Tb>
        <Tb title="Redo" onClick={() => exec("redo")}><IconArrowForwardUp className="size-4" /></Tb>
        <Sep />
        <Tb title="Insert image" onClick={() => (saveRange(), imageFile.current?.click())}><IconPhoto className="size-4" /></Tb>
        <Tb title="Insert audio" onClick={() => (saveRange(), audioFile.current?.click())}><IconMicrophone className="size-4" /></Tb>
        <Tb title="Insert video" onClick={() => (saveRange(), videoFile.current?.click())}><IconMovie className="size-4" /></Tb>
        <div className="ml-auto shrink-0 pl-2">
          <ZoomControls zoom={zoom} min={0.5} max={2} onZoom={setZoom} />
        </div>
        <input ref={imageFile} type="file" accept="image/*" multiple hidden onChange={(e) => { Array.from(e.target.files ?? []).forEach(insertImageFile); e.target.value = ""; }} />
        <input ref={audioFile} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) insertMediaFile(f); }} />
        <input ref={videoFile} type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) insertMediaFile(f); }} />
      </div>
      <div className={cn("flex-1 overflow-auto bg-muted/40 px-3 py-6 md:px-8", !fullscreen && "max-h-[760px]")}>
        <div ref={page} className="relative mx-auto w-full max-w-[816px] rounded-sm bg-white text-zinc-900 shadow-sm ring-1 ring-black/5" style={{ zoom }}>
          <div
            ref={ed}
            contentEditable
            suppressContentEditableWarning
            className="planner-doc min-h-[900px] px-8 py-10 outline-none md:px-16 md:py-14"
            onInput={() => (scheduleSave(), setImg((i) => (i && !i.isConnected ? null : i)))}
            onKeyUp={() => (saveRange(), tick())}
            onMouseUp={() => (saveRange(), tick())}
            onBlur={() => (saveRange(), flush())}
            onPaste={onPaste}
            onClick={onClick}
            aria-label="Chapter content"
          />
          {img && img.isConnected && (
            <div className="pointer-events-none absolute border-2 border-primary" style={{ left: img.offsetLeft, top: img.offsetTop, width: img.offsetWidth, height: img.offsetHeight }}>
              {([[-1, "left-0 -translate-x-1/2 cursor-nwse-resize -top-1.5"], [1, "right-0 translate-x-1/2 cursor-nesw-resize -top-1.5"], [-1, "left-0 -translate-x-1/2 cursor-nesw-resize -bottom-1.5"], [1, "right-0 translate-x-1/2 cursor-nwse-resize -bottom-1.5"]] as const).map(([dir, cls], i) => (
                <span key={i} className={cn("pointer-events-auto absolute size-3 rounded-sm border-2 border-primary bg-white", cls)} onPointerDown={(e) => resizeStart(e, dir)} />
              ))}
              <span className="pointer-events-auto absolute -top-8 left-0 flex gap-1 rounded-md bg-zinc-900 px-1.5 py-1 text-[11px] text-white">
                {[25, 50, 75, 100].map((p) => (
                  <button key={p} className="rounded px-1 hover:bg-white/20" onMouseDown={(e) => e.preventDefault()} onClick={() => { img.style.width = `${p}%`; img.style.height = "auto"; tick(); scheduleSave(); }}>
                    {p}%
                  </button>
                ))}
                <span className="px-1 opacity-60">{Math.round(img.offsetWidth)}px</span>
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
