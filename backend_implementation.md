# Day 1 MVP Backend + Frontend Wiring Implementation Brief


> **Audience:** Claude Fable acting as the lead engineering orchestrator, coordinating concurrent Claude Opus implementation agents.
>
> **Primary objective:** Implement the complete backend foundation and frontend data wiring for a near-invisible personal memory product. Users send links, images, screenshots, videos, and text to the product; the system stores the original evidence, extracts structured context, makes it searchable, and cautiously updates an evidence-backed user profile.
>
> **Time constraint:** This is a 15-day MVP. Prefer the smallest reliable implementation over an idealized research architecture.

---

## 0. Instructions to Claude Fable

### Exact launch instruction for the human

Place this file in the repository root, open Claude Code from that root, select Claude Fable, and send:

```text
Read MVP_DAY1_CLAUDE_FABLE_IMPLEMENTATION.md completely. Act as the lead orchestrator.
Inspect the repository, create docs/MVP_IMPLEMENTATION_STATE.md, lock shared contracts
and file ownership, then create project-scoped Opus subagents in .claude/agents/ and
run the Wave 1 agents concurrently using worktree isolation. Integrate their changes,
run the complete verification suite, dispatch the Wave 2 reviewers, fix all critical
findings, and deliver the final report required by the brief. Do not stop at a plan.
```

### Required project-scoped agent configuration

Create agent files under `.claude/agents/`. Use frontmatter equivalent to:

```yaml
---
name: database-security-builder
description: Implements the assigned database and RLS workstream from the MVP brief.
tools: Read, Glob, Grep, Edit, Write, Bash
model: opus
effort: xhigh
background: true
isolation: worktree
permissionMode: acceptEdits
---
Follow the repository implementation state and the MVP brief exactly. Stay within your
assigned file ownership. Implement code, run relevant tests, commit or clearly report
all changes, and return a concise integration summary with files touched, commands run,
test results, assumptions, and remaining risks.
```

Create equivalent project agents for all Wave 1 and Wave 2 roles, with unique names and descriptions. Use `model: opus`, `background: true`, and `isolation: worktree` unless the local Claude Code version or repository prevents it. If worktree isolation is unavailable, assign non-overlapping files and branches explicitly before parallel execution.

You are the **lead engineer, architect, integrator, and reviewer**. Do not treat this document as a brainstorming prompt. Treat it as an implementation specification.

### Your operating mode

1. Inspect the repository before making assumptions.
2. Preserve the existing stack and design system unless this brief explicitly requires a change.
3. Create a written implementation plan based on the actual repository.
4. Lock shared contracts and file ownership before spawning implementation agents.
5. Spawn multiple **Opus agents concurrently** for independent workstreams.
6. Use isolated worktrees or branches when available.
7. Do not allow two agents to edit the same migration, contract, or central configuration file concurrently.
8. Integrate agent changes yourself.
9. Run migrations, linting, type-checking, unit tests, and smoke tests.
10. Fix integration errors rather than merely reporting them.
11. Do not ask the user questions unless you are blocked by a missing secret, unavailable account, or irreversible product decision.
12. Do not add infrastructure that is unnecessary for the MVP.
13. Do not redesign the UI. Wire the existing UI to real data and create minimal fallback components only where necessary.
14. Do not claim completion unless the acceptance tests at the end of this document pass.

### Required first actions

Before spawning implementation agents:

- Read `package.json`, `app.json` / `app.config.*`, `tsconfig.json`, Expo Router structure, Supabase configuration, and existing authentication code.
- Search for existing tables, migrations, storage buckets, API clients, analytics, upload helpers, and environment variable conventions.
- Run the current test, lint, and type-check commands.
- Create `docs/MVP_IMPLEMENTATION_STATE.md` containing:
  - Current architecture
  - Existing reusable components
  - Existing conflicts with this specification
  - Exact files each agent will own
  - Commands required to verify the repository
- Create or finalize the shared TypeScript contracts before parallel implementation begins.

### Concurrency strategy

Use a two-wave implementation.

#### Wave 1: parallel implementation

Spawn these agents concurrently after shared contracts are locked:

1. Database and security agent
2. Ingestion API and storage agent
3. AI processing and profile engine agent
4. Search and retrieval agent
5. Frontend integration agent

#### Wave 2: verification

After integration, spawn these agents concurrently:

1. Security/RLS reviewer
2. Backend test and reliability reviewer
3. Frontend integration reviewer

Fable owns all integration, conflict resolution, final testing, and documentation.

---

# 1. Product definition

## User-facing promise

> Send us anything you may want later. We extract what it contains, connect it to your memory, and help you find it when it becomes useful.

## Normal product behavior

Most interaction happens outside the app:

```text
Instagram / YouTube / Safari / Photos / Files
                     ↓
                   Share
                     ↓
                Product inbox
                     ↓
                  Saved ✓
```

The user should not be required to:

- Open the main app
- Create a folder
- Add tags
- Explain why the item matters
- Participate in a chat conversation

The main application is used primarily for:

- Searching saved memories
- Browsing memory cards
- Viewing location-based memories on a map
- Reviewing uncertain extractions
- Inspecting or correcting inferred profile information

## MVP inputs

The backend must accept a common internal representation for:

- Plain text
- Generic web URLs
- Instagram Reel or post URLs
- YouTube URLs
- Images and screenshots
- Photos
- Short uploaded videos
- Generic files where metadata can be stored

The MVP does **not** need to download arbitrary third-party media or bypass platform restrictions. For third-party links, store the URL and process legally accessible metadata, thumbnails, captions, transcripts, or previews.

---

# 2. MVP boundaries

## Must implement

- Authenticated ingestion
- Private raw asset storage
- Durable asynchronous processing
- Structured multimodal extraction
- Canonical memory records
- Entities and topics
- One normalized searchable representation per memory
- Text embeddings
- Hybrid search
- Evidence-backed preference candidates
- Conservative profile promotion rules
- Feedback and correction events
- Frontend upload and URL ingestion helpers
- Frontend memory list/card data wiring
- Frontend search wiring
- Realtime or polling-based processing status updates
- Row-level security
- Local setup and deployment documentation
- Tests for the critical path

