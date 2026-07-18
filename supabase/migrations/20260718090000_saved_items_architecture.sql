-- =============================================================================
-- Migration 0005 — SavedItem architecture
--
-- Replaces the "memory pipeline" product model with the SavedItem model:
--   * The original shared content is the primary record and is immutable.
--   * AI output lives in separate annotation/claim tables around the item.
--   * There is NO user-facing processing status on saved_items.
--   * Enrichment job state is backend-only (no client RLS policies).
--
-- The legacy memory tables (memories, memory_entities, memory_topics,
-- memory_embeddings, preference_evidence, profile_beliefs, feedback_events,
-- processing_runs) are intentionally left in place to avoid destructive
-- migration risk, but are OBSOLETE and unused by the active frontend.
-- See docs/OBSOLETE_MEMORY_PIPELINE.md.
-- =============================================================================

set search_path = public, extensions;

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'saved_item_source_type') then
    create type public.saved_item_source_type as enum (
      'image', 'video', 'url', 'document', 'text', 'location'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'saved_item_primary_type') then
    create type public.saved_item_primary_type as enum (
      'event', 'food', 'place', 'product', 'reading',
      'idea', 'person', 'travel', 'other'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'collection_kind') then
    create type public.collection_kind as enum ('system', 'smart', 'manual');
  end if;

  if not exists (select 1 from pg_type where typname = 'collection_view') then
    create type public.collection_view as enum ('cards', 'map');
  end if;

  if not exists (select 1 from pg_type where typname = 'collection_membership_source') then
    create type public.collection_membership_source as enum (
      'system', 'smart_rule', 'manual', 'model_suggestion'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'enrichment_job_state') then
    create type public.enrichment_job_state as enum (
      'pending', 'running', 'retrying', 'complete', 'failed'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'content_unit_type') then
    create type public.content_unit_type as enum (
      'ocr_region', 'document_page', 'text_chunk', 'video_frame',
      'video_transcript', 'webpage_section', 'image_region'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'user_correction_type') then
    create type public.user_correction_type as enum (
      'type', 'location', 'date', 'entity', 'collection', 'intent', 'duplicate'
    );
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- saved_items — the original content. No processing status columns, ever.
-- -----------------------------------------------------------------------------
create table if not exists public.saved_items (
  id                       uuid primary key,
  user_id                  uuid not null references auth.users (id) on delete cascade,

  source_type              public.saved_item_source_type not null,

  original_asset_path      text,
  original_url             text,
  original_shared_text     text,
  original_thumbnail_path  text,

  source_app               text,
  original_filename        text,
  mime_type                text,

  user_note                text,

  captured_at              timestamptz,
  saved_at                 timestamptz not null default now(),
  content_hash             text,

  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),

  -- An item must carry at least one piece of original content.
  constraint saved_items_has_original check (
    original_asset_path is not null
    or original_url is not null
    or original_shared_text is not null
  )
);

create index if not exists idx_saved_items_user_saved
  on public.saved_items (user_id, saved_at desc);
create index if not exists idx_saved_items_user_hash
  on public.saved_items (user_id, content_hash) where content_hash is not null;

