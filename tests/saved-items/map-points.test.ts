import { describe, expect, it } from 'vitest';

import { resolveEffectiveMetadata } from '../../src/services/annotations/effectiveMetadata.ts';
import {
  clusterMapPoints,
  computeBounds,
  selectMapPoints,
  type SavedItemMapPoint,
} from '../../src/services/map/mapPoints.ts';
import type { SavedItem } from '../../src/types/saved-item.ts';

function item(id: string): SavedItem {
  return { id, userId: 'u1', sourceType: 'text', originalSharedText: id, savedAt: '2026-07-01T00:00:00Z' };
}

function effectiveWithLocation(id: string, latitude?: number, longitude?: number) {
  return resolveEffectiveMetadata(
    {
      id: `a-${id}`, savedItemId: id, revision: 1,
      location: latitude !== undefined ? { latitude, longitude, city: 'Durham' } : undefined,
      createdAt: '2026-07-01T00:00:00Z', updatedAt: '2026-07-01T00:00:00Z',
    },
    [],
  );
}

describe('selectMapPoints', () => {
  it('only items with valid coordinates become markers; the rest are counted', () => {
    const items = [item('a'), item('b'), item('c')];
    const effective = new Map([
      ['a', effectiveWithLocation('a', 36.0, -78.9)],
      ['b', effectiveWithLocation('b')],
      ['c', effectiveWithLocation('c', 999, 0)], // invalid latitude
    ]);
    const selection = selectMapPoints(items, effective);
    expect(selection.points).toHaveLength(1);
    expect(selection.points[0].savedItemId).toBe('a');
    expect(selection.unmappedCount).toBe(2);
  });

  it('items without annotations are counted as unmapped, never dropped', () => {
    const selection = selectMapPoints([item('a')], new Map());
    expect(selection.points).toHaveLength(0);
    expect(selection.unmappedCount).toBe(1);
  });
});

describe('clusterMapPoints', () => {
  const point = (id: string, lat: number, lng: number): SavedItemMapPoint => ({
    savedItemId: id, latitude: lat, longitude: lng,
  });

  it('merges nearby points into one cluster at the centroid', () => {
    const clusters = clusterMapPoints(
      [point('a', 36.0, -78.9), point('b', 36.01, -78.91), point('c', 40.7, -74.0)],
      1,
    );
    expect(clusters).toHaveLength(2);
    const big = clusters.find((c) => c.points.length === 2);
    expect(big).toBeDefined();
    expect(big!.latitude).toBeCloseTo(36.005, 3);
  });

  it('cell size 0 disables clustering', () => {
    const clusters = clusterMapPoints([point('a', 1, 1), point('b', 1, 1)], 0);
    expect(clusters).toHaveLength(2);
  });
});

describe('computeBounds', () => {
  it('pads bounds around the points', () => {
    const bounds = computeBounds([
      { savedItemId: 'a', latitude: 36, longitude: -78 },
      { savedItemId: 'b', latitude: 40, longitude: -74 },
    ]);
    expect(bounds.minLat).toBeLessThan(36);
    expect(bounds.maxLat).toBeGreaterThan(40);
    expect(bounds.minLng).toBeLessThan(-78);
    expect(bounds.maxLng).toBeGreaterThan(-74);
  });
});