## Explicit non-goals for this implementation

Do not build:

- A fully autonomous personal agent
- Compatibility or taste matching
- Social feeds
- A chat interface
- Custom model training
- A dedicated graph database
- Kafka, Redis, Kubernetes, Temporal, Pinecone, or Neo4j
- Continuous location monitoring
- Automatic purchasing
- Advertising infrastructure
- Complex video frame extraction infrastructure
- Full Instagram Messaging API integration
- Android share target unless the repository already has it and it is trivial
- A finished animated character system
- Psychological or sensitive-trait inference

---

# 3. Technical decisions

Use the existing repository when possible. Default to the following architecture when the repository does not already make an equivalent choice.

## Client

- React Native
- Expo
- Expo Router
- TypeScript
- Existing visual design system
- Supabase JavaScript client
- Custom development build when native share-extension work begins

## Backend

- Supabase Auth
- Supabase Postgres
- Supabase Storage
- Supabase Edge Functions
- Supabase Queues / `pgmq`
- `pgvector`
- Postgres full-text search
- TypeScript/Deno for Edge Functions

## AI providers

Create a provider abstraction. The default implementation should use:

- **Extraction:** Gemini 3.1 Flash-Lite or the current stable low-cost multimodal equivalent configured by environment variable
- **Embedding:** `gemini-embedding-001`, output dimensionality `768`

Do not hard-code model names throughout the codebase. Use environment variables and one provider module.

Suggested variables:

```bash
AI_PROVIDER=gemini
EXTRACTION_MODEL=gemini-3.1-flash-lite
EMBEDDING_MODEL=gemini-embedding-001
EMBEDDING_DIMENSIONS=768
```

## Why this architecture

- It minimizes infrastructure and operational cost.
- Postgres holds relational, full-text, and vector data together.
- Durable queues allow retries without blocking the client.
- Edge Functions are sufficient because the MVP primarily performs network I/O to model APIs rather than local CPU-heavy media processing.
- Provider interfaces prevent a model vendor from becoming embedded in business logic.

---

# 4. Core system architecture

```text
Client / Share Extension / Browser Extension
                    │
                    ▼
             Authenticated ingest
                    │
          ┌─────────┴─────────┐
          ▼                   ▼
   Private object store   Memory database row
          │                   │
          └─────────┬─────────┘
                    ▼
          memory-processing queue
                    │
                    ▼
         process-memory Edge Function
                    │
       ┌────────────┼────────────┐
       ▼            ▼            ▼
 source metadata  multimodal   safety/type
 normalization    extraction   validation
       │            │            │
       └────────────┼────────────┘
                    ▼
          structured memory update
                    │
       ┌────────────┼────────────┐
       ▼            ▼            ▼
   entities       embedding   profile evidence
       │            │            │
       └────────────┼────────────┘
                    ▼
               status = ready
                    │
       ┌────────────┴────────────┐
       ▼                         ▼
 hybrid memory search        frontend cards
```

---

# 5. Shared domain contracts

The coordinator must make these contracts the source of truth before agents fan out.

Adapt file locations to the repository, but prefer a shared package or folder such as:

```text
shared/contracts/
  memory.ts
  extraction.ts
  search.ts
  profile.ts
```

If the project cannot import one shared folder from both Expo and Supabase Functions, create one canonical JSON Schema/Zod source and a generation script. Do not maintain two manually divergent definitions.

## Enumerations

```ts
export type MemorySourceType =
  | 'text'
  | 'web_url'
  | 'instagram'
  | 'youtube'
  | 'image'
  | 'screenshot'
  | 'photo'
  | 'video'
  | 'file'
  | 'unknown';

export type MemorySourceChannel =
  | 'app_upload'
  | 'ios_share_extension'
  | 'android_share_target'
  | 'browser_extension'
  | 'instagram_dm'
  | 'email_forward'
  | 'manual_entry'
  | 'unknown';

export type MemoryStatus =
  | 'received'
  | 'uploaded'
  | 'queued'
  | 'processing'
  | 'ready'
  | 'needs_review'
  | 'failed';

export type ContentType =
  | 'place'
  | 'place_collection'
  | 'event'
  | 'product'
  | 'person'
  | 'article'
  | 'research'
  | 'design_inspiration'
  | 'food'
  | 'task'
  | 'general_inspiration'
  | 'other';

export type InterestOwner =
  | 'user'
  | 'friend'
  | 'partner'
  | 'family'
  | 'work'
  | 'unknown';

export type SaveIntent =
  | 'personal_interest'
  | 'future_action'
  | 'research'
  | 'work'
  | 'gift'
  | 'aspiration'
  | 'humor'
  | 'negative_example'
  | 'temporary_need'
  | 'unknown';

export type ProfileBeliefStatus =
  | 'candidate'
  | 'emerging'
  | 'active'
  | 'contested'
  | 'shifting'
  | 'dormant'
  | 'superseded'
  | 'rejected_by_user';
```

## Create-memory request

```ts
export interface CreateMemoryRequest {
  memoryId?: string;
  sourceType: MemorySourceType;
  sourceChannel: MemorySourceChannel;
  sourceUrl?: string;
  rawText?: string;
  assetPath?: string;
  mimeType?: string;
  originalFilename?: string;
  captureContext?: {
    timezone?: string;
    locale?: string;
    latitude?: number;
    longitude?: number;
    sharedFromApp?: string;
  };
  clientCreatedAt?: string;
  idempotencyKey: string;
}
```

## Create-memory response

```ts
export interface CreateMemoryResponse {
  memoryId: string;
  status: MemoryStatus;
  duplicateOfMemoryId?: string;
}
```

## Extraction schema

Require schema-constrained structured output. No prose-only extraction is accepted.

