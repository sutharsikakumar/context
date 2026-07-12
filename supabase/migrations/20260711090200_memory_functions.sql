-- =============================================================================
-- Migration 0003 — Database functions / RPCs
-- Owner: Agent 1 (database-security-builder)
-- Brief: backend_implementation.md §6 (database functions), §9 (profile engine),
--        state doc §7.1 (LOCKED RPC signatures).
--
-- Functions:
--   * public.haversine_km(...)            -- geo distance helper
--   * public.search_memories_hybrid(...)  -- LOCKED signature (state doc §7.1)
--   * public.apply_preference_evidence(...) -- LOCKED signature
--   * public.record_feedback(...)         -- idempotent feedback recorder
--
-- Security model: all three RPCs are SECURITY DEFINER. To prevent a client from
-- passing another user's id, the effective user is forced to auth.uid() for any
-- non-service-role caller; only the service role (auth.uid() IS NULL, jwt role
-- 'service_role') may operate on an arbitrary p_user_id.
-- =============================================================================

set search_path = public, extensions, pgmq;

-- -----------------------------------------------------------------------------
-- Geo helper (great-circle distance in km). IMMUTABLE for planner/index use.
-- -----------------------------------------------------------------------------
create or replace function public.haversine_km(
  lat1 double precision, lon1 double precision,
  lat2 double precision, lon2 double precision
) returns double precision
language sql
immutable
parallel safe
as $$
  select 2 * 6371 * asin(sqrt(
    power(sin(radians((lat2 - lat1) / 2)), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) *
    power(sin(radians((lon2 - lon1) / 2)), 2)
  ));
$$;

