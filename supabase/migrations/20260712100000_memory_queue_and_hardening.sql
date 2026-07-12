-- =============================================================================
-- Migration 0004 — Queue API wrappers + Wave 2 hardening
-- Owner: orchestrator (integration fixes from Wave 2 review)
--
-- Contents:
--   A. public pgmq wrapper RPCs (service_role only) — PostgREST does not expose
--      the pgmq schema, so producers/consumers call these instead.
--   B. apply_preference_evidence rewritten to match the locked TS reference
--      implementation (_shared/profile/promotion.ts) exactly: supporting-only
--      day counts and ownership averages, tail-repeated gate on `shifting`,
--      contested at >=3 supporting / >=2 contradicting, mirror status order,
--      volume*ownership confidence, strong-new-evidence escape from
--      rejected_by_user.
--   C. record_feedback extended: visited/completed/purchased/marked useful/not
--      relevant now create action-typed preference evidence and recompute the
--      affected beliefs.
--   D. Derived/pipeline tables become read-only for clients (integrity of the
--      promotion engine): entities, topics, embeddings, evidence, beliefs.
--   E. memories update guard: clients may change only correction fields.
-- =============================================================================

set search_path = public, extensions, pgmq;

-- -----------------------------------------------------------------------------
-- A. pgmq wrappers — SECURITY DEFINER, executable by service_role ONLY.
--    Never grant these to anon/authenticated: that would hand clients the queue.
-- -----------------------------------------------------------------------------
create or replace function public.pgmq_send(
  p_queue_name text,
  p_message jsonb,
  p_delay integer default 0
) returns bigint
language sql
security definer
set search_path = pgmq, public
as $$
  select * from pgmq.send(p_queue_name, p_message, p_delay) limit 1;
$$;

create or replace function public.pgmq_read(
  p_queue_name text,
  p_vt integer,
  p_qty integer
) returns setof pgmq.message_record
language sql
security definer
set search_path = pgmq, public
as $$
  select * from pgmq.read(p_queue_name, p_vt, p_qty);
$$;

create or replace function public.pgmq_archive(
  p_queue_name text,
  p_msg_id bigint
) returns boolean
language sql
security definer
set search_path = pgmq, public
as $$
  select pgmq.archive(p_queue_name, p_msg_id);
$$;

revoke all on function public.pgmq_send(text, jsonb, integer) from public, anon, authenticated;
revoke all on function public.pgmq_read(text, integer, integer) from public, anon, authenticated;
revoke all on function public.pgmq_archive(text, bigint) from public, anon, authenticated;
grant execute on function public.pgmq_send(text, jsonb, integer) to service_role;
grant execute on function public.pgmq_read(text, integer, integer) to service_role;
grant execute on function public.pgmq_archive(text, bigint) to service_role;