```ts
export interface MemoryExtraction {
  schemaVersion: '1.0';
  contentType: ContentType;
  title: string;
  summary: string;
  normalizedText: string;
  language?: string;

  entities: Array<{
    type: 'place' | 'event' | 'product' | 'person' | 'organization' | 'topic' | 'date' | 'location' | 'other';
    name: string;
    canonicalHint?: string;
    attributes?: Record<string, unknown>;
    confidence: number;
    evidence?: {
      source: 'caption' | 'ocr' | 'transcript' | 'visual' | 'metadata' | 'user_text';
      excerpt?: string;
      timestampSeconds?: number;
    };
  }>;

  topics: Array<{
    label: string;
    confidence: number;
  }>;

  aestheticSignals: Array<{
    label: string;
    confidence: number;
  }>;

  temporal?: {
    startsAt?: string;
    endsAt?: string;
    deadlineAt?: string;
    isTimeSensitive: boolean;
    confidence: number;
  };

  location?: {
    name?: string;
    address?: string;
    city?: string;
    region?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
    confidence: number;
  };

  attribution: {
    interestOwner: InterestOwner;
    interestOwnerConfidence: number;
    saveIntent: SaveIntent;
    saveIntentConfidence: number;
    shouldAffectProfile: boolean;
    profileImpactConfidence: number;
    rationaleCode:
      | 'clear_personal_interest'
      | 'repeated_personal_pattern'
      | 'explicit_user_statement'
      | 'likely_for_other_person'
      | 'likely_work_or_research'
      | 'temporary_or_unclear'
      | 'insufficient_evidence';
  };

  candidateProfileEvidence: Array<{
    facet: 'topic' | 'aesthetic' | 'place' | 'product' | 'activity' | 'budget' | 'temporal' | 'social_context';
    attribute: string;
    polarity: -1 | 1;
    context?: Record<string, string | number | boolean>;
    confidence: number;
  }>;

  overallConfidence: number;
  reviewReasons: string[];
}
```

## Search contracts

```ts
export interface SearchMemoriesRequest {
  query: string;
  limit?: number;
  filters?: {
    contentTypes?: ContentType[];
    sourceTypes?: MemorySourceType[];
    createdAfter?: string;
    createdBefore?: string;
    latitude?: number;
    longitude?: number;
    radiusKm?: number;
  };
}

export interface MemoryCardDTO {
  id: string;
  status: MemoryStatus;
  sourceType: MemorySourceType;
  sourceUrl?: string;
  thumbnailUrl?: string;
  title: string;
  summary: string;
  contentType: ContentType;
  topics: string[];
  location?: {
    name?: string;
    city?: string;
    latitude?: number;
    longitude?: number;
  };
  capturedAt: string;
  needsReview: boolean;
}

export interface SearchMemoriesResponse {
  results: Array<MemoryCardDTO & {
    score: number;
    matchReasons: string[];
  }>;
}
```

---

# 6. Database specification

The database agent owns all files under `supabase/migrations/**` and generated database types. Other agents must not edit migrations concurrently.

Use UUID primary keys, timestamps with timezone, foreign keys, indexes, constraints, and RLS.

## Required extensions

```sql
create extension if not exists vector;
create extension if not exists pgmq;
create extension if not exists pgcrypto;
```

Use the current Supabase-recommended queue setup when the hosted platform exposes queue creation through its integration rather than direct SQL.

## Required enums

Create Postgres enum types matching the shared contracts where practical:

- `memory_source_type`
- `memory_source_channel`
- `memory_status`
- `profile_belief_status`

## `profiles`

```text
id uuid primary key references auth.users(id)
display_name text
avatar_config jsonb
quiz_profile jsonb
onboarding_completed boolean default false
created_at timestamptz
updated_at timestamptz
```

Create a trigger that inserts a profile when a new auth user is created, unless the existing repository already handles this.

## `memories`

```text
id uuid primary key
user_id uuid not null references auth.users(id)
source_type memory_source_type not null
source_channel memory_source_channel not null
source_url text
canonical_url text
raw_text text
asset_path text
mime_type text
original_filename text
content_hash text
idempotency_key text not null
status memory_status not null default 'received'
content_type text
title text
summary text
normalized_text text
extraction jsonb
capture_context jsonb default '{}'
overall_confidence numeric
needs_review boolean default false
failure_code text
failure_message text
processing_attempts integer default 0
client_created_at timestamptz
created_at timestamptz default now()
updated_at timestamptz default now()
processed_at timestamptz
```

Constraints and indexes:

- Unique `(user_id, idempotency_key)`
- Index `(user_id, created_at desc)`
- Index `(user_id, status)`
- Index on `canonical_url` where non-null
- GIN full-text index across title, summary, normalized text
- Optional index on extracted JSONB only if queries require it

## `memory_entities`

```text
id uuid primary key
memory_id uuid not null references memories(id) on delete cascade
user_id uuid not null references auth.users(id)
entity_type text not null
name text not null
normalized_name text not null
canonical_key text
attributes jsonb default '{}'
confidence numeric not null
evidence jsonb
created_at timestamptz default now()
```

Indexes:

- `(user_id, entity_type, normalized_name)`
- `(memory_id)`

## `memory_topics`

```text
id uuid primary key
memory_id uuid not null references memories(id) on delete cascade
user_id uuid not null references auth.users(id)
label text not null
normalized_label text not null
confidence numeric not null
topic_type text default 'semantic'
created_at timestamptz default now()
```

## `memory_embeddings`

```text
memory_id uuid primary key references memories(id) on delete cascade
user_id uuid not null references auth.users(id)
embedding vector(768) not null
model text not null
dimensions integer not null default 768
input_hash text not null
created_at timestamptz default now()
updated_at timestamptz default now()
```

Do not add an approximate vector index until there is a meaningful data volume or unless local tests show the need. Exact search is acceptable for the MVP. If an HNSW index is added, document why.

## `preference_evidence`

