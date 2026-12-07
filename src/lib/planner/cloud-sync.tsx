"use client";

import * as React from "react";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import { usePlanner, useConfirm } from "./store";
import type { PlannerState } from "./types";
import {
  addMember,
  CloudConflict,
  cloudConfigured,
  cloudRevision,
  deleteCloudMedia,
  downloadCloudMedia,
  listMembers,
  loadCloudProject,
  removeMember,
  saveCloudProject,
  sendSignInCode,
  setPassword,
  signInWithPassword,
  sharedWithMe,
  signOut,
  supabase,
  uploadCloudMedia,
  verifySignInCode,
  watchCloudProject,
  type CloudProject,
  type Member,
  type SharedProject,
} from "./cloud";
import { getMedia, referencedMediaIds, setMediaMirror, shrinkStateImages } from "./storage";
import { merge3 } from "./merge";
import { makePreset } from "./presets";

export type CloudStatus = "off" | "connecting" | "syncing" | "synced" | "error";
export type { Member, SharedProject };

type CloudCtx = {
  configured: boolean;
  user: User | null;
  status: CloudStatus;
  error: string;
  lastSynced: string;
  lastEditor: string; // email of whoever saved the open project last
  /** Owner id of the cloud project open in this browser (your own id for your own project). */
  project: string | null;
  isOwnProject: boolean;
  shared: SharedProject[];
  pendingJoin: string | null;
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  setPassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
  refreshShared: () => Promise<void>;
  openProject: (project: string) => Promise<void>;
  listMembers: () => Promise<Member[]>;
  invite: (email: string) => Promise<void>;
  removeMember: (email: string) => Promise<void>;
  leave: (project: string) => Promise<void>;
  inviteLink: () => string;
};

const CloudContext = React.createContext<CloudCtx | null>(null);
export const useCloud = () => React.useContext(CloudContext)!;

const SYNC_KEY = "project-planner:cloud-sync";
const ACTIVE_KEY = "project-planner:cloud-project";
const JOIN_KEY = "project-planner:join";
/** What this browser's copy was last in step with. `owner` is the signed-in user, `project` the project's owner id. */
type SyncMark = { owner: string; project?: string; rev?: number; hash: string };
type Base = { project: string; rev: number; state: PlannerState; hash: string };

