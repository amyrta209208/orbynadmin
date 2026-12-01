"use client";

import * as React from "react";
import { toast } from "sonner";
import { IconExternalLink, IconFile, IconFileTypePdf, IconMovie, IconPhoto, IconTrash, IconUpload, IconX } from "@tabler/icons-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import type { Attachment, Resource, ResourceCategory } from "@/lib/planner/types";
import { uid } from "@/lib/planner/presets";
import { deleteMedia, getMedia, putMedia, readFileAsDataURL } from "@/lib/planner/storage";
import { Empty, Field, inputCls } from "./shared";

const TABS: { key: ResourceCategory; label: string; hint: string }[] = [
  { key: "sources", label: "Sources", hint: "Web links with notes. Files cannot be attached to sources." },
  { key: "materials", label: "Materials", hint: "Documents and files: PDF, image and video attachments." },
  { key: "media", label: "Images & Videos", hint: "Pictures, clips and PDFs, with previews." },
];

const okType = (f: File) => f.type === "application/pdf" || f.type.startsWith("image/") || f.type.startsWith("video/") || /\.pdf$/i.test(f.name);
function TypeIcon({ type, className }: { type: string; className?: string }) {
  if (type.startsWith("image/")) return <IconPhoto className={className} />;
  if (type.startsWith("video/")) return <IconMovie className={className} />;
  if (type.includes("pdf")) return <IconFileTypePdf className={className} />;
  return <IconFile className={className} />;
}

