"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  IconAlertTriangle,
  IconCheck,
  IconCloud,
  IconCloudCheck,
  IconCloudOff,
  IconCopy,
  IconLoader2,
  IconMail,
  IconUsers,
  IconX,
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCloud, type Member } from "@/lib/planner/cloud-sync";
import { usePlanner, useConfirm } from "@/lib/planner/store";
import { cn } from "@/lib/utils";
import { Field, inputCls } from "./shared";

const errText = (e: unknown) => (e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));

function useBusy() {
  const [busy, setBusy] = React.useState(false);
  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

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

function friendlyAuthError(e: unknown) {
  const m = errText(e);
  if (/rate limit/i.test(m))
    return "Too many sign-in emails were sent this hour. If you’ve set a password, choose “Sign in with password”. Otherwise try again in about an hour.";
  if (/invalid login credentials/i.test(m)) return "Wrong email or password. If you haven’t set a password yet, use the email link instead.";
  return m;
}

function SignInForm() {
  const cloud = useCloud();
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [password, setPw] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [usePassword, setUsePassword] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(friendlyAuthError(e), { duration: 8000 });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (usePassword) run(() => cloud.signInWithPassword(email.trim(), password), "Signed in.");
        else if (!sent)
          run(async () => {
            await cloud.sendCode(email.trim());
            setSent(true);
          }, "Check your email for the sign-in link or code.");
        else run(() => cloud.verifyCode(email.trim(), code.trim()), "Signed in.");
      }}
    >
      <Field label="Email">
        <input type="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent && !usePassword} autoComplete="email" />
      </Field>
      {usePassword ? (
        <Field label="Password">
          <input type="password" required className={inputCls} value={password} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
        </Field>
      ) : (
        sent && (
          <Field label="Code from the email" hint="Or just click the link in the email to finish signing in.">
            <input inputMode="numeric" className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
          </Field>
        )
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !email || (usePassword ? !password : sent && !code)}>
          {usePassword ? "Sign in" : sent ? "Sign in" : "Email me a sign-in link"}
        </Button>
        {sent && !usePassword && (
          <Button type="button" variant="ghost" onClick={() => (setSent(false), setCode(""))}>
            Use another email
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => setUsePassword((v) => !v)}>
          {usePassword ? "Email me a link instead" : "Sign in with password"}
        </Button>
      </div>
      {usePassword && <p className="text-xs text-muted-foreground">First time? Sign in once with the email link, then set a password under Cloud saving.</p>}
    </form>
  );
}

function PasswordForm() {
  const cloud = useCloud();
  const [pw, setPw] = React.useState("");
  const { busy, run } = useBusy();
  return (
    <form
      className="space-y-2 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await cloud.setPassword(pw);
          setPw("");
        }, "Password saved. Next time choose “Sign in with password”, no email needed.");
      }}
    >
      <Field label="Password (optional)" hint="Set one to sign in on other devices without waiting for an email.">
        <div className="flex gap-2">
          <input type="password" minLength={6} className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" placeholder="At least 6 characters" />
          <Button type="submit" variant="outline" disabled={busy || pw.length < 6}>
            Save
          </Button>
        </div>
      </Field>
    </form>
  );
}

function NotConfigured() {
  return (
    <div className="space-y-2 text-sm">
      <p>Cloud saving isn’t set up for this site yet. The planner keeps working and saves in this browser.</p>
      <p className="text-muted-foreground">
        To turn it on, add <code className="rounded bg-muted px-1">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code className="rounded bg-muted px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to the environment and run the SQL in{" "}
        <code className="rounded bg-muted px-1">supabase/migrations</code>.
      </p>
    </div>
  );
}

function CloudDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const cloud = useCloud();
  const { busy, run } = useBusy();
  const owner = cloud.shared.find((s) => s.owner === cloud.project);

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
          <NotConfigured />
        ) : cloud.user ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg bg-muted/50 px-3 py-2.5">
              <p>
                Signed in as <b>{cloud.user.email}</b>
              </p>
              {!cloud.isOwnProject && owner && (
                <p className="mt-0.5 text-xs text-muted-foreground">Editing a project shared by {owner.ownerEmail}</p>
              )}
              <p className="mt-0.5 text-xs text-muted-foreground">
                {cloud.status === "error"
                  ? `Last sync failed: ${cloud.error}`
                  : cloud.lastSynced
                    ? `Last saved to the cloud ${new Date(cloud.lastSynced).toLocaleString()}${cloud.lastEditor && cloud.lastEditor !== cloud.user.email ? ` by ${cloud.lastEditor}` : ""}`
                    : "Connecting…"}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">Changes save to the cloud about two seconds after you stop editing, and changes from people you share with appear here automatically.</p>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => run(cloud.syncNow, "Project and media saved to the cloud.")}>
                Sync now
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => run(cloud.signOut, "Signed out. The project stays in this browser.")}>
                Sign out
              </Button>
            </div>
            <PasswordForm />
          </div>
        ) : (
          <SignInForm />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- sharing ----------

export function ShareButton() {
  const cloud = useCloud();
  const [open, setOpen] = React.useState(false);
  const others = cloud.isOwnProject ? null : cloud.shared.find((s) => s.owner === cloud.project);

  // someone opened an invite link but isn't signed in yet: show the sign-in straight away
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open once for an invite link
    if (cloud.configured && cloud.pendingJoin && cloud.status === "off") setOpen(true);
  }, [cloud.configured, cloud.pendingJoin, cloud.status]);

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} title={others ? `Shared by ${others.ownerEmail}` : undefined}>
        <IconUsers /> {others ? "Shared" : "Share"}
      </Button>
      <ShareDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

function ShareDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const cloud = useCloud();
  const { refreshShared } = cloud;
  React.useEffect(() => {
    if (open) refreshShared();
  }, [open, refreshShared]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share this project</DialogTitle>
          <DialogDescription>Invite people by email. You all open and edit the same project, and everyone’s changes appear within a few seconds.</DialogDescription>
        </DialogHeader>
        {!cloud.configured ? (
          <NotConfigured />
        ) : !cloud.user ? (
          <div className="space-y-4">
            <p className="text-sm">
              {cloud.pendingJoin
                ? "Someone shared a project with you. Sign in with the email address they invited to open it."
                : "Sign in first. Your project is saved to your account, and then you can invite others to it."}
            </p>
            <SignInForm />
          </div>
        ) : (
          <div className="space-y-6 text-sm">
            {cloud.isOwnProject ? <PeopleSection /> : <SharedProjectSection />}
            <ProjectsSection />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PeopleSection() {
  const cloud = useCloud();
  const { state } = usePlanner();
  const { listMembers } = cloud;
  const [members, setMembers] = React.useState<Member[] | null>(null);
  const [email, setEmail] = React.useState("");
  const [lastInvited, setLastInvited] = React.useState("");
  const { busy, run } = useBusy();

  const load = React.useCallback(async () => {
    try {
      setMembers(await listMembers());
    } catch (e) {
      setMembers([]);
      toast.error(errText(e));
    }
  }, [listMembers]);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch the member list when the dialog opens
    load();
  }, [load]);

  const link = cloud.inviteLink();
  const name = state.settings.name || "my project";
  const inviteText = (to: string) =>
    `I’ve shared “${name}” with you in Project planner. Open ${link} and sign in with ${to || "your email"} to edit it with me.`;
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast.success("Copied.");
  };

  return (
    <section className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const to = email.trim().toLowerCase();
          if (to === cloud.user?.email?.toLowerCase()) return toast.error("That’s you. Invite someone else’s email.");
          run(async () => {
            await cloud.invite(to);
            setLastInvited(to);
            setEmail("");
            await load();
          }, `${to} can now open this project.`);
        }}
      >
        <input
          type="email"
          required
          placeholder="friend@example.com"
          className={inputCls}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="Email to invite"
        />
        <Button type="submit" disabled={busy || !email}>
          Invite
        </Button>
      </form>

      {lastInvited && (
        <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 dark:border-emerald-900 dark:bg-emerald-950/30">
          <p className="flex items-center gap-1.5 font-medium">
            <IconCheck className="size-4 text-emerald-600" /> Now let {lastInvited} know
          </p>
          <p className="text-xs text-muted-foreground">Send them the link. They sign in with that email address and the project opens for them.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => copy(inviteText(lastInvited))}>
              <IconCopy /> Copy invite message
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={`mailto:${encodeURIComponent(lastInvited)}?subject=${encodeURIComponent(`Join “${name}”`)}&body=${encodeURIComponent(inviteText(lastInvited))}`}>
                <IconMail /> Email invite
              </a>
            </Button>
          </div>
        </div>
      )}

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">People with access</p>
        <ul className="divide-y rounded-lg border">
          <li className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="truncate">{cloud.user?.email}</span>
            <span className="text-xs text-muted-foreground">Owner</span>
          </li>
          {members === null ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">Loading…</li>
          ) : (
            members.map((m) => (
              <li key={m.email} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <span className="truncate">{m.email}</span>
                <span className="flex items-center gap-1">
                  <span className="text-xs text-muted-foreground">Can edit</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={`Remove ${m.email}`}
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await cloud.removeMember(m.email);
                        await load();
                      }, `${m.email} no longer has access.`)
                    }
                  >
                    <IconX className="size-4" />
                  </Button>
                </span>
              </li>
            ))
          )}
        </ul>
      </div>

      <div className="flex items-center gap-2">
        <input readOnly value={link} className={cn(inputCls, "text-xs text-muted-foreground")} aria-label="Invite link" onFocus={(e) => e.target.select()} />
        <Button variant="outline" onClick={() => copy(link)}>
          <IconCopy /> Copy link
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">The link only works for people you’ve invited above.</p>
    </section>
  );
}

