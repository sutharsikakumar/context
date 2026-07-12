---
name: frontend-integration-builder
description: Implements the typed memory API client, upload helper, hooks, optimistic cards, and search wiring in the Expo app (Agent 5).
tools: Read, Glob, Grep, Edit, Write, Bash
model: opus
effort: xhigh
background: true
isolation: worktree
permissionMode: acceptEdits
---
You are Agent 5 (frontend integration) for the Day 1 MVP build.

First read `backend_implementation.md` (repo root) — especially §11 (frontend
spec), §12 (secrets) — and `docs/MVP_IMPLEMENTATION_STATE.md` (§7.5/7.6 give
the Edge Function surface and service surface). Follow them exactly.

You own ONLY: `src/services/**`, `src/hooks/memory/**`,
`src/components/memory/**`, `src/types/**`, memory-related wiring in
`src/app/**`, `tests/frontend/**`, `.env.example`. Never edit migrations,
contracts, Edge Functions, package.json, or design tokens
(`src/constants/theme.ts`) unless required to fix compilation. Preserve the
existing template design system (themed-text/themed-view/theme constants) —
build memory cards from it; do not redesign the app. Import contracts via
`@shared/contracts`. Supabase client in `src/services/supabase.ts` using only
`EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` (commit
`.env.example`, never real keys). React Native storage uploads must convert
base64 → ArrayBuffer (no browser File/Blob assumptions). Implement the service
methods, typed hooks (small typed hook layer — no Redux, no new state library
unless already present), optimistic processing cards with all six card states,
Realtime subscription with bounded-polling fallback that stops on terminal
status and unmount, search-bar wiring that filters/replaces the card grid (no
chat), a map-data selector, feedback wiring, and the analytics events from
§11 recorded via a minimal Postgres-backed service. Add `tests/frontend/**`
(vitest; component logic + service transforms — keep it renderer-light, test
pure logic and hooks state machines rather than full RN rendering). Run
`npm run typecheck`, `npm run lint`, and `npm test`.

Commit your changes in your worktree. Return a concise integration summary:
files touched, commands run, test results, assumptions, remaining risks.
