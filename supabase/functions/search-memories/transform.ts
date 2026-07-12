/**
 * Pure transformation from database rows to the `SearchMemoriesResponse` shape.
 *
 * Two inputs are combined:
 *   - score rows returned by the `search_memories_hybrid` RPC
 *     (memory_id + component scores), and
 *   - the corresponding `memories` rows (card fields + extraction JSON).
 *
 * Results are emitted in RPC (score) order; rows the caller could not load
 * (e.g. filtered out by RLS) are skipped. Thumbnail signing happens in the
 * Deno entrypoint; the signed URL is passed in via `thumbnailUrlByMemoryId`.
 *
 * No Deno-only APIs — importable by the Deno runtime and by vitest.
 */

import {
  CONTENT_TYPES,
  MEMORY_SOURCE_TYPES,
  MEMORY_STATUSES,
  type ContentType,
  type MemoryCardDTO,
  type MemorySourceType,
  type MemoryStatus,
  type SearchResultItem,
} from '../_shared/contracts/index.ts';
import { buildMatchReasons, type ComponentScores } from './match-reasons.ts';

/** Row shape returned by the `search_memories_hybrid` RPC. */
export interface HybridScoreRow {
  memory_id: string;
  score: number | string;
  vector_similarity: number | string | null;
  fulltext_rank: number | string | null;
  recency_score: number | string | null;
}

/** Minimal `memories` row shape needed to build a card. */
export interface MemoryRow {
  id: string;
  status: string | null;
  source_type: string | null;
  source_url: string | null;
  asset_path: string | null;
  title: string | null;
  summary: string | null;
  content_type: string | null;
  extraction: unknown;
  needs_review: boolean | null;
  capture_context: unknown;
  client_created_at: string | null;
  created_at: string | null;
}

/** Columns the entrypoint must select from `memories`. */
export const MEMORY_CARD_COLUMNS =
  'id, status, source_type, source_url, asset_path, title, summary, content_type, extraction, needs_review, capture_context, client_created_at, created_at';

const MAX_TOPICS = 6;

function toNumber(v: number | string | null | undefined, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asContentType(v: string | null): ContentType {
  return v && (CONTENT_TYPES as readonly string[]).includes(v) ? (v as ContentType) : 'other';
}

function asSourceType(v: string | null): MemorySourceType {
  return v && (MEMORY_SOURCE_TYPES as readonly string[]).includes(v) ? (v as MemorySourceType) : 'unknown';
}

function asStatus(v: string | null): MemoryStatus {
  return v && (MEMORY_STATUSES as readonly string[]).includes(v) ? (v as MemoryStatus) : 'ready';
}

interface ExtractionLike {
  topics?: Array<{ label?: unknown; confidence?: unknown }>;
  location?: {
    name?: unknown;
    city?: unknown;
    latitude?: unknown;
    longitude?: unknown;
  };
}

function parseExtraction(raw: unknown): ExtractionLike | null {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof raw !== 'object' || raw === null) return null;
  return raw as ExtractionLike;
}

function deriveTopics(extraction: ExtractionLike | null): string[] {
  const topics = extraction?.topics;
  if (!Array.isArray(topics)) return [];
  return topics
    .map((t) => ({
      label: typeof t?.label === 'string' ? t.label.trim() : '',
      confidence: typeof t?.confidence === 'number' ? t.confidence : 0,
    }))
    .filter((t) => t.label !== '')
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, MAX_TOPICS)
    .map((t) => t.label);
}

function deriveLocation(extraction: ExtractionLike | null): MemoryCardDTO['location'] | undefined {
  const loc = extraction?.location;
  if (!loc || typeof loc !== 'object') return undefined;
  const name = typeof loc.name === 'string' && loc.name.trim() !== '' ? loc.name : undefined;
  const city = typeof loc.city === 'string' && loc.city.trim() !== '' ? loc.city : undefined;
  const latitude = typeof loc.latitude === 'number' && Number.isFinite(loc.latitude) ? loc.latitude : undefined;
  const longitude = typeof loc.longitude === 'number' && Number.isFinite(loc.longitude) ? loc.longitude : undefined;
  if (name === undefined && city === undefined && latitude === undefined && longitude === undefined) {
    return undefined;
  }
  const out: NonNullable<MemoryCardDTO['location']> = {};
  if (name !== undefined) out.name = name;
  if (city !== undefined) out.city = city;
  if (latitude !== undefined) out.latitude = latitude;
  if (longitude !== undefined) out.longitude = longitude;
  return out;
}

/**
 * Map a raw `memories` row to a `MemoryCardDTO`. `thumbnailUrl` is attached
 * separately by the caller after signing, so it is omitted here.
 */
export function buildMemoryCard(row: MemoryRow): MemoryCardDTO {
  const extraction = parseExtraction(row.extraction);
  const card: MemoryCardDTO = {
    id: row.id,
    status: asStatus(row.status),
    sourceType: asSourceType(row.source_type),
    title: row.title && row.title.trim() !== '' ? row.title : '(untitled)',
    summary: row.summary ?? '',
    contentType: asContentType(row.content_type),
    topics: deriveTopics(extraction),
    capturedAt: row.client_created_at ?? row.created_at ?? new Date(0).toISOString(),
    needsReview: row.needs_review === true,
  };
  if (row.source_url) card.sourceUrl = row.source_url;
  const location = deriveLocation(extraction);
  if (location) card.location = location;
  return card;
}

export interface AssembleResultsInput {
  scoreRows: HybridScoreRow[];
  memoryRows: MemoryRow[];
  query: string;
  /** Signed thumbnail URLs keyed by memory id (only for rows that have one). */
  thumbnailUrlByMemoryId?: Record<string, string>;
}

/**
 * Combine RPC score rows with loaded memory rows into ordered search results.
 * Score order is preserved; rows missing from `memoryRows` are dropped.
 */
export function assembleResults(input: AssembleResultsInput): SearchResultItem[] {
  const { scoreRows, memoryRows, query, thumbnailUrlByMemoryId } = input;
  const byId = new Map<string, MemoryRow>();
  for (const row of memoryRows) byId.set(row.id, row);

  const results: SearchResultItem[] = [];
  for (const scoreRow of scoreRows) {
    const memoryRow = byId.get(scoreRow.memory_id);
    if (!memoryRow) continue;

    const card = buildMemoryCard(memoryRow);
    const signed = thumbnailUrlByMemoryId?.[scoreRow.memory_id];
    if (signed) card.thumbnailUrl = signed;

    const scores: ComponentScores = {
      vectorSimilarity: toNumber(scoreRow.vector_similarity),
      fulltextRank: toNumber(scoreRow.fulltext_rank),
      recencyScore: toNumber(scoreRow.recency_score),
    };

    results.push({
      ...card,
      score: toNumber(scoreRow.score),
      matchReasons: buildMatchReasons(query, card, scores),
    });
  }
  return results;
}

/**
 * Derive the conventional thumbnail storage path for a memory, following
 * `{userId}/{memoryId}/thumbnail.{ext}`. Extension is taken from the original
 * asset path when available, else defaults to `jpg`.
 */
export function deriveThumbnailPath(
  userId: string,
  memoryId: string,
  assetPath: string | null,
): string {
  let ext = 'jpg';
  if (assetPath) {
    const match = /\.([a-z0-9]+)$/i.exec(assetPath);
    if (match) ext = match[1].toLowerCase();
  }
  return `${userId}/${memoryId}/thumbnail.${ext}`;
}