drop trigger if exists trg_saved_items_updated_at on public.saved_items;
create trigger trg_saved_items_updated_at
  before update on public.saved_items
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- saved_item_annotations — one row per item; AI output around the original.
-- `revision` increases monotonically on every write so clients can discard
-- stale updates ("whichever arrives first wins" is forbidden).
-- -----------------------------------------------------------------------------
create table if not exists public.saved_item_annotations (
  id                 uuid primary key default gen_random_uuid(),
  saved_item_id      uuid not null unique references public.saved_items (id) on delete cascade,
  user_id            uuid not null references auth.users (id) on delete cascade,

  revision           integer not null default 1,

  primary_type       public.saved_item_primary_type,
  extracted_text     text,
  topics             text[],
  entities           jsonb,
  location           jsonb,
  event_time         jsonb,
  possible_intents   jsonb,

  annotation_version text,
  model_version      text,

  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists idx_saved_item_annotations_user
  on public.saved_item_annotations (user_id);
create index if not exists idx_saved_item_annotations_type
  on public.saved_item_annotations (user_id, primary_type);

create or replace function public.bump_annotation_revision()
returns trigger
language plpgsql
as $$
begin
  -- Monotonic revision regardless of what the writer supplied.
  new.revision = old.revision + 1;
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_saved_item_annotations_revision on public.saved_item_annotations;
create trigger trg_saved_item_annotations_revision
  before update on public.saved_item_annotations
  for each row execute function public.bump_annotation_revision();

-- -----------------------------------------------------------------------------
-- content_units — grounded evidence units (OCR regions, pages, frames…)
-- -----------------------------------------------------------------------------
create table if not exists public.content_units (
  id             uuid primary key default gen_random_uuid(),
  saved_item_id  uuid not null references public.saved_items (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,

  unit_type      public.content_unit_type not null,
  text           text,

  page_number    integer,
  frame_start_ms integer,
  frame_end_ms   integer,
  bounding_box   real[],
  metadata       jsonb,

  created_at     timestamptz not null default now(),

  constraint content_units_bbox_len check (
    bounding_box is null or array_length(bounding_box, 1) = 4
  )
);

create index if not exists idx_content_units_item
  on public.content_units (saved_item_id);

-- -----------------------------------------------------------------------------
-- extracted_claims — predicate/value claims pointing back at evidence
-- -----------------------------------------------------------------------------
create table if not exists public.extracted_claims (
  id                 uuid primary key default gen_random_uuid(),
  saved_item_id      uuid not null references public.saved_items (id) on delete cascade,
  user_id            uuid not null references auth.users (id) on delete cascade,
  content_unit_id    uuid references public.content_units (id) on delete set null,

  predicate          text not null,
  value              jsonb,
  normalized_value   jsonb,
  confidence         real not null default 0,
  evidence           jsonb,

  model_version      text,
  extraction_version text,

  created_at         timestamptz not null default now()
);

create index if not exists idx_extracted_claims_item
  on public.extracted_claims (saved_item_id);
create index if not exists idx_extracted_claims_predicate
  on public.extracted_claims (user_id, predicate);

-- -----------------------------------------------------------------------------
-- collections — system / smart / manual. `system_key` identifies defaults.
-- -----------------------------------------------------------------------------
create table if not exists public.collections (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,

  name            text not null,
  description     text,

  type            public.collection_kind not null default 'manual',
  default_view    public.collection_view not null default 'cards',

  system_key      text,
  definition_json jsonb,

  is_pinned       boolean not null default false,
  is_favorite     boolean not null default false,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index if not exists idx_collections_user_system_key
  on public.collections (user_id, system_key) where system_key is not null;
create index if not exists idx_collections_user
  on public.collections (user_id, created_at);

drop trigger if exists trg_collections_updated_at on public.collections;
create trigger trg_collections_updated_at
  before update on public.collections
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- collection_memberships — many-to-many references to original items
-- -----------------------------------------------------------------------------
create table if not exists public.collection_memberships (
  id            uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.collections (id) on delete cascade,
  saved_item_id uuid not null references public.saved_items (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,

  source        public.collection_membership_source not null default 'manual',
  confidence    real,
  reason        text,

  created_at    timestamptz not null default now(),

  constraint collection_memberships_unique unique (collection_id, saved_item_id)
);

create index if not exists idx_collection_memberships_item
  on public.collection_memberships (saved_item_id);
create index if not exists idx_collection_memberships_collection
  on public.collection_memberships (collection_id);

-- -----------------------------------------------------------------------------
-- collection_exclusions — manual removals; smart rules must not re-add these
-- -----------------------------------------------------------------------------
create table if not exists public.collection_exclusions (
  id            uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.collections (id) on delete cascade,
  saved_item_id uuid not null references public.saved_items (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),

  constraint collection_exclusions_unique unique (collection_id, saved_item_id)
);

create index if not exists idx_collection_exclusions_item
  on public.collection_exclusions (saved_item_id);

-- -----------------------------------------------------------------------------
-- enrichment_jobs / enrichment_runs — BACKEND-ONLY job state.
-- RLS is enabled with no authenticated policies: clients can never read or
-- render these states. The service role (enrichment worker) bypasses RLS.
-- -----------------------------------------------------------------------------
create table if not exists public.enrichment_jobs (
  id              uuid primary key default gen_random_uuid(),
  saved_item_id   uuid not null unique references public.saved_items (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,

  internal_state  public.enrichment_job_state not null default 'pending',
  attempt_count   integer not null default 0,
  next_attempt_at timestamptz,
  last_error_code text,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

drop trigger if exists trg_enrichment_jobs_updated_at on public.enrichment_jobs;
create trigger trg_enrichment_jobs_updated_at
  before update on public.enrichment_jobs
  for each row execute function public.set_updated_at();

create index if not exists idx_enrichment_jobs_state
  on public.enrichment_jobs (internal_state, next_attempt_at);

create table if not exists public.enrichment_runs (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.enrichment_jobs (id) on delete cascade,
  saved_item_id uuid not null references public.saved_items (id) on delete cascade,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  outcome       text,
  error_code    text
);

-- -----------------------------------------------------------------------------
-- user_corrections — first-class; overrides model annotations, never rewrites
-- the original source or the annotation row itself.
-- -----------------------------------------------------------------------------
create table if not exists public.user_corrections (
  id              uuid primary key default gen_random_uuid(),
  saved_item_id   uuid not null references public.saved_items (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,

  correction_type public.user_correction_type not null,
  original_value  jsonb,
  corrected_value jsonb,

  created_at      timestamptz not null default now()
);

create index if not exists idx_user_corrections_item
  on public.user_corrections (saved_item_id, correction_type, created_at desc);

-- -----------------------------------------------------------------------------
-- saved_item_embeddings — backend-only vector search support (claim/unit level)
-- -----------------------------------------------------------------------------
create table if not exists public.saved_item_embeddings (
  id              uuid primary key default gen_random_uuid(),
  saved_item_id   uuid not null references public.saved_items (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  content_unit_id uuid references public.content_units (id) on delete cascade,
  embedding       vector(768) not null,
  model           text not null,
  created_at      timestamptz not null default now()
);

create index if not exists idx_saved_item_embeddings_item
  on public.saved_item_embeddings (saved_item_id);

-- -----------------------------------------------------------------------------
-- RLS — every user-owned table scoped to auth.uid(). Membership/exclusion
-- writes additionally verify the referenced collection AND item are owned by
-- the caller, so one user can never attach another user's item.
-- -----------------------------------------------------------------------------
alter table public.saved_items            enable row level security;
alter table public.saved_item_annotations enable row level security;
alter table public.content_units          enable row level security;
alter table public.extracted_claims       enable row level security;
alter table public.collections            enable row level security;
alter table public.collection_memberships enable row level security;
alter table public.collection_exclusions  enable row level security;
alter table public.enrichment_jobs        enable row level security;
alter table public.enrichment_runs        enable row level security;
alter table public.user_corrections       enable row level security;
alter table public.saved_item_embeddings  enable row level security;

-- saved_items: full owner CRUD.
drop policy if exists saved_items_select_own on public.saved_items;
create policy saved_items_select_own on public.saved_items
  for select using (user_id = auth.uid());
drop policy if exists saved_items_insert_own on public.saved_items;
create policy saved_items_insert_own on public.saved_items
  for insert with check (user_id = auth.uid());
drop policy if exists saved_items_update_own on public.saved_items;
create policy saved_items_update_own on public.saved_items
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists saved_items_delete_own on public.saved_items;
create policy saved_items_delete_own on public.saved_items
  for delete using (user_id = auth.uid());

-- annotations: owner CRUD (writes normally come from the enrichment worker via
-- service role; owner write access supports demo seeding and local tooling).
drop policy if exists saved_item_annotations_select_own on public.saved_item_annotations;
create policy saved_item_annotations_select_own on public.saved_item_annotations
  for select using (user_id = auth.uid());
drop policy if exists saved_item_annotations_insert_own on public.saved_item_annotations;
create policy saved_item_annotations_insert_own on public.saved_item_annotations
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.saved_items si
      where si.id = saved_item_id and si.user_id = auth.uid()
    )
  );
drop policy if exists saved_item_annotations_update_own on public.saved_item_annotations;
create policy saved_item_annotations_update_own on public.saved_item_annotations
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists saved_item_annotations_delete_own on public.saved_item_annotations;
create policy saved_item_annotations_delete_own on public.saved_item_annotations
  for delete using (user_id = auth.uid());

-- content_units / extracted_claims: owner read + delete; inserts owner-scoped.
drop policy if exists content_units_select_own on public.content_units;
create policy content_units_select_own on public.content_units
  for select using (user_id = auth.uid());
drop policy if exists content_units_insert_own on public.content_units;
create policy content_units_insert_own on public.content_units
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.saved_items si
      where si.id = saved_item_id and si.user_id = auth.uid()
    )
  );
drop policy if exists content_units_delete_own on public.content_units;
create policy content_units_delete_own on public.content_units
  for delete using (user_id = auth.uid());

drop policy if exists extracted_claims_select_own on public.extracted_claims;
create policy extracted_claims_select_own on public.extracted_claims
  for select using (user_id = auth.uid());
drop policy if exists extracted_claims_insert_own on public.extracted_claims;
create policy extracted_claims_insert_own on public.extracted_claims
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.saved_items si
      where si.id = saved_item_id and si.user_id = auth.uid()
    )
  );
drop policy if exists extracted_claims_delete_own on public.extracted_claims;
create policy extracted_claims_delete_own on public.extracted_claims
  for delete using (user_id = auth.uid());

-- collections: full owner CRUD.
drop policy if exists collections_select_own on public.collections;
create policy collections_select_own on public.collections
  for select using (user_id = auth.uid());
drop policy if exists collections_insert_own on public.collections;
create policy collections_insert_own on public.collections
  for insert with check (user_id = auth.uid());
drop policy if exists collections_update_own on public.collections;
create policy collections_update_own on public.collections
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists collections_delete_own on public.collections;
create policy collections_delete_own on public.collections
  for delete using (user_id = auth.uid());

-- memberships: owner-only, and both sides must belong to the owner.
drop policy if exists collection_memberships_select_own on public.collection_memberships;
create policy collection_memberships_select_own on public.collection_memberships
  for select using (user_id = auth.uid());
drop policy if exists collection_memberships_insert_own on public.collection_memberships;
create policy collection_memberships_insert_own on public.collection_memberships
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.collections c
      where c.id = collection_id and c.user_id = auth.uid()
    )
    and exists (
      select 1 from public.saved_items si
      where si.id = saved_item_id and si.user_id = auth.uid()
    )
  );
