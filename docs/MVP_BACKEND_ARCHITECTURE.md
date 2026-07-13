# MVP Backend Architecture

How the Day 1 memory backend fits together. For setup see
`MVP_LOCAL_SETUP.md`; for the end-to-end walkthrough see `MVP_SMOKE_TEST.md`.
For an illustrated tour of the whole system (client included), open
`ARCHITECTURE_WALKTHROUGH.html` in a browser.

## Overview

```text
Expo app (src/services/memory)
        │  authenticated supabase-js + Edge Function calls
        ▼
POST /functions/v1/ingest-memory          ── validates, canonicalizes URL,
        │                                    idempotent insert, content hash
        ├── storage: memory-assets (private, {user_id}/{memory_id}/…)
        ├── row: public.memories (status → queued)
        └── pgmq.send → queue 'memory-processing'
                          │
POST /functions/v1/process-memory         ── service-role only
        │   (queue consumer batch, or manual { memoryId } dev trigger)
        ▼
  16-stage pipeline (pipeline.ts)
        ├── modality routing: text / web_url (SSRF-guarded metadata fetch) /
        │   instagram / youtube / image (multimodal) / video (partial)
        ├── ExtractionProvider → strict MemoryExtraction JSON (validated)
        ├── entities + topics (transactional replace)
        ├── EmbeddingProvider → vector(768), upsert keyed on input_hash
        ├── preference_evidence (gated by attribution rules)
        ├── apply_preference_evidence RPC → profile_beliefs
        ├── status → ready | needs_review | failed
        └── processing_runs metrics row per stage/attempt
                          │
POST /functions/v1/search-memories        ── user-token auth
        ├── query embedding via EmbeddingProvider
        ├── RPC search_memories_hybrid (0.55 vector + 0.30 fulltext + 0.15 recency)
        └── signed thumbnail URLs for returned results only
```

## Data model (migrations, in order)

| Migration | Contents |
|---|---|
| `20260711090000_memory_foundation.sql` | extensions (vector, pgmq, pgcrypto), enums, all 9 tables, indexes, `updated_at` + profile-creation triggers, private `memory-assets` bucket, pgmq queue `memory-processing` |
| `20260711090100_memory_rls.sql` | RLS on every user-owned table (select/insert/update/delete scoped to `auth.uid()`), storage policies (first path segment = uid), memories update-guard trigger (users cannot write `status` or pipeline fields) |
| `20260711090200_memory_functions.sql` | `search_memories_hybrid(...)`, `apply_preference_evidence(p_user_id, p_memory_id)`, feedback recording |
| `20260712100000_memory_queue_and_hardening.sql` | service-role-only `pgmq_send/read/archive` wrappers (PostgREST does not expose the pgmq schema), promotion logic aligned with the TS mirror, `record_feedback` extended to action-typed evidence (visited/purchased/useful/not-relevant), derived tables made client-read-only, memories correction-field whitelist |

Tables: `profiles`, `memories`, `memory_entities`, `memory_topics`,
`memory_embeddings` (vector(768), exact search — no ANN index at MVP volume),
`preference_evidence`, `profile_beliefs`, `feedback_events`,
`processing_runs`.

## Contracts

`shared/contracts/` is the single source of truth (locked; orchestrator-only).
A generated copy for function bundling lives at
`supabase/functions/_shared/contracts/` — regenerate with
`npm run contracts:sync`, never edit by hand.

## AI providers

`supabase/functions/_shared/ai/`:

- `provider.ts` — factory; `AI_PROVIDER=gemini|fake`, models/dims from env.
- `gemini.ts` — extraction via structured output (`responseSchema`),
  multimodal image input, embeddings via `outputDimensionality: 768`.
- `fake.ts` — deterministic, no-network provider used by all tests and by the
  local stack until a `GEMINI_API_KEY` is configured.
- `prompt.ts` — extraction system prompt (describe content, infer
  conservatively, never sensitive traits) + response schema.

## Profile engine

`_shared/profile/evidence.ts` computes
`polarity × actionWeight × extractionConfidence × ownershipConfidence ×
intentConfidence × sourceReliability` (clamped); action weights per brief §9.
`_shared/profile/promotion.ts` implements the deterministic promotion ladder
(candidate → emerging at 3 saves/2 days → active at 5 items/3 days with
ownership ≥ 0.70), EMA short/long-term scores (α=0.35, β=0.08), drift →
`shifting`, explicit confirm/reject overrides. The DB RPC
`apply_preference_evidence` recomputes beliefs from full evidence history, so
reprocessing is idempotent by construction.

## Reliability semantics

- **Ingestion idempotency:** unique `(user_id, idempotency_key)`; retries
  return the existing memory (`duplicateOfMemoryId`).
- **Queue:** `pgmq.read` with 60 s visibility timeout, batch 5; archive on
  terminal outcome; poison messages dead-lettered after
  `MAX_PROCESSING_ATTEMPTS` (default 3).
- **Retryable failure:** attempt++ , status back to `queued`, message left for
  redelivery. Entity/topic replace, embedding upsert on `input_hash`, and
  evidence insert with duplicate-ignore keep retries side-effect-free.
- **Terminal failure:** status `failed`, user-safe `failure_code`, original
  item preserved.

## Security summary

- User ID always derived from the verified JWT; request-body `userId` ignored.
- `process-memory` accepts only the service-role bearer.
- Frontend env contains only `EXPO_PUBLIC_SUPABASE_URL` / `ANON_KEY`.
- SSRF guards for user-submitted URLs: http/https only, DNS-resolved
  private/localhost rejection, ≤3 redirects, 8 s timeout, 5 MB cap,
  content-type checks (`_shared/extraction/ssrf.ts`).
- RLS proof: `supabase/tests/rls_proof.sql` (non-destructive, rolls back).
