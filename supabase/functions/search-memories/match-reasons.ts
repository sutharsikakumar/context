/**
 * Pure match-reason formatting.
 *
 * Turns the component scores returned by `search_memories_hybrid`
 * (vector similarity, full-text rank, recency) plus lexical overlap between the
 * query and the card into short, human-readable reasons shown under each result.
 *
 * No Deno-only APIs — importable by the Deno runtime and by vitest.
 */

import type { ContentType, MemoryCardDTO } from '../_shared/contracts/index.ts';

export interface ComponentScores {
  /** Cosine similarity component, expected 0..1. */
  vectorSimilarity: number;
  /** Normalized full-text rank, expected 0..1. */
  fulltextRank: number;
  /** Recency component, expected 0..1. */
  recencyScore: number;
}

/** Thresholds are starting points, not tuned values — kept in one place. */
export const MATCH_REASON_THRESHOLDS = {
  strongSemantic: 0.78,
  semantic: 0.5,
  strongText: 0.4,
  recent: 0.8,
} as const;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'for', 'with',
  'my', 'me', 'i', 'that', 'this', 'it', 'is', 'was', 'near', 'from', 'by',
  'saved', 'save', 'find', 'show', 'about', 'some', 'any', 'all',
]);

/** Human labels for content types when a reason references them. */
const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  place: 'place',
  place_collection: 'collection of places',
  event: 'event',
  product: 'product',
  person: 'person',
  article: 'article',
  research: 'research item',
  design_inspiration: 'design inspiration',
  food: 'food spot',
  task: 'task',
  general_inspiration: 'inspiration',
  other: 'item',
};

/** Split a query into meaningful lowercase terms (drops stopwords and punctuation). */
export function tokenizeQuery(query: string): string[] {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  // De-duplicate while preserving order.
  return [...new Set(terms)];
}

function cardHaystack(card: MemoryCardDTO): string {
  const parts: string[] = [card.title, card.summary, ...card.topics];
  if (card.location?.name) parts.push(card.location.name);
  if (card.location?.city) parts.push(card.location.city);
  return parts.join(' ').toLowerCase();
}

function locationHaystack(card: MemoryCardDTO): string {
  return [card.location?.name, card.location?.city].filter(Boolean).join(' ').toLowerCase();
}

function formatList(items: string[], max: number): string {
  const shown = items.slice(0, max);
  return shown.map((t) => `"${t}"`).join(', ');
}

/**
 * Build up to a handful of match reasons for a single result. Always returns at
 * least one reason so the UI never renders an empty explanation.
 */
export function buildMatchReasons(
  query: string,
  card: MemoryCardDTO,
  scores: ComponentScores,
): string[] {
  const reasons: string[] = [];
  const terms = tokenizeQuery(query);
  const haystack = cardHaystack(card);

  // 1. Lexical / full-text overlap.
  const matchedTerms = terms.filter((t) => haystack.includes(t));
  if (matchedTerms.length > 0) {
    reasons.push(`Mentions ${formatList(matchedTerms, 3)}`);
  } else if (scores.fulltextRank >= MATCH_REASON_THRESHOLDS.strongText) {
    reasons.push('Matches the words in your search');
  }

  // 2. Location overlap.
  const locHay = locationHaystack(card);
  if (locHay) {
    const locMatch = terms.some((t) => locHay.includes(t));
    const place = card.location?.city || card.location?.name;
    if (locMatch && place) {
      reasons.push(`Located near ${place}`);
    }
  }

  // 3. Semantic (vector) similarity.
  if (scores.vectorSimilarity >= MATCH_REASON_THRESHOLDS.strongSemantic) {
    reasons.push('Strong match in meaning');
  } else if (scores.vectorSimilarity >= MATCH_REASON_THRESHOLDS.semantic) {
    reasons.push('Similar in meaning');
  }

  // 4. Content-type reference in the query (e.g. "events", "videos", "places").
  const typeLabel = CONTENT_TYPE_LABEL[card.contentType];
  if (typeLabel) {
    const typeTokens = new Set(tokenizeQuery(typeLabel));
    const referencesType = terms.some(
      (t) => typeTokens.has(t) || t === `${card.contentType}` || t === `${card.contentType}s`,
    );
    if (referencesType) reasons.push(`Is a ${typeLabel}`);
  }

  // 5. Recency.
  if (scores.recencyScore >= MATCH_REASON_THRESHOLDS.recent) {
    reasons.push('Saved recently');
  }

  // De-duplicate and cap.
  const deduped = [...new Set(reasons)].slice(0, 4);
  if (deduped.length === 0) return ['Related to your search'];
  return deduped;
}
