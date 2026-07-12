/**
 * Pure transforms between DB rows / optimistic inputs and the locked
 * `MemoryCardDTO` the UI renders. No I/O; unit-testable.
 */

import type {
  ContentType,
  MemoryCardDTO,
  MemorySourceType,
  MemoryStatus,
} from '@shared/contracts';
import type { MemoryRow } from '@/types/database';

function fallbackTitle(row: Pick<MemoryRow, 'source_type' | 'source_url' | 'original_filename'>): string {
  if (row.original_filename) return row.original_filename;
  if (row.source_url) {
    try {
      return new URL(row.source_url).hostname.replace(/^www\./, '');
    } catch {
      return row.source_url;
    }
  }
  switch (row.source_type) {
    case 'text':
      return 'Text note';
    case 'image':
    case 'screenshot':
    case 'photo':
      return 'Image';
    case 'video':
      return 'Video';
    default:
      return 'Untitled memory';
  }
}

/** Maps a `memories` row (plus its extraction JSON) into a card DTO. */
export function memoryRowToCardDTO(
  row: MemoryRow,
  opts?: { thumbnailUrl?: string },
): MemoryCardDTO {
  const extraction = row.extraction ?? undefined;
  const topics = extraction?.topics?.map((t) => t.label) ?? [];
  const loc = extraction?.location;

  const location =
    loc && (loc.name || loc.city || loc.latitude != null || loc.longitude != null)
      ? {
          name: loc.name,
          city: loc.city,
          latitude: loc.latitude,
          longitude: loc.longitude,
        }
      : undefined;

  return {
    id: row.id,
    status: row.status,
    sourceType: row.source_type,
    sourceUrl: row.source_url ?? undefined,
    thumbnailUrl: opts?.thumbnailUrl,
    title: row.title ?? fallbackTitle(row),
    summary: row.summary ?? '',
    contentType: (row.content_type as ContentType | null) ?? 'other',
    topics,
    location,
    capturedAt: row.client_created_at ?? row.created_at,
    needsReview: row.needs_review ?? false,
  };
}

export interface OptimisticCardInput {
  id: string;
  status: MemoryStatus;
  sourceType: MemorySourceType;
  sourceUrl?: string;
  title?: string;
  summary?: string;
  capturedAt?: string;
}

/**
 * Builds a placeholder card shown immediately after ingest, before the backend
 * has produced an extraction. Rendered in uploading/queued/processing states.
 */
export function optimisticCardDTO(input: OptimisticCardInput): MemoryCardDTO {
  return {
    id: input.id,
    status: input.status,
    sourceType: input.sourceType,
    sourceUrl: input.sourceUrl,
    title: input.title ?? (input.sourceUrl ? input.sourceUrl : 'Saving…'),
    summary: input.summary ?? '',
    contentType: 'other',
    topics: [],
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    needsReview: false,
  };
}
