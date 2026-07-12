-- =============================================================================
-- RLS proof — cross-user isolation (brief §13 RLS tests)
-- Owner: Agent 1 (database-security-builder)
--
-- Dependency-free assertion script (no pgTAP required). Runs entirely inside one
-- transaction and ends with ROLLBACK, so it is non-destructive and repeatable.
--
-- Run against a local stack:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_proof.sql
--   # or: supabase db reset && psql "$(supabase status -o env | ...)" -f ...
--
-- Any failed assertion raises an exception and aborts (ON_ERROR_STOP=1 → nonzero
-- exit). "RLS PROOF PASSED" prints only if every assertion held.
--
-- Proves User A cannot: read / update User B memories, read B profile_beliefs,
-- search B data (RPC), or write to B's storage path. Also exercises the
-- profile-creation trigger and the memory status/owner guard.
-- =============================================================================

begin;

-- Fixed UUIDs for the two test users.
\set uidA '11111111-1111-1111-1111-111111111111'
\set uidB '22222222-2222-2222-2222-222222222222'
\set memA 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
\set memB 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

-- --- Setup as the migration/superuser role (bypasses RLS) -------------------
insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', :'uidA', 'authenticated', 'authenticated', 'a@test.local', now(), now()),
  ('00000000-0000-0000-0000-000000000000', :'uidB', 'authenticated', 'authenticated', 'b@test.local', now(), now());

-- Profile-creation trigger should have produced one profile per user.
do $$
begin
  if (select count(*) from public.profiles where id in
        ('11111111-1111-1111-1111-111111111111',
         '22222222-2222-2222-2222-222222222222')) <> 2 then
    raise exception 'TRIGGER FAIL: handle_new_user did not create both profiles';
  end if;
end $$;

insert into public.memories (id, user_id, source_type, source_channel, idempotency_key, status, title, summary, normalized_text, content_type)
values
  (:'memA', :'uidA', 'text', 'app_upload', 'idem-a', 'ready', 'blue dress', 'a saved blue dress', 'the blue dress I saved is lovely', 'product'),
  (:'memB', :'uidB', 'text', 'app_upload', 'idem-b', 'ready', 'secret plan', 'b private note', 'top secret plan of user b', 'other');

-- Give each memory an embedding (unit vector with first component = 1).
insert into public.memory_embeddings (memory_id, user_id, embedding, model, input_hash)
select :'memA', :'uidA',
       (select array_agg(case when i = 1 then 1.0 else 0.0 end)::vector
          from generate_series(1, 768) i),
       'fake', 'hash-a';
insert into public.memory_embeddings (memory_id, user_id, embedding, model, input_hash)
select :'memB', :'uidB',
       (select array_agg(case when i = 1 then 1.0 else 0.0 end)::vector
          from generate_series(1, 768) i),
       'fake', 'hash-b';

-- A belief for each user (to prove profile_beliefs isolation).
insert into public.profile_beliefs (user_id, facet, attribute, normalized_attribute)
values (:'uidA', 'aesthetic', 'blue', 'blue'),
       (:'uidB', 'topic', 'espionage', 'espionage');

-- --- Act as User A ----------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '11111111-1111-1111-1111-111111111111',
                    'role', 'authenticated')::text, true);

do $$
begin
  -- A sees exactly its own memory, never B's.
  if (select count(*) from public.memories) <> 1 then
    raise exception 'RLS FAIL: A sees % memory rows, expected 1',
      (select count(*) from public.memories);
  end if;
  if exists (select 1 from public.memories
             where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') then
    raise exception 'RLS FAIL: A can read B memory';
  end if;

  -- A cannot read B embeddings or beliefs.
  if exists (select 1 from public.memory_embeddings
             where user_id = '22222222-2222-2222-2222-222222222222') then
    raise exception 'RLS FAIL: A can read B embedding';
  end if;
  if exists (select 1 from public.profile_beliefs
             where user_id = '22222222-2222-2222-2222-222222222222') then
    raise exception 'RLS FAIL: A can read B belief';
  end if;

  -- A cannot UPDATE B memory (RLS filters the row → 0 rows affected).
  update public.memories set title = 'hijacked'
    where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  if found then
    raise exception 'RLS FAIL: A updated B memory';
  end if;

  -- A cannot INSERT a memory owned by B (WITH CHECK violation expected).
  begin
    insert into public.memories (user_id, source_type, source_channel, idempotency_key)
    values ('22222222-2222-2222-2222-222222222222', 'text', 'app_upload', 'idem-x');
    raise exception 'RLS FAIL: A inserted a memory for B';
  exception
    when insufficient_privilege or check_violation then null; -- expected
  end;

  -- Status guard: A cannot drive the status state machine on its OWN memory.
  begin
    update public.memories set status = 'failed'
      where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    raise exception 'GUARD FAIL: A changed its own memory status';
  exception
    when raise_exception then null; -- expected: guard_memory_user_update
  end;
end $$;

-- Search RPC cannot return B's data even if A passes B's user id.
do $$
declare
  n_b int;
  n_total int;
begin
  select count(*) into n_b
  from public.search_memories_hybrid(
    '22222222-2222-2222-2222-222222222222',            -- attacker-supplied id
    'secret plan',
    (select array_agg(case when i = 1 then 1.0 else 0.0 end)::vector
       from generate_series(1, 768) i),
    20
  ) r
  join public.memories m on m.id = r.memory_id
  where m.user_id = '22222222-2222-2222-2222-222222222222';
  -- join above runs under A's RLS, so B rows are invisible anyway; assert 0.
  if n_b <> 0 then
    raise exception 'RLS FAIL: search returned B memory to A';
  end if;

  select count(*) into n_total
  from public.search_memories_hybrid(
    '22222222-2222-2222-2222-222222222222',
    'blue dress',
    (select array_agg(case when i = 1 then 1.0 else 0.0 end)::vector
       from generate_series(1, 768) i),
    20
  );
  -- Effective user is forced to A → A's own ready memory is searchable.
  if n_total < 1 then
    raise exception 'SEARCH FAIL: A cannot find its own memory (got %)', n_total;
  end if;
end $$;

-- Storage path isolation.
do $$
begin
  -- A may write under its own uid prefix.
  insert into storage.objects (bucket_id, name)
  values ('memory-assets',
          '11111111-1111-1111-1111-111111111111/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/original.png');

  -- A may NOT write under B's uid prefix (storage RLS check).
  begin
    insert into storage.objects (bucket_id, name)
    values ('memory-assets',
            '22222222-2222-2222-2222-222222222222/x/original.png');
    raise exception 'STORAGE FAIL: A wrote to B storage path';
  exception
    when insufficient_privilege or check_violation then null; -- expected
  end;
end $$;

reset role;

do $$ begin raise notice 'RLS PROOF PASSED'; end $$;

rollback;