export function ResourcesSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { state, update } = usePlanner();
  const confirm = useConfirm();
  const [tab, setTab] = React.useState<ResourceCategory>("sources");
  const list = state.resources[tab];
  const tabRefs = React.useRef<(HTMLButtonElement | null)[]>([]);

  const removeEntry = async (r: Resource) => {
    const ok = await confirm({
      title: "Delete this entry?",
      description: `“${r.title}”${r.attachments.length ? ` and its ${r.attachments.length} attachment${r.attachments.length === 1 ? "" : "s"}` : ""} will be deleted.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    r.attachments.forEach((a) => deleteMedia(a.mediaId).catch(() => {}));
    update((s) => ({ ...s, resources: { ...s.resources, [tab]: s.resources[tab].filter((x) => x.id !== r.id) } }));
  };
  const removeAttachment = (r: Resource, a: Attachment) => {
    deleteMedia(a.mediaId).catch(() => {});
    update((s) => ({
      ...s,
      resources: { ...s.resources, [tab]: s.resources[tab].map((x) => (x.id === r.id ? { ...x, attachments: x.attachments.filter((y) => y.id !== a.id) } : x)) },
    }));
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle>Resources</SheetTitle>
          <SheetDescription>Sources, materials and media for this project. Press Escape to close.</SheetDescription>
        </SheetHeader>
        <div
          role="tablist"
          aria-label="Resource categories"
          className="grid grid-cols-3 gap-1 border-b p-2"
          onKeyDown={(e) => {
            const i = TABS.findIndex((t) => t.key === tab);
            const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!d) return;
            const n = (i + d + TABS.length) % TABS.length;
            setTab(TABS[n].key);
            tabRefs.current[n]?.focus();
          }}
        >
          {TABS.map((t, i) => (
            <button
              key={t.key}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              role="tab"
              aria-selected={tab === t.key}
              tabIndex={tab === t.key ? 0 : -1}
              onClick={() => setTab(t.key)}
              className={cn("flex h-9 items-center justify-center gap-1.5 rounded-md px-1 text-[13px] font-medium whitespace-nowrap text-muted-foreground", tab === t.key && "bg-muted text-foreground")}
            >
              {t.label}
              <span className="rounded-full bg-background px-1.5 text-[11px] tabular-nums ring-1 ring-border">{state.resources[t.key].length}</span>
            </button>
          ))}
        </div>
        <div role="tabpanel" className="flex-1 space-y-4 overflow-y-auto p-5">
          <p className="text-xs text-muted-foreground">{TABS.find((t) => t.key === tab)!.hint}</p>
          <NewEntry key={tab} category={tab} onAdd={(r) => update((s) => ({ ...s, resources: { ...s.resources, [tab]: [r, ...s.resources[tab]] } }))} />
          {list.length === 0 ? (
            <Empty title={`No ${TABS.find((t) => t.key === tab)!.label.toLowerCase()} yet`} />
          ) : (
            <ul className="space-y-2.5">
              {list.map((r) => (
                <li key={r.id} className="rounded-xl border p-3.5">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{r.title}</p>
                      {r.note && <p className="mt-0.5 text-sm whitespace-pre-wrap text-muted-foreground">{r.note}</p>}
                      {r.url && (
                        <a href={r.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
                          <IconExternalLink className="size-3.5" /> Open source link
                        </a>
                      )}
                    </div>
                    <Button size="icon-sm" variant="ghost" className="text-destructive" onClick={() => removeEntry(r)} aria-label="Delete entry">
                      <IconTrash />
                    </Button>
                  </div>
                  {r.attachments.length > 0 && (
                    <ul className="mt-3 grid gap-2">
                      {r.attachments.map((a) => (
                        <AttachmentView key={a.id} a={a} onRemove={() => removeAttachment(r, a)} />
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function AttachmentView({ a, onRemove }: { a: Attachment; onRemove: () => void }) {
  const [url, setUrl] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    let alive = true;
    getMedia(a.mediaId)
      .then((m) => alive && setUrl(m?.dataUrl ?? null))
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
    };
  }, [a.mediaId]);
  const openFile = async () => {
    if (!url) return;
    const blob = await (await fetch(url)).blob();
    window.open(URL.createObjectURL(blob), "_blank", "noopener");
  };
  return (
    <li className="overflow-hidden rounded-lg border bg-muted/30">
      {url && a.type.startsWith("image/") && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={a.name} className="h-32 w-full object-cover" />
      )}
      {url && a.type.startsWith("video/") && <video src={url} controls className="h-32 w-full bg-black" />}
      <div className="flex items-center gap-2 px-2.5 py-2 text-xs">
        <TypeIcon type={a.type} className="size-4 shrink-0 text-muted-foreground" />
        <button className="min-w-0 flex-1 truncate text-left font-medium hover:underline disabled:no-underline" onClick={openFile} disabled={!url} title={url ? "Open" : undefined}>
          {a.name}
        </button>
        {url === null && <span className="shrink-0 text-amber-600" title="This file was not included in the imported data">Not in this browser</span>}
        <button onClick={onRemove} className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive" aria-label={`Remove ${a.name}`}>
          <IconX className="size-3.5" />
        </button>
      </div>
    </li>
  );
}

function NewEntry({ category, onAdd }: { category: ResourceCategory; onAdd: (r: Resource) => void }) {
  const [title, setTitle] = React.useState("");
  const [note, setNote] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [pending, setPending] = React.useState<File[]>([]);
  const [over, setOver] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const isSource = category === "sources";
  const urlOk = /^https?:\/\/[^\s.]+\.[^\s]+/i.test(url.trim());

  const addFiles = (fs: File[]) => {
    const good = fs.filter(okType);
    if (good.length < fs.length) toast.error("Only PDF, image and video files can be attached.");
    setPending((p) => [...p, ...good]);
  };

  const save = async () => {
    if (!title.trim()) return toast.error("A title is required.");
    if (isSource && !urlOk) return toast.error("Enter a web address starting with http:// or https://");
    setBusy(true);
    try {
      const attachments: Attachment[] = [];
      for (const f of pending) {
        const mediaId = uid("media");
        await putMedia({ id: mediaId, name: f.name, type: f.type || "application/pdf", dataUrl: await readFileAsDataURL(f) });
        attachments.push({ id: uid("att"), mediaId, name: f.name, type: f.type || "application/pdf" });
      }
      onAdd({ id: uid(category), title: title.trim(), note, ...(isSource ? { url: url.trim() } : {}), attachments, createdAt: Date.now() });
      setTitle("");
      setNote("");
      setUrl("");
      setPending([]);
    } catch (e) {
      toast.error(`Saving attachments failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3 rounded-xl border bg-muted/30 p-4" onSubmit={(e) => (e.preventDefault(), save())}>
      <Field label="Title">
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} required />
      </Field>
      {isSource && (
        <Field label="Web address" hint={url && !urlOk ? "Must start with http:// or https://" : undefined}>
          <input className={inputCls} type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} required />
        </Field>
      )}
      <Field label="Notes">
        <textarea className={cn(inputCls, "h-auto py-2")} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {!isSource && (
        <>
          <div
            tabIndex={0}
            role="button"
            aria-label="Drop files here, click to choose, or paste with Ctrl+V"
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => (e.preventDefault(), setOver(false), addFiles(Array.from(e.dataTransfer.files)))}
            onPaste={(e) => {
              const fs = Array.from(e.clipboardData.files);
              if (fs.length) {
                e.preventDefault();
                addFiles(fs);
              }
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed bg-background px-4 py-5 text-center text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
              over && "border-primary bg-primary/5"
            )}
          >
            <IconUpload className="size-5" />
            <span>
              <b className="text-foreground">Choose files</b>, drag and drop, or click here and paste (Ctrl+V)
            </span>
            <span>PDF, images and videos · multiple files allowed</span>
          </div>
          <input ref={fileRef} type="file" multiple accept="application/pdf,image/*,video/*" hidden onChange={(e) => (addFiles(Array.from(e.target.files ?? [])), (e.target.value = ""))} />
          {pending.length > 0 && (
            <ul className="space-y-1">
              {pending.map((f, i) => (
                <li key={i} className="flex items-center gap-2 rounded-md bg-background px-2.5 py-1.5 text-xs">
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="text-muted-foreground">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                  <button type="button" onClick={() => setPending((p) => p.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`} className="text-muted-foreground hover:text-destructive">
                    <IconX className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Add entry"}
      </Button>
    </form>
  );
}
