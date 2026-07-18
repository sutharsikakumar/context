/**
 * Smart-collection assignment (pure, deterministic). Typed service logic —
 * never embedded in React components.
 *
 * Order of operations (per brief):
 *   1. Stable system collections are handled by membership resolution.
 *   2. Compare the item to EXISTING smart collections via their definitions.
 *   3. Auto-add only at high confidence; suggest at medium confidence.
 *   4. Never re-add excluded (manually removed) items.
 *   5. Propose a NEW smart collection only when multiple items form a
 *      meaningful context cluster (multiple shared signals).
 *
 * No step here infers persistent user preferences from passive saves.
 */

import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import type { Collection, CollectionExclusion } from '@/types/collection';
import type { SavedItem } from '@/types/saved-item';

export interface SmartAssignment {
  collectionId: string;
  savedItemId: string;
  confidence: number;
  reason: string;
}

export interface SmartEvaluation {
  /** confidence ≥ 0.8 — add automatically (source: smart_rule). */
  autoAdd: SmartAssignment[];
  /** 0.5 ≤ confidence < 0.8 — surface as a suggestion, never auto-applied. */
  suggestions: SmartAssignment[];
}

const AUTO_ADD_THRESHOLD = 0.8;
const SUGGEST_THRESHOLD = 0.5;

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

/** Scores one item against one smart collection's definition. */
export function scoreItemForCollection(
  collection: Collection,
  effective: EffectiveMetadata,
): { confidence: number; reasons: string[] } {
  const def = collection.definition;
  if (!def) return { confidence: 0, reasons: [] };

  const reasons: string[] = [];
  let matched = 0;
  let required = 0;

  if (def.primaryType) {
    required += 1;
    if (effective.primaryType === def.primaryType) {
      matched += 1;
      reasons.push(`type: ${def.primaryType}`);
    }
  }

  const defCity = def.location?.city;
  if (defCity) {
    required += 1;
    if (effective.location?.city && normalize(effective.location.city) === normalize(defCity)) {
      matched += 1;
      reasons.push(`location: ${defCity}`);
    }
  }

  if (def.topics?.length) {
    required += 1;
    const itemTopics = new Set(effective.topics.map(normalize));
    const hit = def.topics.find((t) => itemTopics.has(normalize(t)));
    if (hit) {
      matched += 1;
      reasons.push(`topic: ${hit}`);
    }
  }

  if (def.dateRange?.start || def.dateRange?.end) {
    required += 1;
    const start = effective.eventTime?.start;
    if (
      start &&
      (!def.dateRange.start || start >= def.dateRange.start) &&
      (!def.dateRange.end || start <= def.dateRange.end)
    ) {
      matched += 1;
      reasons.push('date range');
    }
  }

  if (required === 0 || matched === 0) return { confidence: 0, reasons: [] };

  // All criteria matched → high confidence; partial matches scale down.
  const confidence = matched / required;
  return { confidence, reasons };
}

/** Evaluates one item against all existing smart collections. */
export function evaluateSmartCollections(
  item: SavedItem,
  effective: EffectiveMetadata,
  collections: readonly Collection[],
  exclusions: readonly CollectionExclusion[],
  existingMemberCollectionIds: ReadonlySet<string>,
): SmartEvaluation {
  const autoAdd: SmartAssignment[] = [];
  const suggestions: SmartAssignment[] = [];

  for (const collection of collections) {
    if (collection.type !== 'smart') continue;
    if (existingMemberCollectionIds.has(collection.id)) continue;
    const isExcluded = exclusions.some(
      (x) => x.collectionId === collection.id && x.savedItemId === item.id,
    );
    if (isExcluded) continue;

    const { confidence, reasons } = scoreItemForCollection(collection, effective);
    const assignment: SmartAssignment = {
      collectionId: collection.id,
      savedItemId: item.id,
      confidence,
      reason: reasons.join(' · '),
    };
    if (confidence >= AUTO_ADD_THRESHOLD) autoAdd.push(assignment);
    else if (confidence >= SUGGEST_THRESHOLD) suggestions.push(assignment);
  }

  return { autoAdd, suggestions };
}

/** Low-value names that must never be auto-created. */
const BANNED_COLLECTION_NAMES = new Set([
  'interesting', 'miscellaneous', 'things i saved', 'general', 'other ideas', 'other', 'stuff',
]);

export interface ClusterCandidate {
  name: string;
  city?: string;
  topic?: string;
  itemIds: string[];
  signals: string[];
}

/**
 * A new smart collection requires a REAL cluster: at least `minItems` items
 * sharing at least two signals (e.g. same city + repeated topic). One-off
 * items never spawn collections, and low-value names are rejected.
 */
export function findNewCollectionCandidates(
  itemsWithMetadata: readonly { item: SavedItem; effective: EffectiveMetadata }[],
  existingCollections: readonly Collection[],
  minItems = 3,
): ClusterCandidate[] {
  const byCityTopic = new Map<string, { city: string; topic: string; ids: string[] }>();

  for (const { item, effective } of itemsWithMetadata) {
    const city = effective.location?.city;
    if (!city) continue;
    for (const topic of effective.topics) {
      const key = `${normalize(city)}|${normalize(topic)}`;
      const bucket = byCityTopic.get(key) ?? { city, topic, ids: [] };
      bucket.ids.push(item.id);
      byCityTopic.set(key, bucket);
    }
  }

  const existingNames = new Set(existingCollections.map((c) => normalize(c.name)));
  const candidates: ClusterCandidate[] = [];

  for (const bucket of byCityTopic.values()) {
    if (bucket.ids.length < minItems) continue;
    const name = `${bucket.topic} in ${bucket.city}`;
    if (BANNED_COLLECTION_NAMES.has(normalize(name))) continue;
    if (existingNames.has(normalize(name))) continue;
    candidates.push({
      name,
      city: bucket.city,
      topic: bucket.topic,
      itemIds: bucket.ids,
      signals: ['shared city', 'repeated topic'],
    });
  }

  return candidates;
}
