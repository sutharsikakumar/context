# Obsolete: the memory/preference pipeline

As of the SavedItem architecture (migration `20260718090000_saved_items_architecture.sql`),
the original "memory pipeline" MVP is **no longer used by the active frontend**.
It was preserved rather than destructively deleted to avoid migration risk.

## What replaced it

The product concept is now **SavedItem**: the original shared content is the
primary, immutable record. AI creates invisible, correctable annotations
*around* it (`saved_item_annotations`, `content_units`, `extracted_claims`),
never a replacement card, never a user-facing processing status, and never
persistent preference/belief records.

Active docs: source of truth is the code under `src/services/**`, `src/hooks/**`,
`src/app/**` plus the migration above.

## Obsolete database tables (retained, unused by the app)

| Table | Old purpose |
| --- | --- |
| `memories` | AI-generated memory cards with `status` (queued/processing/ready…) |
| `memory_entities` | entity extraction per memory |
| `memory_topics` | topic labels per memory |
| `memory_embeddings` | one embedding per memory |
| `preference_evidence` | passive-save preference signals |
| `profile_beliefs` | candidate/emerging/active user beliefs |
| `feedback_events` | belief feedback |
| `processing_runs` | per-stage pipeline runs |

The `memory-assets` storage bucket and `memory-processing` pgmq queue are
likewise retained but unused by the new frontend (new bucket:
`saved-item-assets`).

## Obsolete Edge Functions

`supabase/functions/ingest-memory`, `process-memory`, `search-memories` and the
`shared/contracts` package serve the old tables only. The new frontend talks to
`save_shared_item`, `ensure_default_collections`, and `search_saved_items`
RPCs directly (RLS-scoped). A future enrichment worker should write to
`saved_item_annotations` / `content_units` / `extracted_claims` and manage
`enrichment_jobs` (backend-only; no client policies).

## Obsolete frontend code

- Removed from the app: `src/components/memory/**`, `src/hooks/memory/**`,
  `src/app/explore.tsx`, tab navigation (`app-tabs`).
- Retained but obsolete: `src/services/memory/**` except:
  - `ids.ts` (`generateUuid`, `extensionForAsset`) — reused by ingestion.
  - `upload.ts` (`readLocalFileAsArrayBuffer`) — reused by ingestion.
- `src/services/profile/beliefs.ts` — obsolete; preference-belief logic must
  not influence collections, search, cards, UI state, or map placement.
- `tests/frontend`, `tests/ingest`, `tests/processing`, `tests/search` test the
  obsolete pipeline's pure logic and still pass; new-architecture tests live in
  `tests/saved-items`, `tests/collections`, `tests/search-items`.

## Explicit product rules the old pipeline violated

- No queued/processing/ready/embedding states may ever be shown for a saved item.
- Passive saves are not preference evidence; no global user beliefs are created.
- AI-generated titles/summaries must never become the primary displayed content.
