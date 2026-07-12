# MVP Implementation State

> Coordination source of truth for the Day 1 MVP build. Maintained by the lead
> orchestrator (Claude Fable). Implementation agents MUST read this file and
> `backend_implementation.md` (the full brief, repo root) before writing code,
> and MUST stay within their assigned file ownership.

Last updated: 2026-07-12 (Wave 1 integrated; Wave 2 review fixes applied;
backend smoke test passing end-to-end on the local stack with the fake
provider — see docs/MVP_SMOKE_TEST.md. Queue access goes through the
service-role-only `public.pgmq_send/read/archive` wrappers from migration
0004; derived tables are client-read-only; feedback flows through the
`record_feedback` RPC.)

## 1. Current architecture (as found + foundation added by orchestrator)

The repository was **empty** at the start of this task (no commits, no app
code). Per brief §3, the default architecture was adopted and the orchestrator
scaffolded the foundation:

- **Client:** Expo SDK 57, expo-router (routes under `src/app/`), React Native
  0.86, React 19, TypeScript ~6.0 strict. Default template design system:
  `src/components/` (themed-text, themed-view, ui/*), `src/constants/theme.ts`,
  `src/hooks/use-color-scheme|use-theme`. **Preserve this design system.**
- **Backend:** Supabase (initialized: `supabase/config.toml`, project_id
  `context`). Postgres + Auth + Storage + Edge Functions (Deno) + pgmq +
  pgvector. No migrations exist yet.
- **Tests:** vitest (node-side). Edge Function logic must be written so pure
  logic lives in importable modules testable by vitest (no Deno-only APIs in
  pure logic; use `fetch`/standard APIs or inject dependencies).
- **Lint/typecheck:** `npm run lint` (expo lint), `npm run typecheck`
  (tsc, excludes `supabase/functions` which are Deno).
- **AI:** provider abstraction only. Default Gemini (extraction:
  `$EXTRACTION_MODEL`, embedding: `gemini-embedding-001` @ 768 dims) + a
  deterministic fake provider for all tests. No `GEMINI_API_KEY` is available
  in this environment — everything must prove out end-to-end with the fake
  provider.

## 2. Locked shared contracts

`shared/contracts/{memory,extraction,search,profile,index}.ts` are **LOCKED**.
Only the orchestrator edits them. They compile under both tsc (via
`allowImportingTsExtensions`) and Deno (imports carry `.ts` extensions).
Enums are `as const` arrays → usable for runtime validation without deps.

- Expo imports: `@shared/contracts` (tsconfig path alias).
- Edge Function imports: relative path, e.g.
  `../../../shared/contracts/index.ts`. Note: `supabase functions deploy`
  bundles only files under `supabase/functions/`. Therefore a **sync copy**
  lives at `supabase/functions/_shared/contracts/` — generated, never edited
  by hand. Regenerate with `npm run contracts:sync` (script:
  `cp -R shared/contracts/ supabase/functions/_shared/contracts/`).
  Edge Functions import from `../_shared/contracts/index.ts`.

If you believe a contract is wrong or missing a field, STOP and report it in
your summary instead of editing it.

## 3. Existing conflicts with the specification

- None from prior code (repo was empty).
- The brief's suggested `src/lib/supabase.*` path is adapted to this repo's
  layout: use `src/services/supabase.ts` for client creation.
- Brief suggests `expo lint`: present. Brief suggests vitest: installed.
- Deno is not installed on this machine; the Supabase CLI's bundled runtime is
  used via `supabase functions serve`. Unit tests for function logic run in
  vitest against the extracted pure modules.

## 4. File ownership (LOCKED — do not cross boundaries)

| Owner | Paths (exclusive) |
|---|---|
| **Agent 1: database-security-builder** | `supabase/migrations/**`, `supabase/tests/**` (pgTAP/SQL or documented psql scripts), `docs/MVP_DB_NOTES.md` |
| **Agent 2: ingestion-api-builder** | `supabase/functions/ingest-memory/**`, `supabase/functions/_shared/auth/**`, `supabase/functions/_shared/http/**`, `tests/ingest/**` |
| **Agent 3: processing-profile-builder** | `supabase/functions/process-memory/**`, `supabase/functions/_shared/ai/**`, `supabase/functions/_shared/extraction/**`, `supabase/functions/_shared/profile/**`, `tests/processing/**` |
| **Agent 4: search-retrieval-builder** | `supabase/functions/search-memories/**`, `tests/search/**` |
| **Agent 5: frontend-integration-builder** | `src/services/**`, `src/hooks/memory/**`, `src/components/memory/**`, `src/types/**`, `src/app/**` (memory wiring only), `tests/frontend/**`, `.env.example` |
| **Orchestrator only** | `shared/contracts/**`, `supabase/functions/_shared/contracts/**` (generated), `package.json`, `tsconfig.json`, `app.json`, `supabase/config.toml`, `docs/MVP_IMPLEMENTATION_STATE.md`, `.claude/agents/**` |

Cross-boundary needs (e.g. search agent needs the DB RPC signature) are
resolved by the **interface appendix** (§7 below), not by editing the other
agent's files.

## 5. Verification commands

```bash
npm run typecheck          # tsc over app + shared + tests (not supabase/functions)
npm run lint               # expo lint
npm test                   # vitest run (all tests/**)
npx supabase start         # local stack (Docker required)
npx supabase db reset      # apply all migrations from clean DB
npm run db:types           # regenerate src/types/database.ts
npx supabase functions serve --env-file supabase/.env.local
```

## 6. Environment variables

Frontend (`.env.local`, gitignored; `.env.example` committed):
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` — nothing else.

Backend (`supabase/.env.local`, gitignored): `SUPABASE_URL`,
`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_PROVIDER=gemini|fake`,
`GEMINI_API_KEY`, `EXTRACTION_MODEL`, `EMBEDDING_MODEL`,
`EMBEDDING_DIMENSIONS=768`, `MEMORY_QUEUE_NAME=memory-processing`,
`MAX_PROCESSING_ATTEMPTS=3`, `FETCH_TIMEOUT_MS=8000`,
`MAX_FETCH_BYTES=5000000`.
Note: `supabase functions serve` auto-injects `SUPABASE_URL`,
`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` locally — do not duplicate
them in `supabase/.env.local` (the CLI rejects `SUPABASE_`-prefixed keys in
env files); read them via `Deno.env.get`.

## 7. Interface appendix (locked cross-agent interfaces)

### 7.1 DB RPCs (implemented by Agent 1; consumed by Agents 3 & 4)

```sql
-- Hybrid search. p_user_id is always derived server-side from auth context
-- in RPC-security terms: function is SECURITY INVOKER and relies on RLS,
-- or SECURITY DEFINER with an explicit user filter — Agent 1 documents choice.
create function search_memories_hybrid(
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
  memory_id uuid, score numeric,
  vector_similarity numeric, fulltext_rank numeric, recency_score numeric
);

-- Applies one batch of preference evidence rows to profile_beliefs.
create function apply_preference_evidence(p_user_id uuid, p_memory_id uuid)
  returns void;
```

### 7.2 Queue

pgmq queue name `memory-processing` (created in a migration via
`pgmq.create`). Message payload = `MemoryProcessingMessage` (contract).
Producers use `pgmq.send`; the consumer uses `pgmq.read` with visibility
timeout 60s and `pgmq.archive`/`pgmq.delete`. Service-role only (RLS: no
client access to pgmq schema).

### 7.3 Status transitions (single writer per stage)

`received/uploaded → queued` (ingest fn) → `processing` (processor claim) →
`ready | needs_review | failed` (processor). Frontend never writes `status`.

### 7.4 Storage

Private bucket `memory-assets`; path `{user_id}/{memory_id}/original.{ext}`
and `{user_id}/{memory_id}/thumbnail.{ext}`. Policies enforce first path
segment = `auth.uid()::text`.

### 7.5 Edge Function surface (consumed by Agent 5)

- `POST /functions/v1/ingest-memory` → `CreateMemoryRequest` →
  `CreateMemoryResponse | ApiError`
- `POST /functions/v1/search-memories` → `SearchMemoriesRequest` →
  `SearchMemoriesResponse | ApiError`
- `POST /functions/v1/process-memory` → `{ memoryId?: string }` service/dev
  trigger; also runnable as queue consumer (documented by Agent 3).
- Feedback: Agent 5 writes `feedback_events` directly via supabase-js insert
  (RLS-scoped) and calls RPC `record_feedback` if Agent 1 provides one.

### 7.6 Frontend service surface (Agent 5)

`src/services/memory/` exposes: `createTextMemory`, `createUrlMemory`,
`uploadAssetAndCreateMemory`, `getMemory`, `listMemories`, `searchMemories`,
`submitMemoryFeedback`, `subscribeToMemory` (Realtime with bounded-polling
fallback). Hooks in `src/hooks/memory/`.

## 8. Testing conventions

- All vitest tests under `tests/<area>/*.test.ts`. Pure-logic modules must be
  importable from both Deno (`.ts` ext imports) and vitest.
- Fake providers: deterministic, no network. Extraction fake derives entities
  from simple keyword rules; embedding fake hashes text → 768-dim unit vector.
- RLS tests: SQL scripts under `supabase/tests/` runnable via
  `psql`/`supabase db execute`, or vitest integration tests using two real
  users via local `supabase-js` when the local stack is up.

## 9. Wave plan

- **Wave 1 (parallel, worktree-isolated):** agents 1–5 above.
- **Integration:** orchestrator merges in brief §15 order, fixes conflicts,
  runs full verification.
- **Wave 2 (parallel reviewers):** security-rls-reviewer,
  backend-reliability-reviewer, frontend-integration-reviewer. Read-mostly;
  findings reported, fixes applied by orchestrator.
