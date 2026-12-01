"use client";

import * as React from "react";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import { usePlanner, useConfirm } from "./store";
import type { PlannerState } from "./types";
import {
  cloudConfigured,
  deleteCloudMedia,
  downloadCloudMedia,
  loadCloudProject,
  saveCloudProject,
  sendSignInCode,
  signOut,
  supabase,
  uploadCloudMedia,
  verifySignInCode,
} from "./cloud";
import { getMedia, referencedMediaIds, setMediaMirror } from "./storage";

export type CloudStatus = "off" | "connecting" | "syncing" | "synced" | "error";

type CloudCtx = {
  configured: boolean;
  user: User | null;
  status: CloudStatus;
  error: string;
  lastSynced: string;
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
};

const CloudContext = React.createContext<CloudCtx | null>(null);
export const useCloud = () => React.useContext(CloudContext)!;

const SYNC_KEY = "project-planner:cloud-sync";
type SyncMark = { owner: string; updatedAt: string; hash: string };

function hash(state: PlannerState) {
  const s = JSON.stringify(state);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${(h >>> 0).toString(36)}`;
}
const readMark = (): SyncMark | null => {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) || "null");
  } catch {
    return null;
  }
};
const writeMark = (m: SyncMark) => localStorage.setItem(SYNC_KEY, JSON.stringify(m));
const msg = (e: unknown) => (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e));

export function CloudProvider({ children }: { children: React.ReactNode }) {
  const { state, replace, hydrated } = usePlanner();
  const confirm = useConfirm();
  const [user, setUser] = React.useState<User | null>(null);
  const [status, setStatus] = React.useState<CloudStatus>(cloudConfigured ? "connecting" : "off");
  const [error, setError] = React.useState("");
  const [lastSynced, setLastSynced] = React.useState("");
  const [readyFor, setReadyFor] = React.useState<string | null>(null); // user whose first reconcile finished
  const ready = !!user && readyFor === user.id;
  const stateRef = React.useRef(state);
  React.useEffect(() => {
    stateRef.current = state;
  });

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

  // mirror media to Supabase Storage while signed in
  React.useEffect(() => {
    if (!user) {
      setMediaMirror(null);
      return;
    }
    setMediaMirror({
      upload: (m) => uploadCloudMedia(user, m),
      download: (id) => downloadCloudMedia(user, id),
      remove: (id) => deleteCloudMedia(user, id),
      onError: (e) => toast.error(`A media file could not be uploaded to the cloud: ${msg(e)}`),
    });
    return () => setMediaMirror(null);
  }, [user]);

  const push = React.useCallback(
    async (u: User, s: PlannerState, withMedia = false) => {
      setStatus("syncing");
      try {
        if (withMedia) {
          for (const id of referencedMediaIds(s)) {
            const m = await getMedia(id);
            if (m) await uploadCloudMedia(u, m);
          }
        }
        const updatedAt = await saveCloudProject(u, s);
        writeMark({ owner: u.id, updatedAt, hash: hash(s) });
        setLastSynced(updatedAt);
        setStatus("synced");
        setError("");
      } catch (e) {
        setStatus("error");
        setError(msg(e));
      }
    },
    []
  );

  // first reconcile after sign-in / page load
  React.useEffect(() => {
    if (!user || !hydrated) return;
    let cancelled = false;
    (async () => {
      setStatus("syncing");
      let cloud;
      try {
        cloud = await loadCloudProject(user);
      } catch (e) {
        if (!cancelled) {
          setStatus("error");
          setError(msg(e));
        }
        return;
      }
      if (cancelled) return;
      const local = stateRef.current;
      const mark = readMark();
      const localChanged = !mark || mark.owner !== user.id || mark.hash !== hash(local);
      if (!cloud) {
        await push(user, local, true);
      } else if (mark && mark.owner === user.id && mark.updatedAt === cloud.updatedAt) {
        if (localChanged) await push(user, local);
        else {
          setLastSynced(cloud.updatedAt);
          setStatus("synced");
        }
      } else if (!localChanged) {
        replace(cloud.state);
        writeMark({ owner: user.id, updatedAt: cloud.updatedAt, hash: hash(cloud.state) });
        setLastSynced(cloud.updatedAt);
        setStatus("synced");
      } else {
        const useCloud = await confirm({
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
        if (useCloud) {
          replace(cloud.state);
          writeMark({ owner: user.id, updatedAt: cloud.updatedAt, hash: hash(cloud.state) });
          setLastSynced(cloud.updatedAt);
          setStatus("synced");
        } else await push(user, local, true);
      }
      if (!cancelled) setReadyFor(user.id);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, hydrated, replace, confirm, push]);

  // autosave to the cloud after edits
  React.useEffect(() => {
    if (!user || !ready) return;
    const mark = readMark();
    if (mark && mark.owner === user.id && mark.hash === hash(state)) return;
    const t = window.setTimeout(() => push(user, state), 1500);
    return () => window.clearTimeout(t);
  }, [state, user, ready, push]);

  const value: CloudCtx = {
    configured: cloudConfigured,
    user,
    status,
    error,
    lastSynced,
    sendCode: sendSignInCode,
    verifyCode: verifySignInCode,
    signOut: async () => {
      await signOut();
      setUser(null);
      setStatus("off");
      setReadyFor(null);
    },
    syncNow: async () => {
      if (user) await push(user, stateRef.current, true);
    },
  };
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>;
}
