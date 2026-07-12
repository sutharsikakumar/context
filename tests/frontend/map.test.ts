import { describe, it, expect } from 'vitest';
import { selectMapMemories } from '../../src/services/memory/map.ts';
import type { MemoryCardDTO } from '../../shared/contracts/index.ts';

function makeCard(over: Partial<MemoryCardDTO> = {}): MemoryCardDTO {
  return {
    id: over.id ?? 'm1',
    status: over.status ?? 'ready',
    sourceType: over.sourceType ?? 'text',
    title: over.title ?? 'Card',
    summary: over.summary ?? '',
    contentType: over.contentType ?? 'place',
    topics: over.topics ?? [],
    capturedAt: over.capturedAt ?? '2026-07-01T00:00:00.000Z',
    needsReview: over.needsReview ?? false,
    location: over.location,
    ...over,
  };
}

describe('selectMapMemories — coordinate filtering', () => {
  it('includes ready memories with valid coordinates', () => {
    const points = selectMapMemories([
      makeCard({ id: 'a', location: { latitude: 40.7, longitude: -74, name: 'NYC', city: 'New York' } }),
    ]);
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ id: 'a', latitude: 40.7, longitude: -74, locationName: 'NYC', city: 'New York' });
  });

  it('includes needs_review memories (processing finished) with coordinates', () => {
    const points = selectMapMemories([
      makeCard({ id: 'b', status: 'needs_review', location: { latitude: 1, longitude: 2 } }),
    ]);
    expect(points.map((p) => p.id)).toEqual(['b']);
  });

  it('excludes in-flight and failed memories even with coordinates', () => {
    const cards = (['queued', 'processing', 'received', 'failed'] as const).map((status, i) =>
      makeCard({ id: `x${i}`, status, location: { latitude: 10, longitude: 10 } }),
    );
    expect(selectMapMemories(cards)).toHaveLength(0);
  });

  it('excludes memories with missing or invalid coordinates', () => {
    const cards = [
      makeCard({ id: 'no-loc' }),
      makeCard({ id: 'partial', location: { latitude: 5 } }),
      makeCard({ id: 'nan', location: { latitude: Number.NaN, longitude: 1 } }),
      makeCard({ id: 'out-of-range', location: { latitude: 200, longitude: 5 } }),
      makeCard({ id: 'lng-out', location: { latitude: 5, longitude: 999 } }),
    ];
    expect(selectMapMemories(cards)).toHaveLength(0);
  });

  it('accepts the equator/prime-meridian (0,0) as valid', () => {
    const points = selectMapMemories([makeCard({ id: 'origin', location: { latitude: 0, longitude: 0 } })]);
    expect(points.map((p) => p.id)).toEqual(['origin']);
  });
});