drop policy if exists collection_memberships_delete_own on public.collection_memberships;
create policy collection_memberships_delete_own on public.collection_memberships
  for delete using (user_id = auth.uid());

-- exclusions: same ownership shape as memberships.
drop policy if exists collection_exclusions_select_own on public.collection_exclusions;
create policy collection_exclusions_select_own on public.collection_exclusions
  for select using (user_id = auth.uid());
drop policy if exists collection_exclusions_insert_own on public.collection_exclusions;
create policy collection_exclusions_insert_own on public.collection_exclusions
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.collections c
      where c.id = collection_id and c.user_id = auth.uid()
    )
    and exists (
      select 1 from public.saved_items si
      where si.id = saved_item_id and si.user_id = auth.uid()
    )
  );
drop policy if exists collection_exclusions_delete_own on public.collection_exclusions;
create policy collection_exclusions_delete_own on public.collection_exclusions
  for delete using (user_id = auth.uid());

-- user_corrections: owner select/insert/delete.
drop policy if exists user_corrections_select_own on public.user_corrections;
create policy user_corrections_select_own on public.user_corrections
  for select using (user_id = auth.uid());
drop policy if exists user_corrections_insert_own on public.user_corrections;
create policy user_corrections_insert_own on public.user_corrections
  for insert with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.saved_items si
      where si.id = saved_item_id and si.user_id = auth.uid()
    )
  );
