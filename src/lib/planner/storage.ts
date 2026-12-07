import type { MediaRecord, PlannerState } from "./types";
import { SCHEMA_VERSION } from "./types";
import { migrate } from "./migrate";

export const STORAGE_KEY = "project-planner:v2";
const DB_NAME = "project-planner-media";
const STORE = "media";

// ---------- compact state: localStorage ----------
export function loadState(): PlannerState | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return migrate(JSON.parse(raw)).state;
  } catch {
    return null;
  }
}

export function saveState(state: PlannerState) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ---------- large binaries: IndexedDB ----------
let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const r = fn(t.objectStore(STORE));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      })
  );
}

/** Optional mirror (Supabase Storage) so media follows the signed-in user across devices. */
export type MediaMirror = {
  upload: (m: MediaRecord) => Promise<void>;
  download: (id: string) => Promise<MediaRecord | null>;
  remove: (id: string) => Promise<void>;
  onError: (e: unknown) => void;
};
let mirror: MediaMirror | null = null;
export const setMediaMirror = (m: MediaMirror | null) => {
  mirror = m;
};

const putLocal = (m: MediaRecord) => tx("readwrite", (s) => s.put(m));
export const putMedia = async (m: MediaRecord) => {
  await putLocal(m);
  mirror?.upload(m).catch((e) => mirror?.onError(e));
};
export const getMedia = async (id: string): Promise<MediaRecord | undefined> => {
  const local = await tx<MediaRecord | undefined>("readonly", (s) => s.get(id)).catch(() => undefined);
  if (local || !mirror) return local;
  const remote = await mirror.download(id).catch(() => null);
  if (remote) await putLocal(remote).catch(() => {});
  return remote ?? undefined;
};
export const deleteMedia = async (id: string) => {
  await tx("readwrite", (s) => s.delete(id));
  mirror?.remove(id).catch(() => {});
};
export const hasLocalMedia = (id: string) => tx<MediaRecord | undefined>("readonly", (s) => s.get(id)).then(Boolean, () => false);
export const allMedia = () => tx<MediaRecord[]>("readonly", (s) => s.getAll());
export const clearMedia = () => tx("readwrite", (s) => s.clear());

export function readFileAsDataURL(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Downscale large images so they stay light in local storage while keeping good quality. */
export async function optimiseImage(file: Blob, maxSide = 1600): Promise<string> {
  const src = await readFileAsDataURL(file);
  if (file.type === "image/gif" || file.type === "image/svg+xml") return src;
  const img = new Image();
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = rej;
    img.src = src;
  });
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (scale === 1 && file.size < 400_000) return src;
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return canvasToDataUrl(c, file.type === "image/png");
}

const MAX_INLINE = 300_000;

/** PNG only while it stays small; otherwise JPEG on white, so pictures don't bloat the project. */
function canvasToDataUrl(c: HTMLCanvasElement, preferPng: boolean) {
  if (preferPng) {
    const png = c.toDataURL("image/png");
    if (png.length <= MAX_INLINE) return png;
  }
  const out = document.createElement("canvas");
  out.width = c.width;
  out.height = c.height;
  const g = out.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(c, 0, 0);
  return out.toDataURL("image/jpeg", 0.85);
}

async function shrinkDataUrl(src: string, maxSide = 1600): Promise<string> {
  const img = new Image();
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = rej;
    img.src = src;
  });
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const out = canvasToDataUrl(c, false);
  return out.length < src.length ? out : src;
}

/**
 * Recompress oversized inline pictures (report images, cost and structure pictures).
 * Returns a new state when anything shrank, otherwise null. Big PNGs made the shared
 * project too large to save to the cloud or this browser.
 */
export async function shrinkStateImages(state: PlannerState): Promise<PlannerState | null> {
  if (typeof document === "undefined") return null;
  const big = (v: string) => v.startsWith("data:image/") && !v.startsWith("data:image/gif") && !v.startsWith("data:image/svg") && v.length > MAX_INLINE;
  const cache = new Map<string, string>();
  const shrink = async (v: string) => {
    if (!big(v)) return v;
    if (!cache.has(v)) cache.set(v, await shrinkDataUrl(v).catch(() => v));
    return cache.get(v)!;
  };
  let changed = false;
  const reports = await Promise.all(
    state.reports.map(async (r) => {
      const srcs = [...r.content.matchAll(/src="(data:image\/[^"]+)"/g)].map((m) => m[1]).filter(big);
      if (!srcs.length) return r;
      let content = r.content;
      for (const s of srcs) {
        const out = await shrink(s);
        if (out !== s) content = content.split(s).join(out);
      }
      if (content === r.content) return r;
      changed = true;
      return { ...r, content };
    })
  );
  const costItems = await Promise.all(
    state.costItems.map(async (c) => {
      const image = await shrink(c.image);
      if (image === c.image) return c;
      changed = true;
      return { ...c, image };
    })
  );
  return changed ? { ...state, reports, costItems } : null;
}

/** Every media id referenced by the project (resources + report audio/video). */
export function referencedMediaIds(state: PlannerState): string[] {
  const ids = new Set<string>();
  Object.values(state.resources).forEach((list) => list.forEach((r) => r.attachments.forEach((a) => ids.add(a.mediaId))));
  state.reports.forEach((r) => {
    for (const m of r.content.matchAll(/data-media-id="([^"]+)"/g)) ids.add(m[1]);
  });
  return [...ids];
}

// ---------- backup files ----------
export const BACKUP_FORMAT = "Project Planner Backup";

export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  schema: number;
  exportedAt: string;
  state: PlannerState;
  media: MediaRecord[];
};

export async function buildBackup(state: PlannerState): Promise<BackupFile> {
  const ids = referencedMediaIds(state);
  const media = (await Promise.all(ids.map((id) => getMedia(id).catch(() => undefined)))).filter(Boolean) as MediaRecord[];
  return { format: BACKUP_FORMAT, schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), state, media };
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFileName(s: string) {
  return (s || "project").replace(/[^\p{L}\p{N}_ -]+/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "project";
}
