-- Project Planner: share a project with other signed-in people by email.
-- Each project is still keyed by its owner. Members (invited by email) can open and edit it,
-- and its media folder (<owner id>/...) in the planner-media bucket.
-- Run once after 20261201000000_project_planner.sql.

-- ---------- revision + author, maintained by the database ----------
alter table public.planner_projects
  add column if not exists rev bigint not null default 1,
  add column if not exists updated_by uuid,
  add column if not exists updated_by_email text;

create or replace function public.planner_projects_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.rev := old.rev + 1;
    new.owner := old.owner; -- the owner never changes
  else
    new.rev := 1;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.updated_by_email := auth.jwt() ->> 'email';
  return new;
end;
$$;

drop trigger if exists planner_projects_touch on public.planner_projects;
create trigger planner_projects_touch
  before insert or update on public.planner_projects
  for each row execute function public.planner_projects_touch();

-- ---------- members ----------
create table if not exists public.planner_members (
  project_owner uuid not null references public.planner_projects (owner) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  role text not null default 'editor' check (role in ('editor')),
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (project_owner, email)
);
create index if not exists planner_members_email_idx on public.planner_members (email);

alter table public.planner_members enable row level security;

-- The signed-in user's email, only once it has been confirmed (magic link / code).
create or replace function public.planner_my_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email) from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;

create or replace function public.planner_can_access(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and (
    auth.uid() = p_owner
    or exists (
      select 1 from public.planner_members m
      where m.project_owner = p_owner and m.email = public.planner_my_email()
    )
  );
$$;

-- Storage folders are text; compare as text so a non-uuid folder name never errors.
create or replace function public.planner_can_access_folder(p_folder text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and (
    p_folder = auth.uid()::text
    or exists (
      select 1 from public.planner_members m
      where m.project_owner::text = p_folder and m.email = public.planner_my_email()
    )
  );
$$;

-- Projects shared with the signed-in user, with the owner's email for display.
create or replace function public.planner_shared_with_me()
returns table (owner uuid, name text, owner_email text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.owner, p.name, u.email::text, p.updated_at
  from public.planner_members m
  join public.planner_projects p on p.owner = m.project_owner
  join auth.users u on u.id = p.owner
  where m.email = public.planner_my_email()
  order by p.updated_at desc;
$$;

revoke all on function public.planner_my_email() from public, anon;
revoke all on function public.planner_can_access(uuid) from public, anon;
revoke all on function public.planner_can_access_folder(text) from public, anon;
revoke all on function public.planner_shared_with_me() from public, anon;
grant execute on function public.planner_my_email() to authenticated;
grant execute on function public.planner_can_access(uuid) to authenticated;
grant execute on function public.planner_can_access_folder(text) to authenticated;
grant execute on function public.planner_shared_with_me() to authenticated;

drop policy if exists "Owners see members" on public.planner_members;
drop policy if exists "Owners and members see membership" on public.planner_members;
create policy "Owners and members see membership" on public.planner_members
  for select to authenticated
  using (project_owner = auth.uid() or email = public.planner_my_email());

drop policy if exists "Owners invite members" on public.planner_members;
create policy "Owners invite members" on public.planner_members
  for insert to authenticated
  with check (project_owner = auth.uid());

drop policy if exists "Owners remove members, members leave" on public.planner_members;
create policy "Owners remove members, members leave" on public.planner_members
  for delete to authenticated
  using (project_owner = auth.uid() or email = public.planner_my_email());

-- ---------- projects: owners and members ----------
drop policy if exists "Owners read their project" on public.planner_projects;
drop policy if exists "Owners and members read the project" on public.planner_projects;
create policy "Owners and members read the project" on public.planner_projects
  for select to authenticated using (public.planner_can_access(owner));

drop policy if exists "Owners update their project" on public.planner_projects;
drop policy if exists "Owners and members update the project" on public.planner_projects;
create policy "Owners and members update the project" on public.planner_projects
  for update to authenticated
  using (public.planner_can_access(owner))
  with check (public.planner_can_access(owner));

-- insert / delete stay owner-only (from the first migration).

-- ---------- media: owners and members ----------
drop policy if exists "Owners read their media" on storage.objects;
drop policy if exists "Owners upload their media" on storage.objects;
drop policy if exists "Owners update their media" on storage.objects;
drop policy if exists "Owners delete their media" on storage.objects;
drop policy if exists "Planner members read media" on storage.objects;
drop policy if exists "Planner members upload media" on storage.objects;
drop policy if exists "Planner members update media" on storage.objects;
drop policy if exists "Planner members delete media" on storage.objects;

create policy "Planner members read media" on storage.objects
  for select to authenticated
  using (bucket_id = 'planner-media' and public.planner_can_access_folder((storage.foldername(name))[1]));
create policy "Planner members upload media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'planner-media' and public.planner_can_access_folder((storage.foldername(name))[1]));
create policy "Planner members update media" on storage.objects
  for update to authenticated
  using (bucket_id = 'planner-media' and public.planner_can_access_folder((storage.foldername(name))[1]))
  with check (bucket_id = 'planner-media' and public.planner_can_access_folder((storage.foldername(name))[1]));
create policy "Planner members delete media" on storage.objects
  for delete to authenticated
  using (bucket_id = 'planner-media' and public.planner_can_access_folder((storage.foldername(name))[1]));

-- ---------- live updates ----------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'planner_projects'
  ) then
    alter publication supabase_realtime add table public.planner_projects;
  end if;
end;
$$;
