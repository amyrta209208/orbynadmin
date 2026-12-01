"use client";

import * as React from "react";
import { toast } from "sonner";
import { IconCloud, IconCloudCheck, IconCloudOff, IconLoader2, IconAlertTriangle } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCloud } from "@/lib/planner/cloud-sync";
import { cn } from "@/lib/utils";
import { Field, inputCls } from "./shared";

export function CloudButton() {
  const cloud = useCloud();
  const [open, setOpen] = React.useState(false);
  const label = !cloud.configured
    ? "Cloud off"
    : !cloud.user
      ? "Sign in"
      : cloud.status === "syncing" || cloud.status === "connecting"
        ? "Syncing…"
        : cloud.status === "error"
          ? "Sync failed"
          : "Synced";
  const Icon = !cloud.user
    ? cloud.configured
      ? IconCloud
      : IconCloudOff
    : cloud.status === "syncing" || cloud.status === "connecting"
      ? IconLoader2
      : cloud.status === "error"
        ? IconAlertTriangle
        : IconCloudCheck;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className={cn(cloud.status === "error" && "text-rose-600", cloud.user && cloud.status === "synced" && "text-emerald-700 dark:text-emerald-400")}
        title={cloud.error || undefined}
      >
        <Icon className={cn(cloud.status === "syncing" && cloud.user && "animate-spin")} /> {label}
      </Button>
      <CloudDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

function CloudDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const cloud = useCloud();
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cloud saving</DialogTitle>
          <DialogDescription>
            Sign in to save this project to your Supabase account and open it on any device. Media files go to private Supabase Storage.
          </DialogDescription>
        </DialogHeader>

        {!cloud.configured ? (
          <div className="space-y-2 text-sm">
            <p>Cloud saving isn’t set up for this site yet. The planner keeps working and saves in this browser.</p>
            <p className="text-muted-foreground">
              To turn it on, add <code className="rounded bg-muted px-1">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
              <code className="rounded bg-muted px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to the environment and run the SQL in{" "}
              <code className="rounded bg-muted px-1">supabase/migrations</code>.
            </p>
          </div>
        ) : cloud.user ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg bg-muted/50 px-3 py-2.5">
              <p>
                Signed in as <b>{cloud.user.email}</b>
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {cloud.status === "error"
                  ? `Last sync failed: ${cloud.error}`
                  : cloud.lastSynced
                    ? `Last saved to the cloud ${new Date(cloud.lastSynced).toLocaleString()}`
                    : "Connecting…"}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">Changes save to your account about two seconds after you stop editing.</p>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => run(cloud.syncNow, "Project and media saved to the cloud.")}>
                Sync now
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => run(cloud.signOut, "Signed out. The project stays in this browser.")}>
                Sign out
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!sent) run(async () => {
                await cloud.sendCode(email.trim());
                setSent(true);
              }, "Check your email for the sign-in link or code.");
              else run(() => cloud.verifyCode(email.trim(), code.trim()), "Signed in.");
            }}
          >
            <Field label="Email">
              <input type="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent} autoComplete="email" />
            </Field>
            {sent && (
              <Field label="Code from the email" hint="Or just click the link in the email to finish signing in.">
                <input inputMode="numeric" className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
              </Field>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || !email || (sent && !code)}>
                {sent ? "Sign in" : "Email me a sign-in link"}
              </Button>
              {sent && (
                <Button type="button" variant="ghost" onClick={() => (setSent(false), setCode(""))}>
                  Use another email
                </Button>
              )}
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
