-- Project Planner: one saved project per signed-in user, plus a private media bucket.
-- Run this once in the Supabase SQL editor (or with `supabase db push`).

create table if not exists public.planner_projects (
  owner uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  state jsonb not null,
  schema_version int not null default 2,
  updated_at timestamptz not null default now()
);

alter table public.planner_projects enable row level security;

drop policy if exists "Owners read their project" on public.planner_projects;
create policy "Owners read their project" on public.planner_projects
  for select using (auth.uid() = owner);

drop policy if exists "Owners insert their project" on public.planner_projects;
create policy "Owners insert their project" on public.planner_projects
  for insert with check (auth.uid() = owner);

drop policy if exists "Owners update their project" on public.planner_projects;
create policy "Owners update their project" on public.planner_projects
  for update using (auth.uid() = owner) with check (auth.uid() = owner);

drop policy if exists "Owners delete their project" on public.planner_projects;
create policy "Owners delete their project" on public.planner_projects
  for delete using (auth.uid() = owner);

-- Private bucket for report audio/video and resource attachments.
-- Files are stored as <user id>/<media id>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('planner-media', 'planner-media', false, 157286400)
on conflict (id) do nothing;

drop policy if exists "Owners read their media" on storage.objects;
create policy "Owners read their media" on storage.objects
  for select using (bucket_id = 'planner-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Owners upload their media" on storage.objects;
create policy "Owners upload their media" on storage.objects
  for insert with check (bucket_id = 'planner-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Owners update their media" on storage.objects;
create policy "Owners update their media" on storage.objects
  for update using (bucket_id = 'planner-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Owners delete their media" on storage.objects;
create policy "Owners delete their media" on storage.objects
  for delete using (bucket_id = 'planner-media' and (storage.foldername(name))[1] = auth.uid()::text);
