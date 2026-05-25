-- ============================================================
-- Run this in your Supabase SQL Editor
-- (Dashboard → SQL Editor → New query → paste → Run)
-- Safe to re-run — uses IF NOT EXISTS / ON CONFLICT DO NOTHING
-- ============================================================

-- 1. Recordings table
create table if not exists public.recordings (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references auth.users(id) on delete cascade not null,
  title        text not null default 'Untitled Recording',
  storage_path text not null,
  duration     integer default 0,
  transcript   text default '',
  source       text default 'mic',
  created_at   timestamptz default now()
);

alter table public.recordings enable row level security;

drop policy if exists "Users manage own recordings" on public.recordings;
create policy "Users manage own recordings" on public.recordings
  for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. Storage bucket for recordings
insert into storage.buckets (id, name, public)
  values ('recordings', 'recordings', false)
  on conflict (id) do nothing;

-- 3. Storage policies (private bucket — user can only access their own files)
drop policy if exists "Users upload own recordings"  on storage.objects;
drop policy if exists "Users read own recordings"    on storage.objects;
drop policy if exists "Users delete own recordings"  on storage.objects;

create policy "Users upload own recordings" on storage.objects
  for insert with check (
    bucket_id = 'recordings'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users read own recordings" on storage.objects
  for select using (
    bucket_id = 'recordings'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "Users delete own recordings" on storage.objects
  for delete using (
    bucket_id = 'recordings'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- 4. AI columns on recordings (safe to run even if table already exists)
alter table public.recordings
  add column if not exists ai_summary      text        default '',
  add column if not exists ai_action_items jsonb       default '[]',
  add column if not exists ai_topics       jsonb       default '[]';

-- 5. Workspaces tables
create table if not exists public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid references auth.users(id) on delete cascade not null,
  name        text not null,
  description text default '',
  created_at  timestamptz default now()
);

alter table public.workspaces enable row level security;

drop policy if exists "Owner can manage workspace" on public.workspaces;
create policy "Owner can manage workspace" on public.workspaces
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create table if not exists public.workspace_members (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid references public.workspaces(id) on delete cascade not null,
  user_id       uuid references auth.users(id) on delete cascade not null,
  role          text not null default 'member',
  email         text,
  created_at    timestamptz default now(),
  unique (workspace_id, user_id)
);

alter table public.workspace_members enable row level security;

-- ── Security-definer helper: checks access without triggering RLS recursion ──
-- Runs as postgres (bypasses RLS), so workspace_members/workspaces can safely
-- call it inside their own policies without causing infinite recursion.
create or replace function public.has_workspace_access(p_workspace_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select (
    exists(select 1 from workspaces       where id           = p_workspace_id and owner_id  = auth.uid())
    or
    exists(select 1 from workspace_members where workspace_id = p_workspace_id and user_id   = auth.uid())
  );
$$;

-- workspaces: owner or any member can view
drop policy if exists "Workspace members can view" on public.workspaces;
create policy "Workspace members can view" on public.workspaces
  for select using (
    owner_id = auth.uid()
    or public.has_workspace_access(id)
  );

-- workspace_members: own row OR owner of the workspace can view all members
drop policy if exists "Members can view workspace members" on public.workspace_members;
create policy "Members can view workspace members" on public.workspace_members
  for select using (
    user_id = auth.uid()
    or public.has_workspace_access(workspace_id)
  );

-- workspace_members: owner can insert/update/delete; member can remove themselves
drop policy if exists "Members manage own membership" on public.workspace_members;
create policy "Members manage own membership" on public.workspace_members
  for all using (
    user_id = auth.uid()
    or exists(select 1 from public.workspaces where id = workspace_id and owner_id = auth.uid())
  ) with check (
    user_id = auth.uid()
    or exists(select 1 from public.workspaces where id = workspace_id and owner_id = auth.uid())
  );

create table if not exists public.workspace_invites (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid references public.workspaces(id) on delete cascade not null,
  email         text not null,
  status        text not null default 'pending',
  invited_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz default now(),
  unique (workspace_id, email)
);

alter table public.workspace_invites enable row level security;

drop policy if exists "Admins can manage invites" on public.workspace_invites;
create policy "Admins can manage invites" on public.workspace_invites
  for all using (
    exists(select 1 from public.workspaces where id = workspace_id and owner_id = auth.uid())
    or exists(
      select 1 from public.workspace_members
      where workspace_id = workspace_invites.workspace_id
        and user_id = auth.uid() and role = 'admin'
    )
  );

-- 6. Usage tracking table
create table if not exists public.usage_tracking (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete cascade not null,
  feature     text not null,
  count       integer not null default 1,
  created_at  timestamptz default now()
);

alter table public.usage_tracking enable row level security;

drop policy if exists "Users manage own usage" on public.usage_tracking;
create policy "Users manage own usage" on public.usage_tracking
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 7. User subscriptions table
create table if not exists public.user_subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid references auth.users(id) on delete cascade unique not null,
  plan                   text not null default 'free',
  stripe_customer_id     text,
  stripe_subscription_id text,
  current_period_end     timestamptz,
  created_at             timestamptz default now(),
  updated_at             timestamptz default now()
);

alter table public.user_subscriptions enable row level security;

drop policy if exists "Users read own subscription" on public.user_subscriptions;
create policy "Users read own subscription" on public.user_subscriptions
  for select using (auth.uid() = user_id);

drop policy if exists "Users update own subscription" on public.user_subscriptions;
create policy "Users update own subscription" on public.user_subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 8. Recording shares (shareable links with permission control)
create table if not exists public.recording_shares (
  id           uuid primary key default gen_random_uuid(),
  recording_id uuid references public.recordings(id) on delete cascade not null,
  share_token  text unique not null default encode(gen_random_bytes(16), 'hex'),
  permission   text not null default 'anyone',   -- 'anyone' | 'workspace'
  workspace_id uuid references public.workspaces(id) on delete set null,
  audio_url    text not null default '',          -- pre-signed storage URL (30-day)
  created_by   uuid references auth.users(id) on delete cascade not null,
  expires_at   timestamptz default (now() + interval '30 days'),
  created_at   timestamptz default now()
);

alter table public.recording_shares enable row level security;

-- Owner can manage their own shares
drop policy if exists "Owner manages recording shares" on public.recording_shares;
create policy "Owner manages recording shares" on public.recording_shares
  for all
  using  (created_by = auth.uid())
  with check (created_by = auth.uid());

-- Anyone (incl. anon) can read 'anyone' shares that haven't expired
drop policy if exists "Public shares readable" on public.recording_shares;
create policy "Public shares readable" on public.recording_shares
  for select using (
    permission = 'anyone'
    and (expires_at is null or expires_at > now())
  );

-- Workspace members can read 'workspace' shares for their workspaces
drop policy if exists "Workspace members read shares" on public.recording_shares;
create policy "Workspace members read shares" on public.recording_shares
  for select using (
    permission = 'workspace'
    and (expires_at is null or expires_at > now())
    and public.has_workspace_access(workspace_id)
  );

-- 9. Allow reading recordings via a valid public share link
-- (so the JOIN in recording_shares SELECT works for anonymous users)
drop policy if exists "Recordings readable via public share" on public.recordings;
create policy "Recordings readable via public share" on public.recordings
  for select using (
    auth.uid() = user_id
    or exists (
      select 1 from public.recording_shares
      where recording_id = recordings.id
        and permission   = 'anyone'
        and (expires_at is null or expires_at > now())
    )
  );