-- -----------------------------------------------------------------------------
-- search_memories_hybrid — LOCKED signature (state doc §7.1)
--
-- Score = w_vector * vector_similarity
--       + w_fulltext * normalized_full_text_rank
--       + w_recency  * recency_score          (brief §6; weights are parameters)
--
-- vector_similarity  = max(0, 1 - cosine_distance(embedding, query))  ∈ [0,1]
-- normalized_ft_rank = ts_rank_cd / max(ts_rank_cd over candidate set) ∈ [0,1]
-- recency_score      = 1 / (1 + age_days/30)                          ∈ (0,1]
--
-- Only 'ready'/'needs_review' memories are searchable (review does not block
-- retrieval, brief §8). Missing embedding → vector_similarity = 0 (text still
-- matches). Weights default to the locked HYBRID_SEARCH_WEIGHTS.
-- -----------------------------------------------------------------------------
create or replace function public.search_memories_hybrid(
  p_user_id uuid,
  p_query_text text,
  p_query_embedding vector(768),
  p_limit int default 20,
  p_content_types text[] default null,
  p_source_types text[] default null,
  p_created_after timestamptz default null,
  p_created_before timestamptz default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_radius_km double precision default null,
  p_w_vector numeric default 0.55,
  p_w_fulltext numeric default 0.30,
  p_w_recency numeric default 0.15
) returns table (
  memory_id uuid,
  score numeric,
  vector_similarity numeric,
  fulltext_rank numeric,
  recency_score numeric
)
language plpgsql
stable
security definer
set search_path = public, extensions, pgmq
as $$
declare
  v_user uuid;
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_tsq tsquery := websearch_to_tsquery('english', coalesce(p_query_text, ''));
begin
  -- Force user scope for non-service-role callers.
  if coalesce(auth.role(), '') = 'service_role' then
    v_user := p_user_id;
  else
    v_user := auth.uid();
  end if;
  if v_user is null then
    raise exception 'search_memories_hybrid: unauthorized (no user context)';
  end if;

  return query
  with base as (
    select
      m.id,
      m.created_at,
      case
        when e.embedding is not null
          then greatest(0, 1 - (e.embedding <=> p_query_embedding))::numeric
        else 0::numeric
      end as vsim,
      case
        when v_tsq is null then 0::numeric
        else ts_rank_cd(m.search_tsv, v_tsq)::numeric
      end as ft_raw,
      (1.0 / (1.0 + (extract(epoch from (now() - m.created_at)) / 86400.0) / 30.0))::numeric as recency
    from public.memories m
    left join public.memory_embeddings e on e.memory_id = m.id
    where m.user_id = v_user
      and m.status in ('ready', 'needs_review')
      and (p_content_types is null or m.content_type = any (p_content_types))
      and (p_source_types is null or m.source_type::text = any (p_source_types))
      and (p_created_after is null or m.created_at >= p_created_after)
      and (p_created_before is null or m.created_at <= p_created_before)
      and (
        p_latitude is null or p_longitude is null or p_radius_km is null
        or (
          (m.extraction #>> '{location,latitude}') is not null
          and (m.extraction #>> '{location,longitude}') is not null
          and public.haversine_km(
                p_latitude, p_longitude,
                (m.extraction #>> '{location,latitude}')::double precision,
                (m.extraction #>> '{location,longitude}')::double precision
              ) <= p_radius_km
        )
      )
  ),
  norm as (
    select b.*, nullif(max(b.ft_raw) over (), 0) as max_ft
    from base b
  )
  select
    n.id as memory_id,
    (p_w_vector * n.vsim
      + p_w_fulltext * (case when n.max_ft is null then 0 else n.ft_raw / n.max_ft end)
      + p_w_recency * n.recency)::numeric as score,
    n.vsim as vector_similarity,
    (case when n.max_ft is null then 0 else n.ft_raw / n.max_ft end)::numeric as fulltext_rank,
    n.recency as recency_score
  from norm n
  order by score desc, n.created_at desc
  limit v_limit;
end;
$$;

-- -----------------------------------------------------------------------------
-- apply_preference_evidence — LOCKED signature (state doc §7.1)
--
-- Applies the current preference_evidence for one memory to profile_beliefs.
-- Implemented as a full recompute from the complete evidence history of every
-- belief key touched by this memory. This makes the operation IDEMPOTENT: it may
-- be called any number of times (e.g. on reprocessing) without multiplying a
-- belief's influence (brief §9 idempotency).
--
-- Belief key = (user_id, facet, normalized_attribute, context_hash).
-- Short/long-term scores use the locked EMA factors (alpha=0.35, beta=0.08).
-- Status ladder (deterministic, brief §9):
--   candidate → emerging (>=3 supporting over >=2 days)
--             → active   (>=5 supporting over >=3 days, avg ownership >=0.70)
--   contradicting + supporting        → contested
--   |short-long| > 0.40 with >=3 supp → shifting
--   existing rejected_by_user         → preserved (no auto reactivation)
-- -----------------------------------------------------------------------------
create or replace function public.apply_preference_evidence(
  p_user_id uuid,
  p_memory_id uuid
) returns void
language plpgsql
security definer
set search_path = public, extensions, pgmq
as $$
declare
  v_user uuid;
  k record;   -- distinct belief key
  ev record;  -- one evidence row during the EMA fold
  v_short numeric;
  v_long numeric;
  v_supporting int;
  v_contradicting int;
  v_sum_ownership numeric;
  v_n int;
  v_avg_ownership numeric;
  v_distinct_days int;
  v_first timestamptz;
  v_last timestamptz;
  v_attribute text;
  v_context jsonb;
  v_drift numeric;
  v_status public.profile_belief_status;
  v_existing_status public.profile_belief_status;
  v_confidence numeric;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    v_user := p_user_id;
  else
    v_user := auth.uid();
  end if;
  if v_user is null then
    raise exception 'apply_preference_evidence: unauthorized (no user context)';
  end if;

  -- Iterate the distinct belief keys this memory contributed evidence to.
  for k in
    select distinct facet, normalized_attribute, context_hash
    from public.preference_evidence
    where user_id = v_user and memory_id = p_memory_id
  loop
    v_short := 0; v_long := 0;
    v_supporting := 0; v_contradicting := 0;
    v_sum_ownership := 0; v_n := 0;
    v_first := null; v_last := null;
    v_attribute := null; v_context := '{}'::jsonb;

    -- Fold the entire evidence history for this key in chronological order.
    for ev in
      select *
      from public.preference_evidence
      where user_id = v_user
        and facet = k.facet
        and normalized_attribute = k.normalized_attribute
        and context_hash = k.context_hash
      order by created_at asc, id asc
    loop
      v_short := 0.35 * ev.computed_weight + 0.65 * v_short;
      v_long  := 0.08 * ev.computed_weight + 0.92 * v_long;
      if ev.computed_weight > 0 then
        v_supporting := v_supporting + 1;
      elsif ev.computed_weight < 0 then
        v_contradicting := v_contradicting + 1;
      end if;
      v_sum_ownership := v_sum_ownership + ev.ownership_confidence;
      v_n := v_n + 1;
      v_first := least(coalesce(v_first, ev.created_at), ev.created_at);
      v_last  := greatest(coalesce(v_last, ev.created_at), ev.created_at);
      v_attribute := ev.attribute;      -- keep last-seen raw attribute
      v_context := ev.context;          -- keep last-seen context (same hash)
    end loop;

    if v_n = 0 then
      continue;  -- all evidence for this key removed; nothing to write
    end if;

    v_avg_ownership := v_sum_ownership / v_n;
    select count(distinct (created_at at time zone 'UTC')::date)
      into v_distinct_days
      from public.preference_evidence
      where user_id = v_user
        and facet = k.facet
        and normalized_attribute = k.normalized_attribute
        and context_hash = k.context_hash;

    -- Existing status (preserve user rejection).
    select status into v_existing_status
      from public.profile_beliefs
      where user_id = v_user
        and facet = k.facet
        and normalized_attribute = k.normalized_attribute
        and context_hash = k.context_hash;

    if v_existing_status = 'rejected_by_user' then
      v_status := 'rejected_by_user';
    else
      v_status := 'candidate';
      if v_supporting >= 3 and v_distinct_days >= 2 then
        v_status := 'emerging';
      end if;
      if v_supporting >= 5 and v_distinct_days >= 3 and v_avg_ownership >= 0.70 then
        v_status := 'active';
      end if;
      if v_contradicting > 0 and v_supporting > 0
         and v_status in ('candidate', 'emerging') then
        v_status := 'contested';
      end if;
      v_drift := abs(v_short - v_long);
      if v_drift > 0.40 and v_supporting >= 3 then
        v_status := 'shifting';
      end if;
    end if;

    -- Confidence: magnitude of the durable (long-term) signal, tempered by the
    -- share of supporting vs contradicting evidence. Clamped to [0,1].
    v_confidence := least(1.0, greatest(0.0,
      abs(v_long) * (v_supporting::numeric / (v_supporting + v_contradicting + 1))
    ));

    insert into public.profile_beliefs (
      user_id, facet, attribute, normalized_attribute, context,
      short_term_score, long_term_score, confidence, status,
      supporting_evidence_count, contradicting_evidence_count,
      first_observed_at, last_observed_at
    ) values (
      v_user, k.facet, v_attribute, k.normalized_attribute, v_context,
      v_short, v_long, v_confidence, v_status,
      v_supporting, v_contradicting,
      v_first, v_last
    )
    on conflict (user_id, facet, normalized_attribute, context_hash)
    do update set
      attribute                    = excluded.attribute,
      context                      = excluded.context,
      short_term_score             = excluded.short_term_score,
      long_term_score              = excluded.long_term_score,
      confidence                   = excluded.confidence,
      status                       = excluded.status,
      supporting_evidence_count    = excluded.supporting_evidence_count,
      contradicting_evidence_count = excluded.contradicting_evidence_count,
      first_observed_at            = excluded.first_observed_at,
      last_observed_at             = excluded.last_observed_at,
      updated_at                   = now();
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- record_feedback — idempotent feedback recorder (brief §6.3, §9 user feedback)
--
-- Inserts a feedback_events row (idempotent on (user_id, idempotency_key) when a
-- key is supplied) and applies deterministic side effects:
--   profile_confirmed  → belief status 'active', confidence bumped
--   profile_rejected   → belief status 'rejected_by_user'
--   saved_for_someone_else → neutralize this memory's evidence, recompute beliefs
-- Returns the feedback_events.id (existing id on idempotent replay).
-- -----------------------------------------------------------------------------
create or replace function public.record_feedback(
  p_user_id uuid,
  p_event_type text,
  p_memory_id uuid default null,
  p_belief_id uuid default null,
  p_payload jsonb default '{}',
  p_idempotency_key text default null
) returns uuid
language plpgsql
security definer
set search_path = public, extensions, pgmq
as $$
declare
  v_user uuid;
  v_id uuid;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    v_user := p_user_id;
  else
    v_user := auth.uid();
  end if;
  if v_user is null then
    raise exception 'record_feedback: unauthorized (no user context)';
  end if;

  -- Idempotent replay: return the existing event if the key was already used.
  if p_idempotency_key is not null then
    select id into v_id
      from public.feedback_events
      where user_id = v_user and idempotency_key = p_idempotency_key;
    if found then
      return v_id;
    end if;
  end if;

  insert into public.feedback_events (
    user_id, memory_id, belief_id, event_type, payload, idempotency_key
  ) values (
    v_user, p_memory_id, p_belief_id, p_event_type,
    coalesce(p_payload, '{}'::jsonb), p_idempotency_key
  )
  returning id into v_id;

  -- Deterministic side effects.
  if p_event_type = 'profile_confirmed' and p_belief_id is not null then
    update public.profile_beliefs
      set status = 'active',
          confidence = greatest(confidence, 0.90),
          last_observed_at = now(),
          updated_at = now()
      where id = p_belief_id and user_id = v_user;

  elsif p_event_type = 'profile_rejected' and p_belief_id is not null then
    update public.profile_beliefs
      set status = 'rejected_by_user',
          updated_at = now()
      where id = p_belief_id and user_id = v_user;

  elsif p_event_type = 'saved_for_someone_else' and p_memory_id is not null then
    -- Zero profile impact: neutralize this memory's evidence, then recompute.
    update public.preference_evidence
      set computed_weight = 0
      where user_id = v_user and memory_id = p_memory_id;
    perform public.apply_preference_evidence(v_user, p_memory_id);
  end if;

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Execute grants.
--   search_memories_hybrid : authenticated (scoped to auth.uid) + service_role
--   apply_preference_evidence : service_role only (pipeline internal)
--   record_feedback : authenticated (scoped) + service_role
-- -----------------------------------------------------------------------------
revoke all on function public.search_memories_hybrid(
  uuid, text, vector, int, text[], text[], timestamptz, timestamptz,
  double precision, double precision, double precision, numeric, numeric, numeric
) from public;
grant execute on function public.search_memories_hybrid(
  uuid, text, vector, int, text[], text[], timestamptz, timestamptz,
  double precision, double precision, double precision, numeric, numeric, numeric
) to authenticated, service_role;

revoke all on function public.apply_preference_evidence(uuid, uuid) from public;
grant execute on function public.apply_preference_evidence(uuid, uuid) to service_role;

revoke all on function public.record_feedback(uuid, text, uuid, uuid, jsonb, text) from public;
grant execute on function public.record_feedback(uuid, text, uuid, uuid, jsonb, text)
  to authenticated, service_role;

grant execute on function public.haversine_km(
  double precision, double precision, double precision, double precision
) to authenticated, service_role;