```text
id uuid primary key
user_id uuid not null references auth.users(id)
memory_id uuid references memories(id) on delete cascade
facet text not null
attribute text not null
normalized_attribute text not null
polarity smallint not null check (polarity in (-1, 1))
context jsonb default '{}'
interest_owner text not null
save_intent text not null
action_type text not null default 'passive_save'
action_weight numeric not null
extraction_confidence numeric not null
ownership_confidence numeric not null
intent_confidence numeric not null
computed_weight numeric not null
created_at timestamptz default now()
```

## `profile_beliefs`

```text
id uuid primary key
user_id uuid not null references auth.users(id)
facet text not null
attribute text not null
normalized_attribute text not null
context jsonb default '{}'
short_term_score numeric not null default 0
long_term_score numeric not null default 0
confidence numeric not null default 0
status profile_belief_status not null default 'candidate'
supporting_evidence_count integer not null default 0
contradicting_evidence_count integer not null default 0
first_observed_at timestamptz
last_observed_at timestamptz
created_at timestamptz default now()
updated_at timestamptz default now()
```

Create a uniqueness strategy across user, facet, normalized attribute, and normalized context. A deterministic `context_hash` column is acceptable.

## `feedback_events`

```text
id uuid primary key
user_id uuid not null references auth.users(id)
memory_id uuid references memories(id) on delete cascade
belief_id uuid references profile_beliefs(id) on delete cascade
event_type text not null
payload jsonb default '{}'
created_at timestamptz default now()
```

Event types should support at least:

- `memory_opened`
- `memory_search_selected`
- `memory_marked_useful`
- `memory_marked_not_relevant`
- `extraction_corrected`
- `profile_confirmed`
- `profile_rejected`
- `saved_for_someone_else`
- `visited`
- `purchased`
- `completed`

## `processing_runs`

```text
id uuid primary key
memory_id uuid not null references memories(id) on delete cascade
stage text not null
attempt integer not null
status text not null
provider text
model text
started_at timestamptz
completed_at timestamptz
latency_ms integer
input_units integer
output_units integer
error_code text
error_message text
metadata jsonb default '{}'
```

This table is essential for debugging, cost measurement, and investor metrics.

## Storage bucket

Create a private bucket:

```text
memory-assets
```

Path convention:

```text
{user_id}/{memory_id}/original.{extension}
{user_id}/{memory_id}/thumbnail.{extension}
```

Do not make raw memories public.

## RLS requirements

Enable RLS on every user-owned table.

Authenticated users may:

- Select only rows where `user_id = auth.uid()`
- Insert only rows where `user_id = auth.uid()`
- Update only rows where `user_id = auth.uid()` and only fields intended for user correction
- Delete only rows where `user_id = auth.uid()`

Service-role functions may process all rows, but the service-role key must never enter the frontend bundle.

Storage policies must enforce that the first path segment equals `auth.uid()`.

## Database functions

Implement server-side functions or RPCs for:

1. Hybrid search
2. Applying preference evidence to profile beliefs
3. Recording feedback idempotently if useful

### Hybrid search behavior

The search function should combine:

- Full-text rank
- Vector similarity
- Optional recency boost
- Optional structured filters

A reasonable initial score:

```text
0.55 * vector_similarity
+ 0.30 * normalized_full_text_rank
+ 0.15 * recency_score
```

Do not claim these weights are optimal. Put them in one configurable function.

---

# 7. Ingestion API specification

The ingestion agent owns:

```text
supabase/functions/ingest-memory/**
supabase/functions/_shared/auth/**
supabase/functions/_shared/http/**
```

It must not own migrations or extraction-provider implementation.

## Endpoint

```text
POST /functions/v1/ingest-memory
```

Authorization:

```text
Authorization: Bearer <Supabase access token>
```

Request body conforms to `CreateMemoryRequest`.

## Required behavior

1. Authenticate the user.
2. Validate the request using the shared schema.
3. Validate that at least one of `sourceUrl`, `rawText`, or `assetPath` exists.
4. Validate ownership of `assetPath`.
5. Canonicalize URLs without fetching arbitrary content in the request path.
6. Use `idempotencyKey` to prevent duplicate rows caused by retries.
7. Insert or return the existing memory.
8. Compute a lightweight content hash where possible.
9. Queue a message in `memory-processing`.
10. Set status to `queued`.
11. Return quickly.

## Queue message

```ts
interface MemoryProcessingMessage {
  schemaVersion: '1.0';
  memoryId: string;
  userId: string;
  attempt: number;
  enqueuedAt: string;
}
```

## Error contract

Return JSON errors:

```ts
interface ApiError {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    details?: Record<string, unknown>;
  };
}
```

Required codes:

- `UNAUTHORIZED`
- `INVALID_REQUEST`
- `ASSET_NOT_FOUND`
- `ASSET_NOT_OWNED`
- `UNSUPPORTED_SOURCE`
- `QUEUE_UNAVAILABLE`
- `INTERNAL_ERROR`

## Upload helper

For binary assets, the Expo client may upload directly to the private Supabase bucket using the authenticated client and then invoke ingestion.

React Native uploads must use a method compatible with Supabase Storage in React Native, such as converting local base64 file data to an `ArrayBuffer`. Do not assume browser `File` or `Blob` behavior works identically in React Native.

The upload helper must:

1. Generate a memory UUID.
2. Read file metadata.
3. Upload to `{userId}/{memoryId}/original.ext`.
4. Call `ingest-memory` with the same memory ID and asset path.
5. Return the memory row immediately in a processing state.

---

# 8. Processing pipeline specification

The AI processing agent owns:

```text
supabase/functions/process-memory/**
supabase/functions/_shared/ai/**
supabase/functions/_shared/extraction/**
supabase/functions/_shared/profile/**
```

It must not edit migrations or frontend screens.

## Triggering

Implement `process-memory` as a queue consumer compatible with the current Supabase Queues pattern.

For the local MVP, support both:

- Invocation through a scheduled queue consumer
- Manual invocation for one memory ID during development

## Processing stages

For each queue message:

