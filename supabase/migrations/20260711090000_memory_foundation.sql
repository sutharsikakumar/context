-- =============================================================================
-- Migration 0001 — Memory foundation
-- Owner: Agent 1 (database-security-builder)
-- Brief: backend_implementation.md §6 (database spec)
--
-- Contents:
--   * Extensions: vector, pgmq, pgcrypto
--   * Enums: memory_source_type, memory_source_channel, memory_status,
--            profile_belief_status
--   * Tables: profiles, memories, memory_entities, memory_topics,
--             memory_embeddings, preference_evidence, profile_beliefs,
--             feedback_events, processing_runs
--   * Indexes / constraints per §6
--   * updated_at trigger + profile-creation trigger on auth.users
--   * Private storage bucket `memory-assets`
--   * pgmq queue `memory-processing`
--
-- RLS policies live in migration 0002; functions/RPCs live in migration 0003.
--
-- Rollback notes: see docs/MVP_DB_NOTES.md. This migration is additive; a clean
-- rollback is `drop` of the created objects in reverse dependency order, but for
-- the MVP the supported reset path is `supabase db reset` (re-applies from clean).
-- =============================================================================

-- Resolve unqualified extension types (vector) for the remainder of this file.
set search_path = public, extensions, pgmq;

-- -----------------------------------------------------------------------------
-- Extensions
-- -----------------------------------------------------------------------------
-- Supabase provides an `extensions` schema by convention; install there when the
-- extension is not already present. `vector` unqualified resolves because
-- `extensions` is on this session's search_path (set above) and every function
-- that references vector types/operators sets its own search_path explicitly.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'vector') then
    create extension vector with schema extensions;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto with schema extensions;
  end if;
end $$;

-- pgmq manages its own `pgmq` schema.
create extension if not exists pgmq;

-- -----------------------------------------------------------------------------
-- Enums (mirror shared/contracts where the brief calls for enum types, §6)
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'memory_source_type') then
    create type public.memory_source_type as enum (
      'text', 'web_url', 'instagram', 'youtube', 'image',
      'screenshot', 'photo', 'video', 'file', 'unknown'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'memory_source_channel') then
    create type public.memory_source_channel as enum (
      'app_upload', 'ios_share_extension', 'android_share_target',
      'browser_extension', 'instagram_dm', 'email_forward',
      'manual_entry', 'unknown'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'memory_status') then
    create type public.memory_status as enum (
      'received', 'uploaded', 'queued', 'processing',
      'ready', 'needs_review', 'failed'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'profile_belief_status') then
    create type public.profile_belief_status as enum (
      'candidate', 'emerging', 'active', 'contested',
      'shifting', 'dormant', 'superseded', 'rejected_by_user'
    );
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Shared helper: updated_at maintenance
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- profiles
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  display_name         text,
  avatar_config        jsonb,
  quiz_profile         jsonb,
  onboarding_completed boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Insert a profile row whenever a new auth user is created.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- memories
-- -----------------------------------------------------------------------------
create table if not exists public.memories (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  source_type         public.memory_source_type not null,
  source_channel      public.memory_source_channel not null,
  source_url          text,
  canonical_url       text,
  raw_text            text,
  asset_path          text,
  mime_type           text,
  original_filename   text,
  content_hash        text,
  idempotency_key     text not null,
  status              public.memory_status not null default 'received',
  content_type        text,
  title               text,
  summary             text,
  normalized_text     text,
  extraction          jsonb,
  capture_context     jsonb not null default '{}',
  overall_confidence  numeric,
  needs_review        boolean not null default false,
  failure_code        text,
  failure_message     text,
  processing_attempts integer not null default 0,
  client_created_at   timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  processed_at        timestamptz,
  -- Weighted full-text search vector (title=A, summary=B, normalized_text=C).
  search_tsv tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(summary, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(normalized_text, '')), 'C')
  ) stored
);

-- Idempotency: one memory per (user, idempotency_key).
create unique index if not exists uq_memories_user_idempotency
  on public.memories (user_id, idempotency_key);
create index if not exists idx_memories_user_created
  on public.memories (user_id, created_at desc);
create index if not exists idx_memories_user_status
  on public.memories (user_id, status);
create index if not exists idx_memories_canonical_url
  on public.memories (canonical_url) where canonical_url is not null;
create index if not exists idx_memories_search_tsv
  on public.memories using gin (search_tsv);