drop policy if exists user_corrections_delete_own on public.user_corrections;
create policy user_corrections_delete_own on public.user_corrections
  for delete using (user_id = auth.uid());

-- enrichment_jobs / enrichment_runs / saved_item_embeddings: NO authenticated
-- policies — backend-only. RLS enabled means anon/authenticated see nothing.

-- -----------------------------------------------------------------------------
-- Storage: private bucket for original saved-item assets.
-- Path convention: {user_id}/{saved_item_id}/{asset_name}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('saved-item-assets', 'saved-item-assets', false)
on conflict (id) do update set public = excluded.public;

drop policy if exists saved_item_assets_select_own on storage.objects;
create policy saved_item_assets_select_own on storage.objects
  for select using (
    bucket_id = 'saved-item-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists saved_item_assets_insert_own on storage.objects;
create policy saved_item_assets_insert_own on storage.objects
  for insert with check (
    bucket_id = 'saved-item-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists saved_item_assets_update_own on storage.objects;
create policy saved_item_assets_update_own on storage.objects
  for update using (
    bucket_id = 'saved-item-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists saved_item_assets_delete_own on storage.objects;
create policy saved_item_assets_delete_own on storage.objects
  for delete using (
    bucket_id = 'saved-item-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- -----------------------------------------------------------------------------
-- ensure_default_collections — idempotent per-user defaults.
-- -----------------------------------------------------------------------------
create or replace function public.ensure_default_collections()
returns setof public.collections
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  insert into public.collections (user_id, name, description, type, default_view, system_key, definition_json)
  values
    (v_user, 'View all', 'no filter · all saved items', 'system', 'cards', 'view_all', '{}'::jsonb),
    (v_user, 'Events',   'type: event · card view',     'system', 'cards', 'events',   '{"primaryType":"event"}'::jsonb),
    (v_user, 'Food',     'type: food · card view',      'system', 'cards', 'food',     '{"primaryType":"food"}'::jsonb),
    (v_user, 'Places',   'type: place · map view',      'system', 'map',   'places',   '{"primaryType":"place"}'::jsonb),
    (v_user, 'Reading',  'type: reading · card view',   'system', 'cards', 'reading',  '{"primaryType":"reading"}'::jsonb),
    (v_user, 'Products', 'type: product · card view',   'system', 'cards', 'products', '{"primaryType":"product"}'::jsonb),
    (v_user, 'Unsorted', 'items without a clear collection', 'system', 'cards', 'unsorted', '{}'::jsonb)
  on conflict (user_id, system_key) where system_key is not null do nothing;

  return query
    select * from public.collections
    where user_id = v_user and system_key is not null;
end;
$$;

revoke all on function public.ensure_default_collections() from public;
grant execute on function public.ensure_default_collections() to authenticated;

-- -----------------------------------------------------------------------------
-- save_shared_item — atomic: saved_items row + backend enrichment job +
-- optional manual collection membership. Returns the saved row immediately;
-- nothing here waits on AI.
-- -----------------------------------------------------------------------------
create or replace function public.save_shared_item(
  p_id                      uuid,
  p_source_type             public.saved_item_source_type,
  p_original_asset_path     text default null,
  p_original_url            text default null,
  p_original_shared_text    text default null,
  p_original_thumbnail_path text default null,
  p_source_app              text default null,
  p_original_filename       text default null,
  p_mime_type               text default null,
  p_user_note               text default null,
  p_captured_at             timestamptz default null,
  p_content_hash            text default null,
  p_collection_id           uuid default null
)
returns public.saved_items
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_item public.saved_items;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  insert into public.saved_items (
    id, user_id, source_type,
    original_asset_path, original_url, original_shared_text, original_thumbnail_path,
    source_app, original_filename, mime_type,
    user_note, captured_at, content_hash
  ) values (
    v_id, v_user, p_source_type,
    p_original_asset_path, p_original_url, p_original_shared_text, p_original_thumbnail_path,
    p_source_app, p_original_filename, p_mime_type,
    p_user_note, p_captured_at, p_content_hash
  )
  on conflict (id) do nothing;

  -- Idempotent re-save of the same id returns the existing row (ownership checked).
  select * into v_item from public.saved_items where id = v_id;
  if v_item.user_id is distinct from v_user then
    raise exception 'FORBIDDEN';
  end if;

  insert into public.enrichment_jobs (saved_item_id, user_id)
  values (v_item.id, v_user)
  on conflict (saved_item_id) do nothing;

  if p_collection_id is not null then
    insert into public.collection_memberships (collection_id, saved_item_id, user_id, source)
    select p_collection_id, v_item.id, v_user, 'manual'
    where exists (
      select 1 from public.collections c
      where c.id = p_collection_id and c.user_id = v_user
    )
    on conflict (collection_id, saved_item_id) do nothing;
  end if;

  return v_item;
end;
$$;

revoke all on function public.save_shared_item(
  uuid, public.saved_item_source_type, text, text, text, text, text, text, text, text, timestamptz, text, uuid
) from public;
grant execute on function public.save_shared_item(
  uuid, public.saved_item_source_type, text, text, text, text, text, text, text, text, timestamptz, text, uuid
) to authenticated;

-- -----------------------------------------------------------------------------
-- search_saved_items — the BACKEND owns ranking. Returns ranked saved-item ids
-- with match reasons; the client renders original items in that order.
-- Corrections override annotations when computing the effective type/location.
-- -----------------------------------------------------------------------------
create or replace function public.search_saved_items(
  p_query         text,
  p_collection_id uuid default null,
  p_types         text[] default null,
  p_date_start    timestamptz default null,
  p_date_end      timestamptz default null,
  p_lat           double precision default null,
  p_lng           double precision default null,
  p_radius_km     double precision default null,
  p_source_apps   text[] default null,
  p_limit         integer default 60
)
returns table (
  saved_item_id uuid,
  score real,
  match_reasons text[]
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_query tsquery;
  v_has_query boolean := coalesce(btrim(p_query), '') <> '';
  v_scope_key text;
  v_scope_type public.saved_item_primary_type;
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  if v_has_query then
    v_query := websearch_to_tsquery('english', p_query);
  end if;

  -- Resolve collection scope. System typed collections scope by effective type;
  -- view_all scopes to everything; other collections scope by membership.
  if p_collection_id is not null then
    select c.system_key,
           case c.definition_json ->> 'primaryType'
             when 'event' then 'event'::public.saved_item_primary_type
             when 'food' then 'food'
             when 'place' then 'place'
             when 'reading' then 'reading'
             when 'product' then 'product'
             else null
           end
      into v_scope_key, v_scope_type
      from public.collections c
      where c.id = p_collection_id and c.user_id = v_user;
    if not found then
      raise exception 'NOT_FOUND';
    end if;
  end if;

  return query
  with effective as (
    select
      si.id,
      si.saved_at,
      si.source_app,
      -- Latest 'type' correction wins over the model annotation.
      coalesce(
        (select uc.corrected_value ->> 'primaryType'
           from public.user_corrections uc
           where uc.saved_item_id = si.id and uc.correction_type = 'type'
           order by uc.created_at desc limit 1),
        ann.primary_type::text
      ) as eff_type,
      coalesce(
        (select uc.corrected_value
           from public.user_corrections uc
           where uc.saved_item_id = si.id and uc.correction_type = 'location'
           order by uc.created_at desc limit 1),
        ann.location
      ) as eff_location,
      coalesce(
        (select uc.corrected_value ->> 'start'
           from public.user_corrections uc
           where uc.saved_item_id = si.id and uc.correction_type = 'date'
           order by uc.created_at desc limit 1),
        ann.event_time ->> 'start'
      ) as eff_event_start,
      setweight(to_tsvector('english', coalesce(si.original_shared_text, '')), 'A') ||
      setweight(to_tsvector('english', coalesce(si.user_note, '')), 'A') ||
      setweight(to_tsvector('english', coalesce(si.original_filename, '')), 'B') ||
      setweight(to_tsvector('english', coalesce(si.original_url, '')), 'B') ||
      setweight(to_tsvector('english', coalesce(ann.extracted_text, '')), 'B') ||
      setweight(to_tsvector('english', coalesce(array_to_string(ann.topics, ' '), '')), 'B') ||
      setweight(to_tsvector('english', coalesce(ann.location ->> 'name', '') || ' ' ||
                coalesce(ann.location ->> 'city', '') || ' ' ||
                coalesce(ann.location ->> 'address', '')), 'C') ||
      setweight(to_tsvector('english',
                coalesce((select string_agg(cu.text, ' ') from public.content_units cu
                          where cu.saved_item_id = si.id), '')), 'C')
        as tsv
    from public.saved_items si
    left join public.saved_item_annotations ann on ann.saved_item_id = si.id
    where si.user_id = v_user
  ),
  scoped as (
    select e.* from effective e
    where
      (p_collection_id is null
        or v_scope_key = 'view_all'
        or (v_scope_type is not null and (
              e.eff_type = v_scope_type::text
              or exists (select 1 from public.collection_memberships m
                         where m.collection_id = p_collection_id and m.saved_item_id = e.id)
           ) and not exists (
              select 1 from public.collection_exclusions x
              where x.collection_id = p_collection_id and x.saved_item_id = e.id
           ))
        or (v_scope_type is null and v_scope_key is distinct from 'view_all' and exists (
              select 1 from public.collection_memberships m
              where m.collection_id = p_collection_id and m.saved_item_id = e.id
           ) and not exists (
              select 1 from public.collection_exclusions x
              where x.collection_id = p_collection_id and x.saved_item_id = e.id
           ))
      )
      and (p_types is null or e.eff_type = any (p_types))
      and (p_date_start is null or
           coalesce(nullif(e.eff_event_start, '')::timestamptz, e.saved_at) >= p_date_start)
      and (p_date_end is null or
           coalesce(nullif(e.eff_event_start, '')::timestamptz, e.saved_at) <= p_date_end)
      and (p_source_apps is null or e.source_app = any (p_source_apps))
      and (
        p_lat is null or p_lng is null or p_radius_km is null
        or (
          (e.eff_location ->> 'latitude') is not null
          and (e.eff_location ->> 'longitude') is not null
          and 6371.0 * 2 * asin(sqrt(
              power(sin(radians(((e.eff_location ->> 'latitude')::double precision - p_lat) / 2)), 2)
              + cos(radians(p_lat))
              * cos(radians((e.eff_location ->> 'latitude')::double precision))
              * power(sin(radians(((e.eff_location ->> 'longitude')::double precision - p_lng) / 2)), 2)
            )) <= p_radius_km
        )
      )
  )
  select
    s.id as saved_item_id,
    (case
       when v_has_query then coalesce(ts_rank(s.tsv, v_query), 0)
       else 1.0 / (1.0 + extract(epoch from (now() - s.saved_at)) / 86400.0)
     end)::real as score,
    (select array_remove(array[
       case when v_has_query and s.tsv @@ v_query then 'text_match' end,
       case when p_types is not null then 'type_filter' end,
       case when p_lat is not null and p_radius_km is not null then 'location_filter' end,
       case when p_date_start is not null or p_date_end is not null then 'date_filter' end
     ], null)) as match_reasons
  from scoped s
  where (not v_has_query) or s.tsv @@ v_query
  order by 2 desc, s.saved_at desc
  limit greatest(1, least(coalesce(p_limit, 60), 200));
end;
$$;

revoke all on function public.search_saved_items(
  text, uuid, text[], timestamptz, timestamptz, double precision, double precision, double precision, text[], integer
) from public;
grant execute on function public.search_saved_items(
  text, uuid, text[], timestamptz, timestamptz, double precision, double precision, double precision, text[], integer
) to authenticated;

-- -----------------------------------------------------------------------------
-- Realtime: progressive enrichment updates stream to the client.
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.saved_item_annotations;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.collection_memberships;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.saved_items;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