```text
1. Claim message
2. Lock memory logically by status transition
3. Mark processing run started
4. Load source and signed asset URL if needed
5. Build modality-specific model input
6. Extract strict structured JSON
7. Validate extraction schema
8. Store memory title/summary/normalized text/extraction
9. Replace entity and topic rows transactionally
10. Generate embedding from normalized text
11. Store embedding
12. Create eligible preference evidence
13. Apply evidence to profile beliefs
14. Set ready or needs_review
15. Archive queue message
16. Record latency, model, units, and outcome
```

On retryable failure:

- Increment attempt count
- Record failure
- Return the message to the queue or allow visibility timeout retry
- Do not duplicate entities, embeddings, or evidence

On terminal failure:

- Set memory status to `failed`
- Preserve the original item
- Record a user-safe failure code
- Archive or dead-letter after configured attempts

## Modality processing

### Plain text

Send the text directly to extraction.

### Web URL

For the MVP:

- Store and canonicalize URL
- Fetch basic metadata server-side with a strict timeout
- Respect content type and response-size limits
- Parse title, description, Open Graph metadata, and readable text when safely accessible
- Do not follow unlimited redirects
- Block local/private network addresses to prevent SSRF

### Instagram URL

For the MVP:

- Store original URL
- Classify as Instagram
- Use safely accessible public metadata or page preview only
- Do not promise full Reel transcript or media access
- If metadata is unavailable, create a retrievable URL memory with low-confidence extraction

### YouTube URL

For the MVP:

- Extract video ID
- Store title, description, channel, thumbnail, and other legally accessible metadata
- Use transcript only when available through a supported path
- Do not make transcript availability a requirement for saving

### Image, screenshot, or photo

- Pass the image to the multimodal extraction model
- Include available EXIF/capture metadata
- Ask the model to identify visible text, entities, content category, aesthetic signals, dates, and places

### Short uploaded video

For the first implementation:

- Support direct model input only when size and provider limits permit
- Otherwise store the video and mark extraction as partial or needing review
- Do not implement a complex frame-processing service in this task

## Model provider interface

```ts
export interface ExtractionProvider {
  extract(input: ExtractionInput): Promise<{
    extraction: MemoryExtraction;
    usage?: {
      inputUnits?: number;
      outputUnits?: number;
    };
    model: string;
  }>;
}

export interface EmbeddingProvider {
  embed(text: string): Promise<{
    vector: number[];
    dimensions: number;
    model: string;
  }>;
}
```

Create one Gemini implementation and a deterministic fake provider for tests.

## Extraction prompt principles

The extraction prompt must tell the model:

- Describe the content, not the user.
- Extract aggressively but infer preferences conservatively.
- A passive save alone is weak evidence of personal preference.
- Determine whether the item appears to be for the user, another person, work, research, or a temporary need.
- Never infer sensitive traits.
- Use `unknown` when evidence is insufficient.
- `shouldAffectProfile` should be false when ownership or intent is unclear.
- Every candidate profile attribute must be supported by observable content.
- Output must conform exactly to the schema.

## Confidence and review policy

Set `needs_review = true` when any applies:

- `overallConfidence < 0.60`
- Important entity confidence is below `0.60`
- Content is time-sensitive but date confidence is low
- Interest ownership is unclear but profile evidence was proposed
- Model schema required repair
- Source metadata could not be accessed and the memory is mostly a URL

Do not block retrieval merely because review is needed.

---

# 9. Profile evidence and promotion engine

This is the most novel technical layer in the MVP. It must be implemented as auditable rules, not hidden inside an unversioned prompt.

## Core distinction

A memory is evidence that the user encountered or saved something. It is **not automatically proof that the user likes it**.

The engine must evaluate:

- What does the memory contain?
- Why was it saved?
- Whose interest does it represent?
- How strong is the user action?
- Is this a repeated pattern?
- Is the context specific?
- Should this remain episodic or change the profile?

## Initial action weights

Put these in a configuration module or database table, not scattered constants.

```text
passive_save                 +0.10
repeated_save                +0.18
searched_and_selected        +0.30
opened_after_resurfacing     +0.35
marked_interested            +0.65
explicitly_confirmed         +1.00
visited_or_completed         +1.00
purchased                    +1.00
dismissed_repeatedly         -0.30
marked_not_interested        -0.85
explicitly_disliked          -1.00
saved_for_someone_else        0.00 profile impact
```

## Evidence weight

Implement an explicit function similar to:

```ts
computedWeight =
  polarity *
  actionWeight *
  extractionConfidence *
  ownershipConfidence *
  intentConfidence *
  sourceReliability;
```

Clamp values and document the range.

## Promotion rules

Initial deterministic rules:

```text
One passive save
→ retain as episodic memory; candidate evidence only

At least 3 supporting saves across at least 2 distinct days
→ emerging belief

At least 5 supporting items across at least 3 distinct days
and average ownership confidence >= 0.70
→ active inferred belief

Explicit user confirmation
→ active belief immediately

Explicit rejection
→ rejected_by_user and prevent automatic reactivation without new strong evidence

Contradictory evidence
→ contested or split by context; do not erase history
```

## Short- and long-term scores

Maintain two moving states:

```ts
shortTerm = alpha * newEvidence + (1 - alpha) * oldShortTerm;
longTerm = beta * newEvidence + (1 - beta) * oldLongTerm;
```

Suggested defaults:

```text
alpha = 0.35
beta = 0.08
```

Compute drift:

```ts
drift = Math.abs(shortTerm - longTerm);
```

If drift is high and recent evidence is repeated, mark the belief `shifting` rather than immediately overwriting it.

## Idempotency

Reprocessing a memory must not duplicate preference evidence or multiply its influence. Use a unique key based on memory, facet, attribute, context, and action type.

## User feedback

Feedback must be able to:

- Confirm a belief
- Reject a belief
- Mark a memory as saved for someone else
- Correct intent
- Mark visited/completed/purchased
- Mark not relevant

Recompute affected beliefs after feedback.

---

# 10. Search and retrieval specification

The search agent owns:

