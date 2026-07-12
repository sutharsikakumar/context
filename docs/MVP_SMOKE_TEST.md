# MVP Smoke Test

Manual end-to-end walkthrough (brief §13). Assumes the local stack is running
per `MVP_LOCAL_SETUP.md` (`supabase start`, `db reset`, functions serving with
`AI_PROVIDER=fake`).

Set up shell variables:

```bash
URL=http://127.0.0.1:54321
ANON=<anon key>            # from `supabase status`
SERVICE=<service_role key>
```

## 1. Create a user and sign in

```bash
curl -s -X POST "$URL/auth/v1/signup" \
  -H "apikey: $ANON" -H "Content-Type: application/json" \
  -d '{"email":"smoke1@example.com","password":"password-123"}'

TOKEN=$(curl -s -X POST "$URL/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON" -H "Content-Type: application/json" \
  -d '{"email":"smoke1@example.com","password":"password-123"}' | jq -r .access_token)
```

A `profiles` row is created automatically by trigger.

## 2. Ingest text

```bash
curl -s -X POST "$URL/functions/v1/ingest-memory" \
  -H "Authorization: Bearer $TOKEN" -H "apikey: $ANON" \
  -H "Content-Type: application/json" -d '{
    "sourceType": "text",
    "sourceChannel": "manual_entry",
    "rawText": "Bi-Rite Creamery near Dolores Park — salted caramel, go with Esther",
    "idempotencyKey": "smoke-text-1"
  }'
```

Expect `{"memoryId":"…","status":"queued"}`. Re-running the same command
returns the **same** memoryId (idempotency).

## 3. Ingest a URL

```bash
curl -s -X POST "$URL/functions/v1/ingest-memory" \
  -H "Authorization: Bearer $TOKEN" -H "apikey: $ANON" \
  -H "Content-Type: application/json" -d '{
    "sourceType": "web_url",
    "sourceChannel": "manual_entry",
    "sourceUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "idempotencyKey": "smoke-url-1"
  }'
```

## 4. Upload a screenshot (app flow)

In the app: share/upload an image → `uploadAssetAndCreateMemory` generates the
memory ID, uploads to `memory-assets/{userId}/{memoryId}/original.png`, calls
ingest, and shows an optimistic processing card immediately. (Curl
equivalent: `POST $URL/storage/v1/object/memory-assets/<uid>/<memId>/original.png`
with the user token, then ingest with `"assetPath"` and `"sourceType":"screenshot"`.)

## 5. Confirm row and queue message

```bash
docker exec -it supabase_db_context psql -U postgres -d postgres -c \
  "select id, status, source_type from memories order by created_at desc limit 5;"
docker exec -it supabase_db_context psql -U postgres -d postgres -c \
  "select count(*) from pgmq.q_memory_processing;"
```

## 6. Process the queue

```bash
curl -s -X POST "$URL/functions/v1/process-memory" \
  -H "Authorization: Bearer $SERVICE" -H "Content-Type: application/json" -d '{}'
```

Expect a consumer summary; memory statuses become `ready` (or `needs_review`).
The app card updates without restart (Realtime/polling). Verify derived rows:
`memory_entities`, `memory_topics`, `memory_embeddings` (768 dims),
`processing_runs`, and — where attribution allowed — `preference_evidence`
and `profile_beliefs`.

## 7. Search with a vague description

```bash
curl -s -X POST "$URL/functions/v1/search-memories" \
  -H "Authorization: Bearer $TOKEN" -H "apikey: $ANON" \
  -H "Content-Type: application/json" \
  -d '{"query":"the ice cream place near dolores park"}' | jq '.results[0]'
```

Expect the text memory ranked first with `score` and `matchReasons`.
In the app, the search bar renders these as cards.

## 8. Select result and submit a correction

In the app, opening a result fires `memory_search_selected` feedback; use the
card affordances to correct extraction / mark not-relevant
(`submitMemoryFeedback`). Verify a `feedback_events` row and, for
belief-affecting events, updated `profile_beliefs`.

## 9. Cross-user isolation

Create `smoke2@example.com` the same way; its token must see zero results:

```bash
curl -s -X POST "$URL/functions/v1/search-memories" \
  -H "Authorization: Bearer $TOKEN2" -H "apikey: $ANON" \
  -H "Content-Type: application/json" -d '{"query":"ice cream"}'
```

Also run the scripted proof:

```bash
docker exec -i supabase_db_context psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 -f - < supabase/tests/rls_proof.sql   # → RLS PROOF PASSED
```

## Result log

| Step | Status | Notes |
|---|---|---|
| 1–3, 5–7, 9 | ✅ 2026-07-12 | Local stack, fake provider. Idempotent re-ingest returned the same memoryId; queue drained to `ready` with entities/topics/768-dim embeddings; vague search matched with reasons; user2 saw 0 results; RLS proof passed. |
| 8 (feedback) | ✅ 2026-07-12 | Via `record_feedback` RPC (curl): `memory_marked_useful` created `marked_interested` evidence and recomputed beliefs; replayed idempotency key returned the same event id; `profile_rejected` → sticky `rejected_by_user`; direct `PATCH profile_beliefs` denied (42501). |
| 4 (app upload), in-app flows | ⏳ | Requires running the Expo app on a device/simulator; backend upload+ingest paths covered by unit tests and RLS storage proof. |