function hash(state: PlannerState) {
  const s = JSON.stringify(state);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${(h >>> 0).toString(36)}`;
}
const readJSON = <T,>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
};
const readMark = () => readJSON<SyncMark>(SYNC_KEY);
const writeMark = (m: SyncMark) => localStorage.setItem(SYNC_KEY, JSON.stringify(m));
const msg = (e: unknown) => (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e));
const POLL_MS = 20000;

const STARTER_NAME = makePreset("garage-16").settings.name;
/** True for the starter project nobody has worked on yet (what a new account or a fresh browser gets). */
function isUntouchedStarter(s: PlannerState) {
  return s.settings.name === STARTER_NAME && s.tasks.every((t) => !Number(t.actual) && !Number(t.progress) && t.status === "Not Started");
}

async function uploadAllMedia(p: string, s: PlannerState) {
  for (const id of referencedMediaIds(s)) {
    const m = await getMedia(id);
    if (m) await uploadCloudMedia(p, m);
  }
}

export function CloudProvider({ children }: { children: React.ReactNode }) {
  const { state, replace, hydrated } = usePlanner();
  const confirm = useConfirm();
  const [user, setUser] = React.useState<User | null>(null);
  const [status, setStatus] = React.useState<CloudStatus>(cloudConfigured ? "connecting" : "off");
  const [error, setError] = React.useState("");
  const [lastSynced, setLastSynced] = React.useState("");
  const [lastEditor, setLastEditor] = React.useState("");
  const [project, setProject] = React.useState<string | null>(null);
  const [shared, setShared] = React.useState<SharedProject[]>([]);
  const [pendingJoin, setPendingJoin] = React.useState<string | null>(null);
  const [readyFor, setReadyFor] = React.useState<string | null>(null); // user whose first reconcile finished
  const ready = !!user && readyFor === user.id;

  const stateRef = React.useRef(state);
  React.useEffect(() => {
    stateRef.current = state;
  });
  const userRef = React.useRef<User | null>(null);
  const projectRef = React.useRef<string | null>(null);
  const baseRef = React.useRef<Base | null>(null);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());

  /** Run cloud work one step at a time so saves and incoming changes never overlap. */
  const enqueue = React.useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const p = queue.current.then(fn, fn);
    queue.current = p.catch(() => {});
    return p;
  }, []);

  const setLocal = React.useCallback(
    (s: PlannerState) => {
      stateRef.current = s;
      replace(s);
    },
    [replace]
  );

  const adopt = React.useCallback((u: User, p: string, cloud: CloudProject) => {
    const h = hash(cloud.state);
    baseRef.current = { project: p, rev: cloud.rev, state: cloud.state, hash: h };
    writeMark({ owner: u.id, project: p, rev: cloud.rev, hash: h });
    setLastSynced(cloud.updatedAt);
    setLastEditor(cloud.updatedByEmail ?? "");
  }, []);

  const setActive = React.useCallback((u: User, p: string) => {
    projectRef.current = p;
    setProject(p);
    localStorage.setItem(ACTIVE_KEY, JSON.stringify({ user: u.id, project: p }));
    // remember it on the account too, so it opens again after signing out or on another device
    const sb = supabase();
    if (sb && u.user_metadata?.planner_project !== p) {
      sb.auth.updateUser({ data: { planner_project: p } }).then(({ data }) => {
        if (data.user && userRef.current?.id === data.user.id) userRef.current = data.user;
      }, () => {});
    }
  }, []);

  // pick up ?join=<project> from an invite link
  React.useEffect(() => {
    const url = new URL(window.location.href);
    const join = url.searchParams.get("join");
    if (join) {
      localStorage.setItem(JOIN_KEY, join);
      url.searchParams.delete("join");
      window.history.replaceState(null, "", url.toString());
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once on mount
    setPendingJoin(localStorage.getItem(JOIN_KEY));
  }, []);

  // auth session
  React.useEffect(() => {
    const sb = supabase();
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      if (!data.session) setStatus("off");
    });
    const { data } = sb.auth.onAuthStateChange((_e, session) => setUser((u) => (u?.id === session?.user.id ? u : session?.user ?? null)));
    return () => data.subscription.unsubscribe();
  }, []);
  React.useEffect(() => {
    userRef.current = user;
  }, [user]);

  // mirror media to Supabase Storage, in the open project's folder
  React.useEffect(() => {
    if (!user) {
      setMediaMirror(null);
      return;
    }
    const folder = () => projectRef.current ?? user.id;
    setMediaMirror({
      upload: (m) => uploadCloudMedia(folder(), m),
      download: (id) => downloadCloudMedia(folder(), id),
      remove: (id) => deleteCloudMedia(folder(), id),
      onError: (e) => toast.error(`A media file could not be uploaded to the cloud: ${msg(e)}`),
    });
    return () => setMediaMirror(null);
  }, [user]);

  /** Save this browser's copy; on a clash, merge in the other person's changes and try again. */
  const pushNow = React.useCallback(
    async (withMedia = false) => {
      const u = userRef.current;
      const p = projectRef.current;
      if (!u || !p) return;
      setStatus("syncing");
      try {
        if (withMedia) await uploadAllMedia(p, stateRef.current);
        const smaller = await shrinkStateImages(stateRef.current);
        if (smaller) setLocal(smaller);
        for (let attempt = 0; ; attempt++) {
          const s = stateRef.current;
          const base = baseRef.current?.project === p ? baseRef.current : null;
          if (base && base.hash === hash(s)) break; // nothing new to save
          try {
            adopt(u, p, await saveCloudProject(p, s, base?.rev ?? null));
            break;
          } catch (e) {
            if (!(e instanceof CloudConflict) || attempt >= 3) throw e;
            const remote = await loadCloudProject(p);
            if (!remote) throw new Error("This project is no longer shared with you.");
            const merged = base ? merge3(base.state, stateRef.current, remote.state) : stateRef.current;
            adopt(u, p, remote);
            setLocal(merged);
          }
        }
        setStatus("synced");
        setError("");
      } catch (e) {
        setStatus("error");
        setError(msg(e));
      }
    },
    [adopt, setLocal]
  );

  const openOwnProject = React.useCallback(
    async (u: User) => {
      let own = await loadCloudProject(u.id);
      if (!own) own = await saveCloudProject(u.id, makePreset("garage-16"), null);
      setActive(u, u.id);
      adopt(u, u.id, own);
      setLocal(own.state);
    },
    [adopt, setActive, setLocal]
  );

  /** Fetch the other people's latest save and fold it into this browser's copy. */
  const pull = React.useCallback(async () => {
    const u = userRef.current;
    const p = projectRef.current;
    const base = baseRef.current;
    if (!u || !p || !base || base.project !== p) return;
    let remote: CloudProject | null;
    try {
      remote = await loadCloudProject(p);
    } catch {
      return; // offline; try again later
    }
    if (projectRef.current !== p) return;
    if (!remote) {
      toast.error("This project is no longer shared with you. Opening your own project.");
      await openOwnProject(u).catch((e) => toast.error(msg(e)));
      return;
    }
    if (remote.rev <= base.rev) return;
    const local = stateRef.current;
    const next = hash(local) === base.hash ? remote.state : merge3(base.state, local, remote.state);
    adopt(u, p, remote);
    setLocal(next);
    setStatus("synced");
    if (remote.updatedBy && remote.updatedBy !== u.id) {
      toast(`Updated with changes from ${remote.updatedByEmail || "a collaborator"}`, { id: "planner-remote-change", duration: 2500 });
    }
  }, [adopt, openOwnProject, setLocal]);

  const refreshShared = React.useCallback(async () => {
    if (!userRef.current) return;
    try {
      setShared(await sharedWithMe());
    } catch {
      /* sharing not set up yet */
    }
  }, []);

  const switchTo = React.useCallback(
    async (u: User, target: string) => {
      if (projectRef.current === target) return;
      await pushNow(); // keep nothing unsaved behind
      if (target === u.id) return openOwnProject(u);
      const remote = await loadCloudProject(target);
      if (!remote) throw new Error(`This project hasn’t been shared with ${u.email}. Ask the owner to invite this email address.`);
      setActive(u, target);
      adopt(u, target, remote);
      setLocal(remote.state);
    },
    [adopt, openOwnProject, pushNow, setActive, setLocal]
  );

  // first reconcile after sign-in / page load
  React.useEffect(() => {
    if (!user || !hydrated) return;
    let cancelled = false;
    enqueue(async () => {
      setStatus("syncing");
      const saved = readJSON<{ user: string; project: string }>(ACTIVE_KEY);
      const remembered = typeof user.user_metadata?.planner_project === "string" ? (user.user_metadata.planner_project as string) : null;
      let p = saved?.user === user.id ? saved.project : remembered ?? user.id;
      let cloud: CloudProject | null;
      try {
        cloud = await loadCloudProject(p);
        if (!cloud && p !== user.id) {
          toast.error("A project that was shared with you is no longer available. Opening your own project.");
          p = user.id;
          cloud = await loadCloudProject(p);
        }
      } catch (e) {
        if (!cancelled) {
          setStatus("error");
          setError(msg(e));
        }
        return;
      }
      if (cancelled) return;
      setActive(user, p);
      const local = stateRef.current;
      const mark = readMark();
      const sameProject = !!mark && mark.owner === user.id && (mark.project ?? user.id) === p;
      const localChanged = (!sameProject || mark!.hash !== hash(local)) && !isUntouchedStarter(local);
      if (!cloud) {
        baseRef.current = null;
        await pushNow(true);
      } else if (sameProject && mark!.rev === cloud.rev) {
        adopt(user, p, cloud);
        if (localChanged) await pushNow();
        else setStatus("synced");
      } else if (!localChanged) {
        adopt(user, p, cloud);
        setLocal(cloud.state);
        setStatus("synced");
      } else {
        const keepCloud = await confirm({
          title: "Which project should you keep?",
          description: (
            <div className="space-y-2">
              <p>
                Your account has “{cloud.state.settings.name}” saved {new Date(cloud.updatedAt).toLocaleString()}. This browser has “{local.settings.name}” with changes that are not in your account.
              </p>
              <p className="text-xs">The one you don’t keep is replaced. Download a backup first if you need both.</p>
            </div>
          ),
          confirmLabel: "Open the account copy",
          cancelLabel: "Keep this browser’s copy",
        });
        if (cancelled) return;
        adopt(user, p, cloud);
        if (keepCloud) {
          setLocal(cloud.state);
          setStatus("synced");
        } else {
          baseRef.current = { ...baseRef.current!, hash: "" }; // force a save of this browser's copy over it
          await pushNow(true);
        }
      }
      if (cancelled) return;
      setReadyFor(user.id);

      const join = localStorage.getItem(JOIN_KEY);
      if (join) {
        localStorage.removeItem(JOIN_KEY);
        setPendingJoin(null);
        if (join !== p) {
          try {
            await switchTo(user, join);
            toast.success(`Opened “${stateRef.current.settings.name || "shared project"}”. You’re editing it together.`);
          } catch (e) {
            toast.error(msg(e), { duration: 10000 });
          }
        }
      }
      // Signed in to your own blank starter while someone has shared a project with you: open theirs.
      if (!join && projectRef.current === user.id && isUntouchedStarter(stateRef.current)) {
        try {
          const list = await sharedWithMe();
          if (list.length && !cancelled) {
            await switchTo(user, list[0].owner);
            toast.success(`Opened “${list[0].name || "shared project"}”, shared by ${list[0].ownerEmail}.`);
          }
        } catch {
          /* stay on your own project */
        }
      }
      await refreshShared();
    });
    return () => {
      cancelled = true;
    };
  }, [user, hydrated, confirm, enqueue, adopt, pushNow, setActive, setLocal, switchTo, refreshShared]);

  // autosave to the cloud after edits
  React.useEffect(() => {
    if (!user || !ready) return;
    const base = baseRef.current;
    if (base && base.project === projectRef.current && base.hash === hash(state)) return;
    const t = window.setTimeout(() => enqueue(() => pushNow()), 1500);
    return () => window.clearTimeout(t);
  }, [state, user, ready, enqueue, pushNow]);

  // live updates: realtime, plus a light poll and a check when the tab comes back
  React.useEffect(() => {
    if (!user || !ready || !project) return;
    const check = (rev?: number) => {
      const base = baseRef.current;
      if (rev != null && base && base.project === project && rev <= base.rev) return;
      enqueue(pull);
    };
    const stop = watchCloudProject(project, (rev) => check(rev));
    const poll = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      cloudRevision(project)
        .then((rev) => (rev == null ? check() : check(rev)))
        .catch(() => {});
    }, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      stop();
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [user, ready, project, enqueue, pull]);

  const requireUser = () => {
    const u = userRef.current;
    if (!u) throw new Error("Sign in first.");
    return u;
  };

  const value: CloudCtx = {
    configured: cloudConfigured,
    user,
    status,
    error,
    lastSynced,
    lastEditor,
    project,
    isOwnProject: !!user && project === user.id,
    shared,
    pendingJoin,
    sendCode: sendSignInCode,
    verifyCode: verifySignInCode,
    signInWithPassword,
    setPassword,
    signOut: async () => {
      await enqueue(() => pushNow());
      await signOut();
      setUser(null);
      setStatus("off");
      setReadyFor(null);
      setProject(null);
      setShared([]);
      projectRef.current = null;
      baseRef.current = null;
    },
    syncNow: async () => {
      await enqueue(async () => {
        if (baseRef.current) baseRef.current = { ...baseRef.current, hash: "" };
        await pushNow(true);
        await pull();
      });
    },
    refreshShared,
    openProject: (target) => enqueue(() => switchTo(requireUser(), target)),
    listMembers: () => listMembers(requireUser().id),
    invite: (email) => addMember(requireUser().id, email),
    removeMember: (email) => removeMember(requireUser().id, email),
    leave: async (target) => {
      const u = requireUser();
      await removeMember(target, (u.email ?? "").toLowerCase());
      if (projectRef.current === target) await enqueue(() => openOwnProject(u));
      await refreshShared();
    },
    inviteLink: () => `${window.location.origin}/planner?join=${userRef.current?.id ?? ""}`,
  };
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>;
}