```text
supabase/functions/search-memories/**
src/services/memory/search* only if coordinated with frontend agent
```

Do not edit migrations. Use the database RPC created by the database agent.

## Endpoint

```text
POST /functions/v1/search-memories
```

Behavior:

1. Authenticate user.
2. Validate query and filters.
3. Generate a 768-dimensional query embedding.
4. Call the hybrid search RPC scoped to the authenticated user.
5. Generate signed thumbnail URLs only for returned results.
6. Return `SearchMemoriesResponse`.
7. Record search analytics without storing secrets.

## Result requirements

Each result must include:

- Original memory ID
- Source type
- Thumbnail or preview if available
- Title
- Summary
- Content type
- Captured time
- Location if present
- Processing/review status
- Match reasons

The endpoint must return original objects, not a chat-style prose answer.

## Search quality expectations

The implementation should support queries like:

- `the ice cream place near Dolores Park`
- `the blue dress I saved`
- `AI events in July`
- `videos with calm apartment vibes`
- `the café Esther sent me`

The MVP does not need perfect multi-hop graph reasoning. Entity, full-text, vector, time, and location signals are sufficient.

---

# 11. Frontend integration specification

The frontend agent owns only the app-facing integration layer and minimal UI wiring. It must preserve the existing product design.

Likely ownership:

```text
src/lib/supabase.*
src/services/memory/**
src/hooks/memory/**
src/types/generated/**
app/** memory-related route wiring
components/memory/** only where required
```

The coordinator must adapt exact paths based on the repository.

## Required service methods

```ts
createTextMemory(input)
createUrlMemory(input)
uploadAssetAndCreateMemory(input)
getMemory(memoryId)
listMemories(options)
searchMemories(request)
submitMemoryFeedback(input)
subscribeToMemory(memoryId, callback)
```

## Upload flow

For image/video assets:

```text
Generate memory ID
→ upload to private bucket
→ call ingest-memory
→ optimistically add processing card
→ subscribe or poll for status change
→ replace with processed card
```

## URL/text flow

```text
Call ingest-memory
→ optimistically add processing card
→ subscribe or poll
→ render extraction when ready
```

## State management

Use the repository's existing data-fetching solution. If none exists, use TanStack Query or a small typed hook layer. Do not introduce Redux solely for this feature.

Required hooks may include:

```ts
useMemories()
useMemory(id)
useCreateMemory()
useSearchMemories(query, filters)
useMemoryRealtime(id)
useMemoryFeedback()
```

## Realtime behavior

Prefer a Supabase Realtime subscription to the authenticated user’s memory rows if already enabled. Otherwise use bounded polling while a memory is in `queued` or `processing` status.

Polling requirements:

- Exponential or fixed bounded interval
- Stop on `ready`, `needs_review`, or `failed`
- Stop when component unmounts
- Do not poll the complete memory list indefinitely

## Card states

The card view must support:

- Uploading
- Queued
- Processing
- Ready
- Needs review
- Failed with retry affordance

Do not block the whole screen while one memory processes.

## Search bar

The existing card view should have a search input. Search results replace or filter the card grid. Do not create a chat thread.

## Map data

Expose a selector or query that returns ready memories with coordinates. Do not redesign or fully implement the map if the screen already exists; wire the data contract.

## Profile data

Expose high-confidence active and emerging beliefs through a service method, but profile UI is not a day-one blocker.

## Analytics events

Track at least:

- `memory_ingest_started`
- `memory_ingest_succeeded`
- `memory_ingest_failed`
- `memory_processing_ready`
- `memory_search_submitted`
- `memory_search_result_selected`
- `memory_feedback_submitted`

Use the existing analytics system. If none exists, record feedback/usage events in Postgres through a minimal service.

---

# 12. API and security requirements

## Authentication

Every user endpoint must derive the user ID from the verified access token. Never trust a `userId` supplied in the request body.

## Secrets

Frontend may contain only:

```text
EXPO_PUBLIC_SUPABASE_URL
EXPO_PUBLIC_SUPABASE_ANON_KEY
```

Backend-only:

```text
SUPABASE_SERVICE_ROLE_KEY
GEMINI_API_KEY
EXTRACTION_MODEL
EMBEDDING_MODEL
EMBEDDING_DIMENSIONS
```

Never expose service-role or AI-provider keys to the client.

## SSRF protection

When fetching user-submitted URLs:

- Allow only `http` and `https`
- Resolve and reject localhost/private-network destinations
- Limit redirects
- Set request timeouts
- Limit maximum response size
- Verify content type
- Do not execute remote scripts

## Data minimization

- Do not infer sensitive health, political, religious, sexual, or other protected traits.
- Do not use face identity recognition.
- Do not store more third-party media than needed for user retrieval.
- Preserve deletion capability.

## Logging

Do not log:

- Access tokens
- Raw service-role keys
- Full private media content
- Complete model prompts containing personal data in production logs

Log identifiers, stage, timing, provider, model, and sanitized errors.

---

# 13. Testing requirements

Each agent must add tests for its work. Fable must run the combined suite.

## Unit tests

Required:

- URL canonicalization
- Source type detection
- Extraction schema validation
- Profile evidence weight calculation
- Profile promotion thresholds
- Short/long-term update behavior
- Idempotency
- Search response transformation
- Upload-path ownership validation

## Integration tests

Use fake AI providers.

Required flows:

1. Text ingestion becomes a ready memory.
2. URL ingestion becomes a ready memory.
3. Image metadata ingestion creates a processing memory and completes through fake provider.
4. Duplicate idempotency key returns the same memory.
5. Failed model call retries without duplicate entities or evidence.
6. Search cannot return another user’s memory.
7. User feedback changes relevant profile belief.
8. Deleting a memory cascades derived entities, embedding, and evidence.

## RLS tests

Prove that User A cannot:

- Read User B memories
- Update User B memories
- Read User B profile beliefs
- Search User B data
- Access User B raw storage path

## Frontend tests

At minimum:

