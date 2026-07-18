/**
 * Effective-metadata resolution (pure). Priority order:
 *   1. explicit user correction (latest per correction type)
 *   2. model annotation
 *   3. missing
 * The original saved item is never consulted for overrides — it is immutable.
 */

import type {
  DetectedLocation,
  DetectedTime,
  SavedItemAnnotation,
  SavedItemPrimaryType,
} from '@/types/annotation';
import type {
  DateCorrectionValue,
  LocationCorrectionValue,
  TypeCorrectionValue,
  UserCorrection,
} from '@/types/correction';

export interface EffectiveMetadata {
  primaryType?: SavedItemPrimaryType;
  location?: DetectedLocation;
  eventTime?: DetectedTime;
  topics: string[];
  /** True when any field came from a user correction (never overwritten by AI). */
  corrected: {
    primaryType: boolean;
    location: boolean;
    eventTime: boolean;
  };
}

const PRIMARY_TYPES: readonly SavedItemPrimaryType[] = [
  'event', 'food', 'place', 'product', 'reading', 'idea', 'person', 'travel', 'other',
];

function latestCorrection(
  corrections: readonly UserCorrection[],
  type: UserCorrection['correctionType'],
): UserCorrection | undefined {
  let latest: UserCorrection | undefined;
  for (const c of corrections) {
    if (c.correctionType !== type) continue;
    if (!latest || c.createdAt > latest.createdAt) latest = c;
  }
  return latest;
}

function isTypeCorrectionValue(value: unknown): value is TypeCorrectionValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    PRIMARY_TYPES.includes((value as TypeCorrectionValue).primaryType)
  );
}

function isLocationValue(value: unknown): value is LocationCorrectionValue {
  return typeof value === 'object' && value !== null;
}

function isDateValue(value: unknown): value is DateCorrectionValue {
  return typeof value === 'object' && value !== null;
}

/**
 * Resolves the metadata the UI should display / organize by. A later AI
 * annotation update can never override a user correction: corrections always
 * win regardless of annotation revision or arrival order.
 */
export function resolveEffectiveMetadata(
  annotation: SavedItemAnnotation | undefined | null,
  corrections: readonly UserCorrection[] = [],
): EffectiveMetadata {
  const typeCorrection = latestCorrection(corrections, 'type');
  const locationCorrection = latestCorrection(corrections, 'location');
  const dateCorrection = latestCorrection(corrections, 'date');

  const correctedType = isTypeCorrectionValue(typeCorrection?.correctedValue)
    ? typeCorrection.correctedValue.primaryType
    : undefined;
  const correctedLocation = isLocationValue(locationCorrection?.correctedValue)
    ? locationCorrection.correctedValue
    : undefined;
  const correctedDate = isDateValue(dateCorrection?.correctedValue)
    ? dateCorrection.correctedValue
    : undefined;

  return {
    primaryType: correctedType ?? annotation?.primaryType,
    location: correctedLocation ?? annotation?.location,
    eventTime: correctedDate ?? annotation?.eventTime,
    topics: annotation?.topics ?? [],
    corrected: {
      primaryType: correctedType !== undefined,
      location: correctedLocation !== undefined,
      eventTime: correctedDate !== undefined,
    },
  };
}

/**
 * Stale-response guard: only accept an annotation update whose revision is
 * strictly newer than what we already hold ("first response wins" is banned).
 */
export function isNewerAnnotation(
  current: SavedItemAnnotation | undefined | null,
  incoming: SavedItemAnnotation,
): boolean {
  if (!current) return true;
  if (current.savedItemId !== incoming.savedItemId) return true;
  return incoming.revision > current.revision;
}

/** Valid, finite, in-range coordinates only. */
export function hasValidCoordinates(
  location: DetectedLocation | undefined,
): location is DetectedLocation & { latitude: number; longitude: number } {
  const lat = location?.latitude;
  const lng = location?.longitude;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}
