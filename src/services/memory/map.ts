/**
 * Map-data selector (data only — no map UI). Returns ready memories that carry
 * usable coordinates, so a map screen can render pins by wiring this contract.
 * Pure and unit-testable.
 */

import type { MemoryCardDTO } from '@shared/contracts';

export interface MapMemoryPoint {
  id: string;
  title: string;
  latitude: number;
  longitude: number;
  contentType: MemoryCardDTO['contentType'];
  locationName?: string;
  city?: string;
}

function hasCoordinates(
  card: MemoryCardDTO,
): card is MemoryCardDTO & { location: { latitude: number; longitude: number } } {
  const lat = card.location?.latitude;
  const lng = card.location?.longitude;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

/**
 * Selects ready (or ready-but-needs-review) memories with valid coordinates.
 * In-flight/failed memories are excluded — they have no trustworthy location.
 */
export function selectMapMemories(cards: MemoryCardDTO[]): MapMemoryPoint[] {
  const points: MapMemoryPoint[] = [];
  for (const card of cards) {
    const isReady = card.status === 'ready' || card.status === 'needs_review';
    if (!isReady) continue;
    if (!hasCoordinates(card)) continue;
    points.push({
      id: card.id,
      title: card.title,
      latitude: card.location.latitude,
      longitude: card.location.longitude,
      contentType: card.contentType,
      locationName: card.location.name,
      city: card.location.city,
    });
  }
  return points;
}
