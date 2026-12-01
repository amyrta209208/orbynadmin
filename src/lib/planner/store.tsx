"use client";

import * as React from "react";
import type { PlannerState } from "./types";
import { loadState, saveState } from "./storage";
import { makePreset } from "./presets";
import { CloudProvider } from "./cloud-sync";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type SaveStatus = "saved" | "saving" | "error";

type Ctx = {
  state: PlannerState;
  update: (fn: (s: PlannerState) => PlannerState) => void;
  replace: (s: PlannerState) => void;
  saveStatus: SaveStatus;
  saveError: string;
  hydrated: boolean;
};

const PlannerContext = React.createContext<Ctx | null>(null);

export function PlannerProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<PlannerState>(() => makePreset("garage-16"));
  const [hydrated, setHydrated] = React.useState(false);
  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("saved");
  const [saveError, setSaveError] = React.useState("");
  const firstSave = React.useRef(true);

  React.useEffect(() => {
    const saved = loadState();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage once on mount
    if (saved) setState(saved);
    setHydrated(true);
  }, []);

  React.useEffect(() => {
    if (!hydrated) return;
    if (firstSave.current) {
      firstSave.current = false;
      try {
        saveState(state);
      } catch {
        /* reported on next save */
      }
      return;
    }
    setSaveStatus("saving");
    const t = window.setTimeout(() => {
      try {
        saveState(state);
        setSaveStatus("saved");
        setSaveError("");
      } catch (e) {
        setSaveStatus("error");
        setSaveError(e instanceof Error ? e.message : "Browser storage is unavailable or full.");
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [state, hydrated]);

  const update = React.useCallback((fn: (s: PlannerState) => PlannerState) => setState((s) => fn(s)), []);
  const replace = React.useCallback((s: PlannerState) => setState(s), []);

  return (
    <PlannerContext.Provider value={{ state, update, replace, saveStatus, saveError, hydrated }}>
      <ConfirmProvider>
        <CloudProvider>{children}</CloudProvider>
      </ConfirmProvider>
    </PlannerContext.Provider>
  );
}

export function usePlanner() {
  const c = React.useContext(PlannerContext);
  if (!c) throw new Error("usePlanner must be used inside PlannerProvider");
  return c;
}

// ---------- confirmation dialog ----------
type ConfirmOpts = { title: string; description?: React.ReactNode; confirmLabel?: string; cancelLabel?: string; destructive?: boolean };
const ConfirmContext = React.createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);

function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [opts, setOpts] = React.useState<ConfirmOpts | null>(null);
  const resolver = React.useRef<((v: boolean) => void) | null>(null);
  const confirm = React.useCallback(
    (o: ConfirmOpts) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setOpts(o);
      }),
    []
  );
  const close = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog open={!!opts} onOpenChange={(o) => !o && close(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{opts?.title}</AlertDialogTitle>
            {opts?.description && <AlertDialogDescription asChild><div>{opts.description}</div></AlertDialogDescription>}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => close(false)}>{opts?.cancelLabel ?? "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => close(true)}
              className={opts?.destructive ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
            >
              {opts?.confirmLabel ?? "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => React.useContext(ConfirmContext);