drop trigger if exists trg_memories_updated_at on public.memories;
create trigger trg_memories_updated_at
  before update on public.memories
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- memory_entities
-- -----------------------------------------------------------------------------
create table if not exists public.memory_entities (
  id              uuid primary key default gen_random_uuid(),
  memory_id       uuid not null references public.memories (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  entity_type     text not null,
  name            text not null,
  normalized_name text not null,
  canonical_key   text,
  attributes      jsonb not null default '{}',
  confidence      numeric not null,
  evidence        jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists idx_memory_entities_user_type_name
  on public.memory_entities (user_id, entity_type, normalized_name);
create index if not exists idx_memory_entities_memory
  on public.memory_entities (memory_id);

-- -----------------------------------------------------------------------------
-- memory_topics
-- -----------------------------------------------------------------------------
create table if not exists public.memory_topics (
  id               uuid primary key default gen_random_uuid(),
  memory_id        uuid not null references public.memories (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  label            text not null,
  normalized_label text not null,
  confidence       numeric not null,
  topic_type       text not null default 'semantic',
  created_at       timestamptz not null default now()
);

create index if not exists idx_memory_topics_memory
  on public.memory_topics (memory_id);
create index if not exists idx_memory_topics_user_label
  on public.memory_topics (user_id, normalized_label);

-- -----------------------------------------------------------------------------
-- memory_embeddings (one embedding per memory)
-- -----------------------------------------------------------------------------
-- No approximate (HNSW/IVFFlat) index for the MVP: exact search is acceptable at
-- low data volume (brief §6). Add one only when volume/latency tests require it.
create table if not exists public.memory_embeddings (
  memory_id  uuid primary key references public.memories (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  embedding  vector(768) not null,
  model      text not null,
  dimensions integer not null default 768,
  input_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_memory_embeddings_user
  on public.memory_embeddings (user_id);

drop trigger if exists trg_memory_embeddings_updated_at on public.memory_embeddings;
create trigger trg_memory_embeddings_updated_at
  before update on public.memory_embeddings
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- preference_evidence
-- -----------------------------------------------------------------------------
create table if not exists public.preference_evidence (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  memory_id             uuid references public.memories (id) on delete cascade,
  facet                 text not null,
  attribute             text not null,
  normalized_attribute  text not null,
  polarity              smallint not null check (polarity in (-1, 1)),
  context               jsonb not null default '{}',
  interest_owner        text not null,
  save_intent           text not null,
  action_type           text not null default 'passive_save',
  action_weight         numeric not null,
  extraction_confidence numeric not null,
  ownership_confidence  numeric not null,
  intent_confidence     numeric not null,
  computed_weight       numeric not null,
  created_at            timestamptz not null default now(),
  -- Deterministic hash of the canonical jsonb context (keys sorted by jsonb).
  context_hash text generated always as (md5(context::text)) stored
);

-- Idempotency (brief §9): reprocessing a memory must not duplicate evidence.
create unique index if not exists uq_preference_evidence_idem
  on public.preference_evidence (memory_id, facet, normalized_attribute, context_hash, action_type);
create index if not exists idx_preference_evidence_user_facet
  on public.preference_evidence (user_id, facet, normalized_attribute);
create index if not exists idx_preference_evidence_memory
  on public.preference_evidence (memory_id);

-- -----------------------------------------------------------------------------
-- profile_beliefs
-- -----------------------------------------------------------------------------
create table if not exists public.profile_beliefs (
  id                           uuid primary key default gen_random_uuid(),
  user_id                      uuid not null references auth.users (id) on delete cascade,
  facet                        text not null,
  attribute                    text not null,
  normalized_attribute         text not null,
  context                      jsonb not null default '{}',
  short_term_score             numeric not null default 0,
  long_term_score              numeric not null default 0,
  confidence                   numeric not null default 0,
  status                       public.profile_belief_status not null default 'candidate',
  supporting_evidence_count    integer not null default 0,
  contradicting_evidence_count integer not null default 0,
  first_observed_at            timestamptz,
  last_observed_at             timestamptz,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  -- Deterministic uniqueness across user/facet/attribute/context.
  context_hash text generated always as (md5(context::text)) stored
);

create unique index if not exists uq_profile_beliefs_key
  on public.profile_beliefs (user_id, facet, normalized_attribute, context_hash);
create index if not exists idx_profile_beliefs_user_status
  on public.profile_beliefs (user_id, status);

drop trigger if exists trg_profile_beliefs_updated_at on public.profile_beliefs;
create trigger trg_profile_beliefs_updated_at
  before update on public.profile_beliefs
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- feedback_events
-- -----------------------------------------------------------------------------
create table if not exists public.feedback_events (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  memory_id       uuid references public.memories (id) on delete cascade,
  belief_id       uuid references public.profile_beliefs (id) on delete cascade,
  event_type      text not null,
  payload         jsonb not null default '{}',
  -- Extension beyond §6 schema: optional idempotency key for record_feedback.
  idempotency_key text,
  created_at      timestamptz not null default now()
);

create index if not exists idx_feedback_events_user_created
  on public.feedback_events (user_id, created_at desc);
create index if not exists idx_feedback_events_memory
  on public.feedback_events (memory_id);
create index if not exists idx_feedback_events_belief
  on public.feedback_events (belief_id);
create unique index if not exists uq_feedback_events_idem
  on public.feedback_events (user_id, idempotency_key)
  where idempotency_key is not null;

-- -----------------------------------------------------------------------------
-- processing_runs (debugging / cost / metrics)
-- -----------------------------------------------------------------------------
create table if not exists public.processing_runs (
  id            uuid primary key default gen_random_uuid(),
  memory_id     uuid not null references public.memories (id) on delete cascade,
  stage         text not null,
  attempt       integer not null,
  status        text not null,
  provider      text,
  model         text,
  started_at    timestamptz,
  completed_at  timestamptz,
  latency_ms    integer,
  input_units   integer,
  output_units  integer,
  error_code    text,
  error_message text,
  metadata      jsonb not null default '{}',
  created_at    timestamptz not null default now()
);

create index if not exists idx_processing_runs_memory
  on public.processing_runs (memory_id);
create index if not exists idx_processing_runs_memory_stage
  on public.processing_runs (memory_id, stage);

-- -----------------------------------------------------------------------------
-- Storage bucket (private) — memory-assets
-- Path convention: {user_id}/{memory_id}/original.{ext} (see 0002 for policies).
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('memory-assets', 'memory-assets', false)
on conflict (id) do update set public = excluded.public;

-- -----------------------------------------------------------------------------
-- pgmq queue — memory-processing
-- Producers: ingest fn (pgmq.send). Consumer: process-memory (pgmq.read /
-- archive / delete). Service-role only; the pgmq schema is not exposed to
-- anon/authenticated (no PostgREST exposure, no grants).
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pgmq.list_queues() where queue_name = 'memory-processing'
  ) then
    perform pgmq.create('memory-processing');
  end if;
end $$;
