"use client";

import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { MediaRecord, PlannerState } from "./types";
import { SCHEMA_VERSION } from "./types";
import { migrate } from "./migrate";
import { readFileAsDataURL } from "./storage";

/**
 * Optional Supabase cloud saving. Enabled when NEXT_PUBLIC_SUPABASE_URL and
 * NEXT_PUBLIC_SUPABASE_ANON_KEY are set. Without them the planner stays browser-only.
 */
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const TABLE = "planner_projects";
const BUCKET = "planner-media";
const MEMBERS = "planner_members";

let client: SupabaseClient | null = null;
export const cloudConfigured = Boolean(URL_ && KEY);

export function supabase(): SupabaseClient | null {
  if (!cloudConfigured) return null;
  if (!client) client = createClient(URL_!, KEY!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  return client;
}

export async function currentUser(): Promise<User | null> {
  const sb = supabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.user ?? null;
}

export async function sendSignInCode(email: string) {
  const sb = supabase()!;
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: typeof window !== "undefined" ? `${window.location.origin}/planner` : undefined },
  });
  if (error) throw error;
}

export async function verifySignInCode(email: string, token: string) {
  const { error } = await supabase()!.auth.verifyOtp({ email, token, type: "email" });
  if (error) throw error;
}

export async function signInWithPassword(email: string, password: string) {
  const { error } = await supabase()!.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/** Lets a signed-in person set a password so later sign-ins need no email. */
export async function setPassword(password: string) {
  const { error } = await supabase()!.auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut() {
  await supabase()?.auth.signOut();
}

export type CloudProject = { state: PlannerState; rev: number; updatedAt: string; updatedBy: string | null; updatedByEmail: string | null };
const COLS = "state, rev, updated_at, updated_by, updated_by_email";
type Row = { state: unknown; rev: number; updated_at: string; updated_by: string | null; updated_by_email: string | null };
const toProject = (r: Row): CloudProject => ({
  state: migrate(r.state).state,
  rev: Number(r.rev),
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
  updatedByEmail: r.updated_by_email,
});

/** A project is identified by its owner's user id. Returns null if it doesn't exist or isn't shared with you. */
export async function loadCloudProject(project: string): Promise<CloudProject | null> {
  const { data, error } = await supabase()!.from(TABLE).select(COLS).eq("owner", project).maybeSingle();
  if (error) throw error;
  return data ? toProject(data as Row) : null;
}

/** Cheap check for the latest revision (null when gone or no longer shared). */
export async function cloudRevision(project: string): Promise<number | null> {
  const { data, error } = await supabase()!.from(TABLE).select("rev").eq("owner", project).maybeSingle();
  if (error) throw error;
  return data ? Number(data.rev) : null;
}

export class CloudConflict extends Error {
  constructor() {
    super("Someone else saved this project first.");
  }
}

/**
 * Save the project. With baseRev, only succeeds if nobody else saved in between
 * (throws CloudConflict otherwise). Without it, creates or overwrites your own project.
 */
export async function saveCloudProject(project: string, state: PlannerState, baseRev: number | null): Promise<CloudProject> {
  const sb = supabase()!;
  const body = { name: state.settings.name, state, schema_version: SCHEMA_VERSION };
  if (baseRev == null) {
    const { data, error } = await sb.from(TABLE).upsert({ owner: project, ...body }, { onConflict: "owner" }).select(COLS).single();
    if (error) throw error;
    return { ...toProject(data as Row), state };
  }
  const { data, error } = await sb.from(TABLE).update(body).eq("owner", project).eq("rev", baseRev).select(COLS);
  if (error) throw error;
  if (!data || data.length === 0) throw new CloudConflict();
  return { ...toProject(data[0] as Row), state };
}

/** Call fn whenever the project's row changes (Supabase Realtime). Returns an unsubscribe function. */
export function watchCloudProject(project: string, fn: (rev: number) => void): () => void {
  const sb = supabase()!;
  const channel = sb
    .channel(`planner-project-${project}`)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: TABLE, filter: `owner=eq.${project}` }, (p) =>
      fn(Number((p.new as { rev?: number }).rev ?? 0))
    )
    .subscribe();
  return () => {
    sb.removeChannel(channel);
  };
}

// ---------- sharing ----------
export type Member = { email: string; createdAt: string };
export type SharedProject = { owner: string; name: string; ownerEmail: string; updatedAt: string };

export async function listMembers(project: string): Promise<Member[]> {
  const { data, error } = await supabase()!.from(MEMBERS).select("email, created_at").eq("project_owner", project).order("created_at");
  if (error) throw error;
  return (data ?? []).map((r) => ({ email: r.email as string, createdAt: r.created_at as string }));
}

export async function addMember(project: string, email: string) {
  const { error } = await supabase()!.from(MEMBERS).insert({ project_owner: project, email: email.trim().toLowerCase() });
  if (error && error.code !== "23505") throw error; // 23505: already invited
}

export async function removeMember(project: string, email: string) {
  const { error } = await supabase()!.from(MEMBERS).delete().eq("project_owner", project).eq("email", email);
  if (error) throw error;
}

export async function sharedWithMe(): Promise<SharedProject[]> {
  const { data, error } = await supabase()!.rpc("planner_shared_with_me");
  if (error) throw error;
  return ((data ?? []) as { owner: string; name: string; owner_email: string; updated_at: string }[]).map((r) => ({
    owner: r.owner,
    name: r.name,
    ownerEmail: r.owner_email,
    updatedAt: r.updated_at,
  }));
}

// ---------- media in Supabase Storage (stored under the project owner's folder) ----------
const path = (project: string, id: string) => `${project}/${id}`;

export async function uploadCloudMedia(project: string, m: MediaRecord) {
  const blob = await (await fetch(m.dataUrl)).blob();
  const { error } = await supabase()!.storage.from(BUCKET).upload(path(project, m.id), blob, {
    upsert: true,
    contentType: m.type || "application/octet-stream",
    metadata: { name: m.name },
  });
  if (error) throw error;
}

export async function downloadCloudMedia(project: string, id: string): Promise<MediaRecord | null> {
  const { data, error } = await supabase()!.storage.from(BUCKET).download(path(project, id));
  if (error || !data) return null;
  return { id, name: id, type: data.type || "application/octet-stream", dataUrl: await readFileAsDataURL(data) };
}

export async function deleteCloudMedia(project: string, id: string) {
  await supabase()!.storage.from(BUCKET).remove([path(project, id)]);
}
