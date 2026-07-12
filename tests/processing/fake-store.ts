/**
 * In-memory ProcessingStore for pipeline tests. Not a test file itself.
 *
 * Mirrors the essential DB behaviour without a database:
 *  - idempotent preference-evidence insert (unique dedupe key)
 *  - transactional entity/topic replace
 *  - single embedding per memory keyed by input_hash
 *  - belief application via the PURE reference promotion engine
 *    (`_shared/profile/promotion.ts`), so tests can prove belief changes and
 *    that reprocessing does not multiply influence.
 */

import { hashJson } from '../../supabase/functions/_shared/extraction/hash.ts';
import type { PreferenceEvidenceRow } from '../../supabase/functions/_shared/profile/evidence.ts';
import {
  applyEvidenceBatch,
  initialBeliefState,
  type BeliefState,
} from '../../supabase/functions/_shared/profile/promotion.ts';
import type {
  EmbeddingRow,
  EntityRow,
  MemoryUpdatePatch,
  TopicRow,
} from '../../supabase/functions/process-memory/rows.ts';
import type {
  LoadedMemory,
  MemoryFailurePatch,
  MemoryReadyPatch,
  ProcessingRunRecord,
  ProcessingStore,
} from '../../supabase/functions/process-memory/store.ts';

interface StoredEvidence extends PreferenceEvidenceRow {
  createdAt: string;
}

export interface FakeStoreState {
  memory: LoadedMemory;
  patch?: MemoryUpdatePatch;
  entities: EntityRow[];
  topics: TopicRow[];
  embedding?: EmbeddingRow;
  evidence: StoredEvidence[];
  beliefs: Map<string, BeliefState & { facet: string; attribute: string }>;
  runs: ProcessingRunRecord[];
  ready?: MemoryReadyPatch;
  failure?: MemoryFailurePatch;
  applyCount: number;
}

export interface FakeStoreOptions {
  signedUrl?: string | null;
  /** Force createSignedAssetUrl / markProcessing / a specific method to throw. */
  failOn?: {
    markProcessing?: boolean;
    saveExtraction?: boolean;
    upsertEmbedding?: boolean;
  };
  /** Clock for evidence createdAt / processedAt. */
  clock?: () => string;
}

export function createFakeStore(memory: LoadedMemory, opts: FakeStoreOptions = {}) {
  const clock = opts.clock ?? (() => new Date().toISOString());
  const state: FakeStoreState = {
    memory: { ...memory },
    entities: [],
    topics: [],
    evidence: [],
    beliefs: new Map(),
    runs: [],
    applyCount: 0,
  };

  function beliefKey(facet: string, normalizedAttribute: string, context: Record<string, unknown>): string {
    return `${facet}|${normalizedAttribute}|${hashJson(context ?? {})}`;
  }

  const store: ProcessingStore = {
    async loadMemory(memoryId) {
      return memoryId === state.memory.id ? { ...state.memory } : null;
    },
    async createSignedAssetUrl() {
      return opts.signedUrl ?? 'https://signed.example/asset';
    },
    async markProcessing(memoryId) {
      if (opts.failOn?.markProcessing) throw new Error('markProcessing boom');
      if (memoryId !== state.memory.id) return false;
      state.memory.status = 'processing';
      return true;
    },
    async saveExtraction(_memoryId, patch) {
      if (opts.failOn?.saveExtraction) throw new Error('saveExtraction boom');
      state.patch = patch;
    },
    async replaceEntities(_memoryId, rows) {
      state.entities = [...rows];
    },
    async replaceTopics(_memoryId, rows) {
      state.topics = [...rows];
    },
    async getEmbeddingInputHash() {
      return state.embedding?.input_hash ?? null;
    },
    async upsertEmbedding(row) {
      if (opts.failOn?.upsertEmbedding) throw new Error('upsertEmbedding boom');
      state.embedding = { ...row };
    },
    async insertPreferenceEvidence(rows) {
      for (const r of rows) {
        const exists = state.evidence.some((e) => e.dedupeKey === r.dedupeKey);
        if (!exists) state.evidence.push({ ...r, createdAt: clock() });
      }
    },
    async applyPreferenceEvidence(_userId, _memoryId) {
      state.applyCount += 1;
      // Recompute every touched belief key from the full evidence history.
      const groups = new Map<string, StoredEvidence[]>();
      for (const e of state.evidence) {
        const key = beliefKey(e.facet, e.normalizedAttribute, e.context);
        const list = groups.get(key) ?? [];
        list.push(e);
        groups.set(key, list);
      }
      for (const [key, list] of groups) {
        list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const observations = list.map((e) => ({
          computedWeight: e.computedWeight,
          polarity: e.polarity,
          ownershipConfidence: e.ownershipConfidence,
          observedAt: e.createdAt,
        }));
        const next = applyEvidenceBatch(initialBeliefState(), observations);
        state.beliefs.set(key, { ...next, facet: list[0].facet, attribute: list[0].attribute });
      }
    },
    async markReady(_memoryId, patch) {
      state.ready = patch;
      state.memory.status = patch.status;
    },
    async markFailure(_memoryId, patch) {
      state.failure = patch;
      state.memory.status = patch.status;
      if (patch.incrementAttempt) state.memory.processingAttempts += 1;
    },
    async recordRun(run) {
      state.runs.push(run);
    },
  };

  return { store, state };
}
