-- =============================================================================
-- Migration 0002 — Row-Level Security + Storage policies
-- Owner: Agent 1 (database-security-builder)
-- Brief: backend_implementation.md §6 (RLS requirements), §12 (security),
--        state doc §7.4 (storage path convention).
--
-- Principle: every user-owned table enables RLS. Authenticated users may only
-- read/insert/update/delete their own rows (user_id = auth.uid()). Service-role
-- (Edge Functions with the service key) bypasses RLS by design and performs all
-- processing writes. The service-role key must never enter the client bundle.
-- =============================================================================

set search_path = public, extensions, pgmq;

-- Explicit, deterministic privileges (RLS still restricts rows on top of these).
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete
  on public.profiles,
     public.memories,
     public.memory_entities,
     public.memory_topics,
     public.memory_embeddings,
     public.preference_evidence,
     public.profile_beliefs,
     public.feedback_events,
     public.processing_runs
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Enable RLS on every user-owned table.
-- -----------------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.memories            enable row level security;
alter table public.memory_entities     enable row level security;
alter table public.memory_topics       enable row level security;
alter table public.memory_embeddings   enable row level security;
alter table public.preference_evidence enable row level security;
alter table public.profile_beliefs     enable row level security;
alter table public.feedback_events     enable row level security;
alter table public.processing_runs     enable row level security;

-- -----------------------------------------------------------------------------
-- profiles: keyed on id (= auth.users.id)
-- -----------------------------------------------------------------------------
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- No client delete of profiles (removal follows the auth user).

-- -----------------------------------------------------------------------------
-- Generic owner policies for user_id-keyed tables.
-- -----------------------------------------------------------------------------
-- memories
drop policy if exists memories_select_own on public.memories;
create policy memories_select_own on public.memories
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists memories_insert_own on public.memories;
create policy memories_insert_own on public.memories
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists memories_update_own on public.memories;
create policy memories_update_own on public.memories
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists memories_delete_own on public.memories;
create policy memories_delete_own on public.memories
  for delete to authenticated using (user_id = (select auth.uid()));

-- memory_entities
drop policy if exists memory_entities_select_own on public.memory_entities;
create policy memory_entities_select_own on public.memory_entities
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists memory_entities_insert_own on public.memory_entities;
create policy memory_entities_insert_own on public.memory_entities
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists memory_entities_update_own on public.memory_entities;
create policy memory_entities_update_own on public.memory_entities
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists memory_entities_delete_own on public.memory_entities;
create policy memory_entities_delete_own on public.memory_entities
  for delete to authenticated using (user_id = (select auth.uid()));

-- memory_topics
drop policy if exists memory_topics_select_own on public.memory_topics;
create policy memory_topics_select_own on public.memory_topics
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists memory_topics_insert_own on public.memory_topics;
create policy memory_topics_insert_own on public.memory_topics
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists memory_topics_update_own on public.memory_topics;
create policy memory_topics_update_own on public.memory_topics
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists memory_topics_delete_own on public.memory_topics;
create policy memory_topics_delete_own on public.memory_topics
  for delete to authenticated using (user_id = (select auth.uid()));

-- memory_embeddings
drop policy if exists memory_embeddings_select_own on public.memory_embeddings;
create policy memory_embeddings_select_own on public.memory_embeddings
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists memory_embeddings_insert_own on public.memory_embeddings;
create policy memory_embeddings_insert_own on public.memory_embeddings
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists memory_embeddings_update_own on public.memory_embeddings;
create policy memory_embeddings_update_own on public.memory_embeddings
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists memory_embeddings_delete_own on public.memory_embeddings;
create policy memory_embeddings_delete_own on public.memory_embeddings
  for delete to authenticated using (user_id = (select auth.uid()));

-- preference_evidence
drop policy if exists preference_evidence_select_own on public.preference_evidence;
create policy preference_evidence_select_own on public.preference_evidence
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists preference_evidence_insert_own on public.preference_evidence;
create policy preference_evidence_insert_own on public.preference_evidence
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists preference_evidence_update_own on public.preference_evidence;
create policy preference_evidence_update_own on public.preference_evidence
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists preference_evidence_delete_own on public.preference_evidence;
create policy preference_evidence_delete_own on public.preference_evidence
  for delete to authenticated using (user_id = (select auth.uid()));

-- profile_beliefs
drop policy if exists profile_beliefs_select_own on public.profile_beliefs;
create policy profile_beliefs_select_own on public.profile_beliefs
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists profile_beliefs_insert_own on public.profile_beliefs;
create policy profile_beliefs_insert_own on public.profile_beliefs
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists profile_beliefs_update_own on public.profile_beliefs;
create policy profile_beliefs_update_own on public.profile_beliefs
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists profile_beliefs_delete_own on public.profile_beliefs;
create policy profile_beliefs_delete_own on public.profile_beliefs
  for delete to authenticated using (user_id = (select auth.uid()));

-- feedback_events
drop policy if exists feedback_events_select_own on public.feedback_events;
create policy feedback_events_select_own on public.feedback_events
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists feedback_events_insert_own on public.feedback_events;
create policy feedback_events_insert_own on public.feedback_events
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists feedback_events_delete_own on public.feedback_events;
create policy feedback_events_delete_own on public.feedback_events
  for delete to authenticated using (user_id = (select auth.uid()));

-- processing_runs: ownership is indirect (via the referenced memory). Read-only
-- for the owning user; writes are service-role only.
drop policy if exists processing_runs_select_own on public.processing_runs;
create policy processing_runs_select_own on public.processing_runs
  for select to authenticated using (
    exists (
      select 1 from public.memories m
      where m.id = processing_runs.memory_id
        and m.user_id = (select auth.uid())
    )
  );

-- -----------------------------------------------------------------------------
-- Single-writer guard (state doc §7.3): an end-user context (auth.uid() present)
-- may not change a memory's owner or drive the status state machine. Service
-- role (no auth.uid()) and migrations are unaffected.
-- -----------------------------------------------------------------------------
create or replace function public.guard_memory_user_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is not null then
    if new.user_id is distinct from old.user_id then
      raise exception 'memories.user_id is immutable';
    end if;
    if new.status is distinct from old.status then
      raise exception 'memories.status is managed by the processing pipeline, not the client';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_memories_guard_update on public.memories;
create trigger trg_memories_guard_update
  before update on public.memories
  for each row execute function public.guard_memory_user_update();

-- -----------------------------------------------------------------------------
-- Storage policies — private bucket `memory-assets`.
-- First path segment must equal auth.uid() (state doc §7.4):
--   {user_id}/{memory_id}/original.{ext}
-- -----------------------------------------------------------------------------
drop policy if exists memory_assets_select_own on storage.objects;
create policy memory_assets_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'memory-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists memory_assets_insert_own on storage.objects;
create policy memory_assets_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'memory-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists memory_assets_update_own on storage.objects;
create policy memory_assets_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'memory-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'memory-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists memory_assets_delete_own on storage.objects;
create policy memory_assets_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'memory-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
