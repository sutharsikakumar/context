/**
 * Map-data selectors and clustering (pure, vendor-neutral). Only items with
 * valid coordinates become markers; everything else stays available in the
 * card view and is surfaced via `unmappedCount`.
 */

import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import { hasValidCoordinates } from '@/services/annotations/effectiveMetadata';
import type { SavedItemPrimaryType } from '@/types/annotation';
import type { SavedItem } from '@/types/saved-item';

export interface SavedItemMapPoint {
  savedItemId: string;
  latitude: number;
  longitude: number;
  primaryType?: SavedItemPrimaryType;
  label?: string;
}

export interface MapSelection {
  points: SavedItemMapPoint[];
  /** Items in the collection that have no usable coordinates. */
  unmappedCount: number;
}

export function selectMapPoints(
  items: readonly SavedItem[],
  effectiveById: ReadonlyMap<string, EffectiveMetadata>,
): MapSelection {
  const points: SavedItemMapPoint[] = [];
  let unmappedCount = 0;

  for (const item of items) {
    const effective = effectiveById.get(item.id);
    const location = effective?.location;
    if (hasValidCoordinates(location)) {
      points.push({
        savedItemId: item.id,
        latitude: location.latitude,
        longitude: location.longitude,
        primaryType: effective?.primaryType,
        label: location.name ?? location.city,
      });
    } else {
      unmappedCount += 1;
    }
  }

  return { points, unmappedCount };
}

export interface MapCluster {
  id: string;
  latitude: number;
  longitude: number;
  points: SavedItemMapPoint[];
}

/**
 * Grid clustering: points within the same cell (cellSizeDeg) merge into one
 * cluster positioned at the centroid. Deterministic and vendor-neutral.
 */
export function clusterMapPoints(
  points: readonly SavedItemMapPoint[],
  cellSizeDeg: number,
): MapCluster[] {
  if (cellSizeDeg <= 0) {
    return points.map((p) => ({
      id: p.savedItemId,
      latitude: p.latitude,
      longitude: p.longitude,
      points: [p],
    }));
  }

  const cells = new Map<string, SavedItemMapPoint[]>();
  for (const p of points) {
    const key = `${Math.floor(p.latitude / cellSizeDeg)}:${Math.floor(p.longitude / cellSizeDeg)}`;
    const bucket = cells.get(key) ?? [];
    bucket.push(p);
    cells.set(key, bucket);
  }

  const clusters: MapCluster[] = [];
  for (const [key, bucket] of cells) {
    const lat = bucket.reduce((sum, p) => sum + p.latitude, 0) / bucket.length;
    const lng = bucket.reduce((sum, p) => sum + p.longitude, 0) / bucket.length;
    clusters.push({ id: key, latitude: lat, longitude: lng, points: bucket });
  }
  return clusters;
}

export interface MapBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** Bounds covering all points, padded; falls back to a world-ish view. */
export function computeBounds(points: readonly SavedItemMapPoint[]): MapBounds {
  if (points.length === 0) {
    return { minLat: -50, maxLat: 60, minLng: -130, maxLng: 140 };
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.latitude);
    maxLat = Math.max(maxLat, p.latitude);
    minLng = Math.min(minLng, p.longitude);
    maxLng = Math.max(maxLng, p.longitude);
  }
  const latPad = Math.max(0.02, (maxLat - minLat) * 0.2);
  const lngPad = Math.max(0.02, (maxLng - minLng) * 0.2);
  return {
    minLat: minLat - latPad,
    maxLat: maxLat + latPad,
    minLng: minLng - lngPad,
    maxLng: maxLng + lngPad,
  };
}
