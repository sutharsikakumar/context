# MVP Local Setup

Prerequisites: Node 20+, Docker, Supabase CLI (`brew install supabase/tap/supabase`).

## 1. Install and start

```bash
npm install

# Start the local Supabase stack (Postgres, Auth, Storage, Edge runtime)
supabase start

# Apply all migrations from a clean database
supabase db reset
```

`supabase start` prints the local `anon` and `service_role` keys — you need
both below. (Or run `supabase status` any time.)

## 2. Environment files

```bash
cp .env.example .env.local                    # fill in the anon key
cp supabase/.env.example supabase/.env.local  # AI_PROVIDER=fake works keyless
```

`supabase/.env.local` must NOT contain `SUPABASE_`-prefixed variables — the
CLI injects `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`
automatically and rejects them in env files.

## 3. Serve functions and app

```bash
# Terminal A — Edge Functions
supabase functions serve --env-file supabase/.env.local

# Terminal B — Expo
npx expo start
```

## 4. Drive the pipeline

The queue consumer is invoked over HTTP (no scheduler runs locally). After
ingesting something, process the queue manually:

```bash
SERVICE_ROLE=<service_role key>
curl -s -X POST http://127.0.0.1:54321/functions/v1/process-memory \
  -H "Authorization: Bearer $SERVICE_ROLE" \
  -H "Content-Type: application/json" -d '{}'
```

Or process one memory: `-d '{"memoryId":"<uuid>"}'`.

See `MVP_SMOKE_TEST.md` for the full end-to-end walkthrough including user
creation and ingestion curl examples.

## 5. Verify

```bash
npm run typecheck
npm run lint
npm test                     # vitest — fake providers, no network
supabase db reset            # migrations from clean

# RLS cross-user proof (non-destructive; prints "RLS PROOF PASSED")
docker exec -i supabase_db_context psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 -f - < supabase/tests/rls_proof.sql

# Regenerate DB types after changing migrations
npm run db:types
# Re-sync contracts copy after (orchestrator-approved) contract changes
npm run contracts:sync
```

## 6. Real Gemini provider

Set in `supabase/.env.local` (never in the Expo env):

```bash
AI_PROVIDER=gemini
GEMINI_API_KEY=<secret>
```

Restart `supabase functions serve`. Models default to
`EXTRACTION_MODEL=gemini-3.1-flash-lite`, `EMBEDDING_MODEL=gemini-embedding-001`
at 768 dimensions.

## 7. Deploy (hosted project)

```bash
supabase login
supabase link --project-ref <project-ref>
supabase db push

supabase secrets set \
  GEMINI_API_KEY=<secret> \
  AI_PROVIDER=gemini \
  EXTRACTION_MODEL=gemini-3.1-flash-lite \
  EMBEDDING_MODEL=gemini-embedding-001 \
  EMBEDDING_DIMENSIONS=768 \
  MEMORY_QUEUE_NAME=memory-processing \
  MAX_PROCESSING_ATTEMPTS=3

supabase functions deploy ingest-memory
supabase functions deploy process-memory
supabase functions deploy search-memories
```

Then schedule the queue consumer — `process-memory` drains one batch per
invocation, so create a pg_cron job (SQL editor) that invokes it every
minute with the service-role key via `pg_net`, or use the dashboard's
Cron integration pointing at the function. Confirm the `memory-assets`
bucket is private and the `memory-processing` queue exists (both are created
by the migrations).
