import { describe, it, expect } from 'vitest';
import {
  FakeEmbeddingProvider,
  FakeExtractionProvider,
  ThrowingExtractionProvider,
} from '../../supabase/functions/_shared/ai/fake.ts';
import { processMemory, type ProcessMemoryDeps } from '../../supabase/functions/process-memory/pipeline.ts';
import type { LoadedMemory } from '../../supabase/functions/process-memory/store.ts';
import { createFakeStore } from './fake-store.ts';

function loadedMemory(overrides: Partial<LoadedMemory> = {}): LoadedMemory {
  return {
    id: 'mem-1',
    userId: 'user-1',
    sourceType: 'text',
    status: 'queued',
    processingAttempts: 0,
    ...overrides,
  };
}

function baseDeps(store: ProcessMemoryDeps['store'], over: Partial<ProcessMemoryDeps> = {}): ProcessMemoryDeps {
  return {
    store,
    extraction: new FakeExtractionProvider(),
    embedding: new FakeEmbeddingProvider(),
    maxAttempts: 3,
    providerName: 'fake',
    ...over,
  };
}

describe('processMemory — happy path (text → ready)', () => {
  it('extracts, stores entities/topics, embeds, and marks ready', async () => {
    const { store, state } = createFakeStore(
      loadedMemory({ rawText: 'I love the coffee at Blue Bottle cafe near the park.' }),
    );
    const result = await processMemory('mem-1', baseDeps(store));

    expect(result.outcome).toBe('ready');
    expect(result.archive).toBe(true);
    expect(state.memory.status).toBe('ready');
    expect(state.patch?.normalized_text).toContain('Blue Bottle');
    expect(state.entities.length).toBeGreaterThan(0);
    expect(state.entities[0].normalized_name).toBe(state.entities[0].name.toLowerCase());
    expect(state.topics.length).toBeGreaterThan(0);
    expect(state.embedding?.dimensions).toBe(768);
    expect(state.embedding?.input_hash).toMatch(/^fnv1a64:/);
    // Metrics: an extract run and a final process run were recorded.
    expect(state.runs.some((r) => r.stage === 'extract' && r.status === 'succeeded')).toBe(true);
    expect(state.runs.some((r) => r.stage === 'process' && r.status === 'succeeded')).toBe(true);
  });
});

describe('processMemory — profile evidence + belief update', () => {
  it('creates gated evidence and applies it to a belief', async () => {
    const { store, state } = createFakeStore(
      loadedMemory({ rawText: 'I love the coffee at Blue Bottle cafe.' }),
    );
    const result = await processMemory('mem-1', baseDeps(store));

    expect(result.outcome).toBe('ready');
    expect(state.evidence.length).toBeGreaterThan(0);
    expect(state.applyCount).toBe(1);
    expect(state.beliefs.size).toBeGreaterThan(0);
    for (const belief of state.beliefs.values()) {
      expect(belief.supportingEvidenceCount).toBe(1);
      expect(belief.status).toBe('candidate'); // one passive save stays candidate
    }
  });

  it('is idempotent: reprocessing does not duplicate evidence or multiply influence', async () => {
    const { store, state } = createFakeStore(
      loadedMemory({ rawText: 'I love the coffee at Blue Bottle cafe.' }),
    );
    const deps = baseDeps(store);
    await processMemory('mem-1', deps);
    const evidenceAfterFirst = state.evidence.length;
    const beliefsAfterFirst = state.beliefs.size;

    await processMemory('mem-1', deps);
    expect(state.evidence.length).toBe(evidenceAfterFirst);
    expect(state.beliefs.size).toBe(beliefsAfterFirst);
    for (const belief of state.beliefs.values()) {
      // Still one supporting item — influence was not multiplied.
      expect(belief.supportingEvidenceCount).toBe(1);
    }
  });
});

describe('processMemory — needs_review', () => {
  it('routes low-confidence extraction to needs_review without profile evidence', async () => {
    const { store, state } = createFakeStore(loadedMemory({ rawText: 'random note about nothing' }));
    const result = await processMemory('mem-1', baseDeps(store));

    expect(result.outcome).toBe('needs_review');
    expect(state.memory.status).toBe('needs_review');
    expect(result.reviewReasons).toContain('low_overall_confidence');
    expect(state.evidence.length).toBe(0);
    expect(state.applyCount).toBe(0);
  });
});

describe('processMemory — retry then terminal failure', () => {
  it('retries a throwing provider, then fails terminally without duplicate writes', async () => {
    const { store, state } = createFakeStore(loadedMemory({ rawText: 'anything' }));
    const deps = baseDeps(store, { extraction: new ThrowingExtractionProvider(), maxAttempts: 2 });

    const first = await processMemory('mem-1', deps);
    expect(first.outcome).toBe('retry');
    expect(first.archive).toBe(false);
    expect(state.memory.status).toBe('queued');
    expect(state.memory.processingAttempts).toBe(1);

    const second = await processMemory('mem-1', deps);
    expect(second.outcome).toBe('failed');
    expect(second.archive).toBe(true);
    expect(state.memory.status).toBe('failed');
    expect(state.memory.processingAttempts).toBe(2);

    // No entities / evidence were written on failure.
    expect(state.entities.length).toBe(0);
    expect(state.evidence.length).toBe(0);
    expect(state.runs.some((r) => r.status === 'failed')).toBe(true);
  });
});

describe('processMemory — missing memory', () => {
  it('skips and archives when the memory no longer exists', async () => {
    const { store } = createFakeStore(loadedMemory());
    const result = await processMemory('does-not-exist', baseDeps(store));
    expect(result.outcome).toBe('skipped');
    expect(result.archive).toBe(true);
  });
});

describe('processMemory — embedding skip on unchanged input', () => {
  it('does not re-embed when normalized text is unchanged', async () => {
    const { store, state } = createFakeStore(loadedMemory({ rawText: 'I love the coffee at Blue Bottle cafe.' }));
    const deps = baseDeps(store);
    await processMemory('mem-1', deps);
    const hashAfterFirst = state.embedding?.input_hash;

    // Terminal memories are only reprocessed via the manual trigger path.
    await processMemory('mem-1', deps, { reprocess: true });
    expect(state.embedding?.input_hash).toBe(hashAfterFirst);
    expect(state.runs.some((r) => r.stage === 'embedding' && r.status === 'skipped')).toBe(true);
  });
});