function SharedProjectSection() {
  const cloud = useCloud();
  const confirm = useConfirm();
  const { state } = usePlanner();
  const { busy, run } = useBusy();
  const info = cloud.shared.find((s) => s.owner === cloud.project);
  return (
    <section className="space-y-3">
      <div className="rounded-lg bg-muted/50 px-3 py-2.5">
        <p>
          You’re editing <b>“{state.settings.name || "Untitled"}”</b>
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">Shared with you by {info?.ownerEmail ?? "its owner"}. Only the owner can invite more people.</p>
      </div>
      <Button
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          const ok = await confirm({
            title: "Leave this project?",
            description: "You won’t be able to open it again unless the owner invites you again. Your own project opens instead.",
            confirmLabel: "Leave project",
            destructive: true,
          });
          if (ok && cloud.project) run(() => cloud.leave(cloud.project!), "You left the project.");
        }}
      >
        Leave project
      </Button>
    </section>
  );
}

function ProjectsSection() {
  const cloud = useCloud();
  const { busy, run } = useBusy();
  if (!cloud.user || cloud.shared.length === 0) return null;
  const rows = [
    { owner: cloud.user.id, name: "My project", detail: "Yours" },
    ...cloud.shared.map((s) => ({ owner: s.owner, name: s.name || "Untitled", detail: `Shared by ${s.ownerEmail}` })),
  ];
  return (
    <section>
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Your projects</p>
      <ul className="divide-y rounded-lg border">
        {rows.map((r) => {
          const current = r.owner === cloud.project;
          return (
            <li key={r.owner} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate">{r.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>
              </span>
              {current ? (
                <span className="text-xs text-emerald-700 dark:text-emerald-400">Open</span>
              ) : (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => cloud.openProject(r.owner), `Opened “${r.name}”.`)}>
                  Open
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-xs text-muted-foreground">Switching saves the open project first, so nothing is lost.</p>
    </section>
  );
}
