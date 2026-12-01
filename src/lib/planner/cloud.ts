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

export async function signOut() {
  await supabase()?.auth.signOut();
}

export type CloudProject = { state: PlannerState; updatedAt: string };

export async function loadCloudProject(user: User): Promise<CloudProject | null> {
  const { data, error } = await supabase()!.from(TABLE).select("state, updated_at").eq("owner", user.id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { state: migrate(data.state).state, updatedAt: data.updated_at as string };
}

export async function saveCloudProject(user: User, state: PlannerState): Promise<string> {
  const updated_at = new Date().toISOString();
  const { error } = await supabase()!
    .from(TABLE)
    .upsert({ owner: user.id, name: state.settings.name, state, schema_version: SCHEMA_VERSION, updated_at }, { onConflict: "owner" });
  if (error) throw error;
  return updated_at;
}

// ---------- media in Supabase Storage ----------
const path = (user: User, id: string) => `${user.id}/${id}`;

export async function uploadCloudMedia(user: User, m: MediaRecord) {
  const blob = await (await fetch(m.dataUrl)).blob();
  const { error } = await supabase()!.storage.from(BUCKET).upload(path(user, m.id), blob, {
    upsert: true,
    contentType: m.type || "application/octet-stream",
    metadata: { name: m.name },
  });
  if (error) throw error;
}

export async function downloadCloudMedia(user: User, id: string): Promise<MediaRecord | null> {
  const { data, error } = await supabase()!.storage.from(BUCKET).download(path(user, id));
  if (error || !data) return null;
  return { id, name: id, type: data.type || "application/octet-stream", dataUrl: await readFileAsDataURL(data) };
}

export async function deleteCloudMedia(user: User, id: string) {
  await supabase()!.storage.from(BUCKET).remove([path(user, id)]);
}
