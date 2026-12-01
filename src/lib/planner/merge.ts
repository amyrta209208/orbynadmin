/**
 * Three-way merge used when two people edit the same cloud project at once.
 * `base` is the last version both sides agreed on, `local` has this browser's edits,
 * `remote` has the other person's. Edits to different items (tasks, risks, boxes, …)
 * are both kept; when the same field changed on both sides, this browser's edit wins.
 */

type Json = unknown;
type Obj = Record<string, Json>;

const isObj = (v: Json): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const hasIds = (v: Json): v is Obj[] => Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === "string");

export function equal(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as Json[];
    return a.length === bb.length && a.every((x, i) => equal(x, bb[i]));
  }
  const ka = Object.keys(a as Obj);
  const kb = Object.keys(b as Obj);
  return ka.length === kb.length && ka.every((k) => k in (b as Obj) && equal((a as Obj)[k], (b as Obj)[k]));
}

export function merge3<T>(base: T, local: T, remote: T): T {
  return mergeValue(base, local, remote) as T;
}

function mergeValue(base: Json, local: Json, remote: Json): Json {
  if (equal(local, base)) return remote;
  if (equal(remote, base) || equal(local, remote)) return local;
  // both sides changed it
  if (isObj(local) && isObj(remote)) return mergeObject(isObj(base) ? base : {}, local, remote);
  if (hasIds(local) && hasIds(remote)) return mergeList(hasIds(base) ? base : [], local, remote);
  return local;
}

function mergeObject(base: Obj, local: Obj, remote: Obj): Obj {
  const out: Obj = {};
  for (const k of new Set([...Object.keys(remote), ...Object.keys(local), ...Object.keys(base)])) {
    const inL = k in local;
    const inR = k in remote;
    if (!inL && !inR) continue;
    if (!inL) {
      // removed here; keep only if the other side changed it
      if (!(k in base) || !equal(remote[k], base[k])) out[k] = remote[k];
      continue;
    }
    if (!inR) {
      if (!(k in base) || !equal(local[k], base[k])) out[k] = local[k];
      continue;
    }
    out[k] = mergeValue(base[k], local[k], remote[k]);
  }
  return out;
}

function mergeList(base: Obj[], local: Obj[], remote: Obj[]): Obj[] {
  const byId = (xs: Obj[]) => new Map(xs.map((x) => [x.id as string, x]));
  const B = byId(base);
  const L = byId(local);
  const R = byId(remote);
  const ids = (xs: Obj[]) => xs.map((x) => x.id as string);

  const keep = new Map<string, Obj>();
  for (const id of new Set([...L.keys(), ...R.keys()])) {
    const b = B.get(id);
    const l = L.get(id);
    const r = R.get(id);
    if (l && r) keep.set(id, mergeValue(b, l, r) as Obj);
    else if (l) {
      // missing remotely: new here, or deleted there
      if (!b || !equal(l, b)) keep.set(id, l);
    } else if (r) {
      if (!b || !equal(r, b)) keep.set(id, r);
    }
  }

  // Order: whichever side reordered the shared items wins; the other side's new items slot in after their neighbour.
  const common = (xs: string[]) => xs.filter((id) => B.has(id));
  const localReordered = !equal(common(ids(local)), common(ids(base)).filter((id) => L.has(id)));
  const primary = localReordered ? ids(local) : ids(remote);
  const secondary = localReordered ? ids(remote) : ids(local);
  const order = primary.filter((id) => keep.has(id));
  secondary.forEach((id, i) => {
    if (!keep.has(id) || order.includes(id)) return;
    const prev = secondary.slice(0, i).reverse().find((p) => order.includes(p));
    order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, id);
  });
  return order.map((id) => keep.get(id)!);
}
