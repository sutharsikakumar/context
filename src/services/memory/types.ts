/**
 * Frontend service-layer input types. Response/DTO types come from the locked
 * `@shared/contracts`; these describe the ergonomic call sites the app uses.
 */

import type {
  CaptureContext,
  MemoryCardDTO,
  MemorySourceChannel,
} from '@shared/contracts';

export interface CreateTextMemoryInput {
  text: string;
  sourceChannel?: MemorySourceChannel;
  captureContext?: CaptureContext;
  /** Optional client-supplied idempotency key; else derived from a fresh id. */
  idempotencyKey?: string;
}

export interface CreateUrlMemoryInput {
  url: string;
  sourceChannel?: MemorySourceChannel;
  captureContext?: CaptureContext;
  idempotencyKey?: string;
}

export interface UploadAssetInput {
  /** Local file URI (from image picker / share intent). */
  fileUri: string;
  mimeType?: string;
  originalFilename?: string;
  sourceChannel?: MemorySourceChannel;
  captureContext?: CaptureContext;
  idempotencyKey?: string;
  /**
   * Invoked with a client-only `uploading` card BEFORE the storage upload
   * starts, so the UI can render an optimistic card immediately. The card
   * carries the pre-assigned memory id, so the later `queued` card (same id)
   * replaces it on upsert.
   */
  onOptimisticCard?: (card: MemoryCardDTO) => void;
}

export interface ListMemoriesOptions {
  limit?: number;
  /** Keyset pagination cursor: only rows created strictly before this ISO ts. */
  createdBefore?: string;
}

/**
 * Result of a create call: the pre-assigned memory id, its returned status, and
 * an optimistic card the UI can render immediately.
 */
export interface CreateMemoryResult {
  memoryId: string;
  duplicateOfMemoryId?: string;
  card: MemoryCardDTO;
}