- Processing card renders from optimistic state.
- Ready card replaces processing state.
- Failed card offers retry.
- Search results render as cards.
- Upload error does not crash the list.

## Manual smoke test

Document and run:

```text
1. Create user
2. Upload screenshot
3. See processing card
4. Confirm row and queue message
5. Process memory
6. See ready card without app restart
7. Search using vague description
8. Select result
9. Submit correction
10. Confirm only this user can access it
```

---

# 14. Agent assignments

Fable should create custom Opus agents or equivalent isolated subagents with these roles.

## Agent 1: Database and security

**Model:** Opus

**Owns:**

- Migrations
- Extensions
- Tables
- Enums
- Indexes
- Storage bucket and policies
- RLS
- Database functions/RPCs
- Generated DB types
- Database tests

**Must deliver:**

- Migration files
- Rollback notes
- RLS proof
- Hybrid-search RPC
- Profile-update RPC or transaction function
- Setup commands

**Must not edit:**

- Expo screens
- AI provider code
- Ingestion function implementation

## Agent 2: Ingestion and storage

**Model:** Opus

**Owns:**

- `ingest-memory` Edge Function
- Request validation
- Authentication helper
- Idempotency
- Asset ownership verification
- Queue insertion
- API errors
- Unit/integration tests

**Must deliver:**

- Fast authenticated endpoint
- Queue message contract
- Test fixtures
- Curl/local invocation examples

**Must not edit:**

- Database migrations
- AI processing implementation
- UI screens

## Agent 3: AI processing and profile engine

**Model:** Opus

**Owns:**

- Queue consumer
- Extraction and embedding provider interfaces
- Gemini provider
- Fake provider
- Structured prompt/schema
- Memory processing state machine
- Entity/topic writes
- Embedding generation
- Preference evidence
- Belief updates
- Retry logic
- Processing run metrics

**Must deliver:**

- Idempotent end-to-end processor
- Unit tests for evidence and promotion
- Fake-provider integration tests
- Clear failure behavior

**Must not edit:**

- Database migrations
- Main UI components

## Agent 4: Search and retrieval

**Model:** Opus

**Owns:**

- `search-memories` Edge Function
- Query embedding
- Filter validation
- Search RPC invocation
- Match-reason formatting
- Signed preview URLs
- Search analytics
- Search tests

**Must deliver:**

- Typed search endpoint
- Test cases for vague retrieval queries
- No cross-user leakage

**Must not edit:**

- Migrations
- Extraction pipeline
- UI design

## Agent 5: Frontend integration

**Model:** Opus

**Owns:**

- Typed memory API client
- Asset upload helper
- Memory hooks
- Optimistic cards
- Processing status updates
- Search wiring
- Feedback wiring
- Minimal map selector
- Frontend tests

**Must deliver:**

- Real backend wiring using shared contracts
- No mocked production paths
- Graceful offline/error behavior
- Setup instructions for Expo environment variables

**Must not edit:**

- Supabase migrations
- AI model prompts
- Core design tokens unless necessary to fix compilation

---

# 15. Integration order

Fable should integrate in this order:

1. Shared contracts
2. Database migrations and generated types
3. Ingestion endpoint
4. Fake-provider processing pipeline
5. Search endpoint
6. Frontend services and hooks
7. Real Gemini provider
8. Realtime/polling updates
9. Feedback/profile updates
10. Security and reliability review
11. Final documentation

Do not wait for the real AI API before testing the complete pipeline. Use the fake provider to prove the system first.

---

# 16. Required repository deliverables

At completion, the repository should contain equivalents of:

```text
docs/
  MVP_IMPLEMENTATION_STATE.md
  MVP_BACKEND_ARCHITECTURE.md
  MVP_LOCAL_SETUP.md
  MVP_SMOKE_TEST.md

shared/contracts/
  memory.ts
  extraction.ts
  search.ts
  profile.ts

supabase/
  migrations/
    *_memory_foundation.sql
    *_memory_rls.sql
    *_memory_search.sql
  functions/
    _shared/
      ai/
      auth/
      extraction/
      http/
      profile/
    ingest-memory/
      index.ts
    process-memory/
      index.ts
    search-memories/
      index.ts

src/
  services/memory/
  hooks/memory/
  components/memory/
```

Adapt paths to the actual repository. Do not create duplicate architecture if equivalent folders already exist.

---

# 17. Package scripts

Add or adapt scripts so one developer can verify the implementation.

Suggested scripts:

```json
{
  "scripts": {
    "typecheck": "tsc --noEmit",
    "lint": "expo lint",
    "test": "vitest run",
    "test:watch": "vitest",
    "supabase:start": "supabase start",
    "supabase:stop": "supabase stop",
    "supabase:reset": "supabase db reset",
    "supabase:functions": "supabase functions serve --env-file supabase/.env.local",
    "db:types": "supabase gen types typescript --local > src/types/database.ts"
  }
}
```

Use the repository’s existing test runner if present.

---

# 18. Environment files

## Expo `.env.local`

```bash
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
EXPO_PUBLIC_SUPABASE_ANON_KEY=<local anon key>
```

## `supabase/.env.local`

```bash
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_ANON_KEY=<local anon key>
SUPABASE_SERVICE_ROLE_KEY=<local service role key>

AI_PROVIDER=gemini
GEMINI_API_KEY=<secret>
EXTRACTION_MODEL=gemini-3.1-flash-lite
EMBEDDING_MODEL=gemini-embedding-001
EMBEDDING_DIMENSIONS=768

MEMORY_QUEUE_NAME=memory-processing
MAX_PROCESSING_ATTEMPTS=3
FETCH_TIMEOUT_MS=8000
MAX_FETCH_BYTES=5000000
```

The coordinator must verify current local Supabase variable conventions and avoid duplicating automatically injected variables.

---

# 19. Local setup commands

Fable must adapt these commands to the actual package manager and repository.