-- -----------------------------------------------------------------------------
-- B. apply_preference_evidence — full recompute, aligned with promotion.ts.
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
  k record;
  ev record;
  v_short numeric;
  v_long numeric;
  v_supporting int;
  v_contradicting int;
  v_own_sum numeric;            -- ownership sum over SUPPORTING evidence only
  v_supporting_days int;
  v_day_seen date[];
  v_day date;
  v_recent_positive int;        -- consecutive positive tail (recentRepeated)
  v_first timestamptz;
  v_last timestamptz;
  v_attribute text;
  v_context jsonb;
  v_avg_ownership numeric;
  v_drift numeric;
  v_status public.profile_belief_status;
  v_existing_status public.profile_belief_status;
  v_existing_updated timestamptz;
  v_has_strong_new boolean;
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

  for k in
    select distinct facet, normalized_attribute, context_hash
    from public.preference_evidence
    where user_id = v_user and memory_id = p_memory_id
  loop
    v_short := 0; v_long := 0;
    v_supporting := 0; v_contradicting := 0;
    v_own_sum := 0; v_day_seen := '{}';
    v_recent_positive := 0;
    v_first := null; v_last := null;
    v_attribute := null; v_context := '{}'::jsonb;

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
        v_own_sum := v_own_sum + least(1, greatest(0, ev.ownership_confidence));
        v_day := (ev.created_at at time zone 'UTC')::date;
        if not (v_day = any (v_day_seen)) then
          v_day_seen := v_day_seen || v_day;
        end if;
        v_recent_positive := v_recent_positive + 1;
      else
        if ev.polarity = -1 or ev.computed_weight < 0 then
          v_contradicting := v_contradicting + 1;
        end if;
        v_recent_positive := 0;
      end if;
      v_first := least(coalesce(v_first, ev.created_at), ev.created_at);
      v_last  := greatest(coalesce(v_last, ev.created_at), ev.created_at);
      v_attribute := ev.attribute;
      v_context := ev.context;
    end loop;

    if v_first is null then
      continue;
    end if;

    v_supporting_days := coalesce(array_length(v_day_seen, 1), 0);
    v_avg_ownership := case when v_supporting = 0 then 0 else v_own_sum / v_supporting end;
    v_drift := abs(v_short - v_long);

    select status, updated_at into v_existing_status, v_existing_updated
      from public.profile_beliefs
      where user_id = v_user
        and facet = k.facet
        and normalized_attribute = k.normalized_attribute
        and context_hash = k.context_hash;

    -- Sticky rejection: only NEW strong supporting evidence (weight >= 0.6,
    -- observed after the rejection) reopens the belief (brief §9).
    if v_existing_status = 'rejected_by_user' then
      select exists (
        select 1 from public.preference_evidence
        where user_id = v_user
          and facet = k.facet
          and normalized_attribute = k.normalized_attribute
          and context_hash = k.context_hash
          and computed_weight >= 0.6
          and created_at > coalesce(v_existing_updated, 'epoch'::timestamptz)
      ) into v_has_strong_new;
      if not v_has_strong_new then
        v_status := 'rejected_by_user';
      else
        v_status := 'emerging';
      end if;
    else
      -- Mirror order: contested → shifting → active → emerging → candidate.
      if v_supporting >= 3 and v_contradicting >= 2 then
        v_status := 'contested';
      elsif v_drift >= 0.40 and v_recent_positive >= 2 and v_supporting >= 3 then
        v_status := 'shifting';
      elsif v_supporting >= 5 and v_supporting_days >= 3 and v_avg_ownership >= 0.70 then
        v_status := 'active';
      elsif v_supporting >= 3 and v_supporting_days >= 2 then
        v_status := 'emerging';
      else
        v_status := 'candidate';
      end if;
    end if;

    -- Confidence = min(1, supporting/5) * avgOwnership, clamped (promotion.ts).
    v_confidence := least(1.0, greatest(0.0,
      least(1.0, v_supporting::numeric / 5.0) * v_avg_ownership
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
-- C. record_feedback — now maps strong user actions to preference evidence.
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
  v_action text;
  v_weight numeric;
  v_polarity smallint;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    v_user := p_user_id;
  else
    v_user := auth.uid();
  end if;
  if v_user is null then
    raise exception 'record_feedback: unauthorized (no user context)';
  end if;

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

  -- Belief-level explicit signals.
  if p_event_type = 'profile_confirmed' and p_belief_id is not null then
    update public.profile_beliefs
      set status = 'active',
          confidence = greatest(confidence, 0.90),
          last_observed_at = now(),
          updated_at = now()
      where id = p_belief_id and user_id = v_user;
    return v_id;
  elsif p_event_type = 'profile_rejected' and p_belief_id is not null then
    update public.profile_beliefs
      set status = 'rejected_by_user',
          updated_at = now()
      where id = p_belief_id and user_id = v_user;
    return v_id;
  elsif p_event_type = 'saved_for_someone_else' and p_memory_id is not null then
    update public.preference_evidence
      set computed_weight = 0
      where user_id = v_user and memory_id = p_memory_id;
    perform public.apply_preference_evidence(v_user, p_memory_id);
    return v_id;
  end if;

  -- Memory-level action signals → action-typed evidence (locked weights, §9).
  v_action := null;
  if p_event_type in ('visited', 'completed') then
    v_action := 'visited_or_completed'; v_weight := 1.00; v_polarity := 1;
  elsif p_event_type = 'purchased' then
    v_action := 'purchased'; v_weight := 1.00; v_polarity := 1;
  elsif p_event_type = 'memory_marked_useful' then
    v_action := 'marked_interested'; v_weight := 0.65; v_polarity := 1;
  elsif p_event_type = 'memory_marked_not_relevant' then
    v_action := 'marked_not_interested'; v_weight := 0.85; v_polarity := -1;
  end if;

  if v_action is not null and p_memory_id is not null then
    -- Mirror this memory's existing belief keys with the stronger action type.
    -- source reliability = 1.0; unique key (memory, facet, attr, ctx, action)
    -- makes replays no-ops.
    insert into public.preference_evidence (
      user_id, memory_id, facet, attribute, normalized_attribute,
      polarity, context, interest_owner, save_intent, action_type,
      action_weight, extraction_confidence, ownership_confidence,
      intent_confidence, computed_weight
    )
    select distinct on (pe.facet, pe.normalized_attribute, pe.context_hash)
      v_user, p_memory_id, pe.facet, pe.attribute, pe.normalized_attribute,
      v_polarity, pe.context, pe.interest_owner, pe.save_intent, v_action,
      v_weight, pe.extraction_confidence, pe.ownership_confidence,
      pe.intent_confidence,
      least(1, greatest(-1,
        v_polarity * v_weight * pe.extraction_confidence
        * pe.ownership_confidence * pe.intent_confidence
      ))
    from public.preference_evidence pe
    where pe.user_id = v_user and pe.memory_id = p_memory_id
    order by pe.facet, pe.normalized_attribute, pe.context_hash, pe.created_at desc
    on conflict (memory_id, facet, normalized_attribute, context_hash, action_type)
      do nothing;

    perform public.apply_preference_evidence(v_user, p_memory_id);
  end if;

  return v_id;
end;
$$;

-- Grants unchanged in shape (signature identical to migration 0003).

-- -----------------------------------------------------------------------------
-- D. Derived/pipeline tables: clients read, only the pipeline writes.
--    (Feedback flows through record_feedback; memories/profiles keep their
--    existing client policies.)
-- -----------------------------------------------------------------------------
drop policy if exists memory_entities_insert_own on public.memory_entities;
drop policy if exists memory_entities_update_own on public.memory_entities;
drop policy if exists memory_entities_delete_own on public.memory_entities;
drop policy if exists memory_topics_insert_own on public.memory_topics;
drop policy if exists memory_topics_update_own on public.memory_topics;
drop policy if exists memory_topics_delete_own on public.memory_topics;
drop policy if exists memory_embeddings_insert_own on public.memory_embeddings;
drop policy if exists memory_embeddings_update_own on public.memory_embeddings;
drop policy if exists memory_embeddings_delete_own on public.memory_embeddings;
drop policy if exists preference_evidence_insert_own on public.preference_evidence;
drop policy if exists preference_evidence_update_own on public.preference_evidence;
drop policy if exists preference_evidence_delete_own on public.preference_evidence;
drop policy if exists profile_beliefs_insert_own on public.profile_beliefs;
drop policy if exists profile_beliefs_update_own on public.profile_beliefs;
drop policy if exists profile_beliefs_delete_own on public.profile_beliefs;

revoke insert, update, delete
  on public.memory_entities,
     public.memory_topics,
     public.memory_embeddings,
     public.preference_evidence,
     public.profile_beliefs
  from authenticated;

-- -----------------------------------------------------------------------------
-- E. memories update guard: whitelist correction fields for client updates.
--    Clients may change: title, summary, content_type, needs_review, raw_text,
--    capture_context (plus updated_at via trigger). Everything else is
--    pipeline-owned.
-- -----------------------------------------------------------------------------
create or replace function public.guard_memory_user_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is not null then
    if new.user_id              is distinct from old.user_id
    or new.status               is distinct from old.status
    or new.source_type          is distinct from old.source_type
    or new.source_channel       is distinct from old.source_channel
    or new.source_url           is distinct from old.source_url
    or new.canonical_url        is distinct from old.canonical_url
    or new.asset_path           is distinct from old.asset_path
    or new.mime_type            is distinct from old.mime_type
    or new.original_filename    is distinct from old.original_filename
    or new.content_hash         is distinct from old.content_hash
    or new.idempotency_key      is distinct from old.idempotency_key
    or new.normalized_text      is distinct from old.normalized_text
    or new.extraction           is distinct from old.extraction
    or new.overall_confidence   is distinct from old.overall_confidence
    or new.failure_code         is distinct from old.failure_code
    or new.failure_message      is distinct from old.failure_message
    or new.processing_attempts  is distinct from old.processing_attempts
    or new.client_created_at    is distinct from old.client_created_at
    or new.created_at           is distinct from old.created_at
    or new.processed_at         is distinct from old.processed_at
    then
      raise exception 'memories: only correction fields (title, summary, content_type, needs_review, raw_text, capture_context) may be updated by the client';
    end if;
  end if;
  return new;
end;
$$;