```bash
# Install dependencies
npm install

# Initialize Supabase only if not already initialized
npx supabase init

# Start local Supabase
npx supabase start

# Copy local API keys printed by Supabase into .env.local files

# Apply all migrations from a clean database
npx supabase db reset

# Generate TypeScript DB types
npm run db:types

# Serve Edge Functions locally
npx supabase functions serve --env-file supabase/.env.local

# Start Expo development server
npx expo start --dev-client

# Verify code quality
npm run typecheck
npm run lint
npm test
```

If native share-extension code is not yet implemented, Expo Go may be used for backend/frontend wiring only. Once custom native code is added, use an Expo development build rather than Expo Go.

---

# 20. Deployment steps

Document exact commands after project reference is known.

Expected shape:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push

npx supabase secrets set \
  GEMINI_API_KEY=<secret> \
  AI_PROVIDER=gemini \
  EXTRACTION_MODEL=gemini-3.1-flash-lite \
  EMBEDDING_MODEL=gemini-embedding-001 \
  EMBEDDING_DIMENSIONS=768 \
  MEMORY_QUEUE_NAME=memory-processing

npx supabase functions deploy ingest-memory
npx supabase functions deploy process-memory
npx supabase functions deploy search-memories
```

The queue consumer schedule or invocation method must be documented and verified in the hosted project.

---

# 21. Acceptance criteria

The implementation is complete only when all are true.

## Backend

- [ ] An authenticated user can ingest text.
- [ ] An authenticated user can ingest a URL.
- [ ] An authenticated user can upload an image and ingest its asset path.
- [ ] A memory row is returned immediately in a processing state.
- [ ] A durable queue message is created.
- [ ] The processor creates strict structured extraction.
- [ ] The processor creates entities and topics.
- [ ] The processor generates a 768-dimensional embedding.
- [ ] The processor creates profile evidence only when allowed.
- [ ] The processor is idempotent.
- [ ] Failed processing can retry safely.
- [ ] Hybrid search returns the correct user’s records only.
- [ ] Feedback updates or rejects profile evidence.
- [ ] Raw assets remain private.

## Frontend

- [ ] User sees an optimistic memory card immediately.
- [ ] Processing status updates without requiring app restart.
- [ ] Ready memory renders title, summary, source, and preview.
- [ ] Failed memory renders a useful retry path.
- [ ] Search is a search bar and card-result experience, not chat.
- [ ] Search can find an item using a vague description.
- [ ] Map selector returns memories with coordinates.
- [ ] No service-role or AI key appears in the bundle.

## Quality

- [ ] Fresh local database migration succeeds.
- [ ] Type-check passes.
- [ ] Lint passes.
- [ ] Tests pass.
- [ ] RLS cross-user tests pass.
- [ ] Manual smoke test is documented and completed.
- [ ] No agent left unresolved TODOs on the critical path.

---

# 22. Final report required from Fable

At the end, provide the user with:

1. What was implemented
2. Architecture summary
3. Files created or changed
4. Database migrations added
5. Environment variables still needed
6. Exact commands to run locally
7. Exact commands to deploy
8. Tests run and outcomes
9. Known limitations
10. What should be built on Day 2

Do not hide failures. Clearly state anything not completed.

---

# 23. User setup checklist

This section is for the human founder after Claude finishes implementation.

## Accounts and keys

You need:

- A Supabase project
- A Gemini API key
- An Expo account for development builds later
- An Apple Developer account only when building the iOS Share Extension/TestFlight version

## Immediate setup

1. Pull or review Claude’s completed branch.
2. Confirm the app runs before applying backend changes.
3. Create or select a Supabase project.
4. Install and log into the Supabase CLI.
5. Link the repository to the Supabase project.
6. Add the Gemini API key to Supabase secrets, never to Expo public environment variables.
7. Add only the Supabase URL and anon key to the Expo `.env.local` file.
8. Apply migrations.
9. Enable/create the `memory-processing` queue if the migration cannot do so automatically.
10. Confirm the `memory-assets` bucket is private.
11. Deploy the three functions.
12. Configure the queue consumer schedule.
13. Run one text ingestion test.
14. Run one URL ingestion test.
15. Run one screenshot upload test.
16. Confirm search returns the screenshot using a vague description.
17. Create a second test account and verify it cannot see the first account’s memories.

## Do not do yet

- Do not add a second database.
- Do not add a separate vector database.
- Do not train a model.
- Do not integrate every source platform.
- Do not build the full profile UI before ingestion and retrieval work reliably.
- Do not expose raw profile data to advertisers or third parties.

## Day 1 success state

By the end of Day 1, the ideal result is:

```text
The database schema is migrated.
The ingestion endpoint accepts text, URLs, and uploaded assets.
The queue and fake processor work end to end.
The frontend shows a processing card and later a ready card.
Search can retrieve a processed memory.
The real Gemini provider is either working or isolated behind one remaining secret/config step.
```

The most important principle is:

> Build the complete thin vertical slice before expanding modality depth.

A text memory processed end to end is more valuable than five disconnected ingestion prototypes.

---

# 24. Official implementation references

Use current official documentation while implementing because API and runtime details change:

- Claude Code subagents: https://docs.anthropic.com/en/docs/claude-code/sub-agents
- Claude Fable prompting and parallel agents: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5
- Supabase Queues: https://supabase.com/docs/guides/queues
- Queue consumption with Edge Functions: https://supabase.com/docs/guides/queues/consuming-messages-with-edge-functions
- Supabase automatic embeddings architecture: https://supabase.com/docs/guides/ai/automatic-embeddings
- Supabase Expo quickstart: https://supabase.com/docs/guides/getting-started/quickstarts/expo-react-native
- Supabase React Native file upload caveat: https://supabase.com/docs/reference/javascript/v1/storage-from-upload
- Expo custom native code: https://docs.expo.dev/workflow/customizing/
- Expo development builds: https://docs.expo.dev/develop/development-builds/introduction/
- Gemini structured outputs: https://ai.google.dev/gemini-api/docs/structured-output
- Gemini embeddings: https://ai.google.dev/gemini-api/docs/embeddings

