/**
 * LOCKED SHARED CONTRACT — memory domain.
 *
 * Source of truth for both the Expo client and Supabase Edge Functions (Deno).
 * Enums are declared as `as const` arrays so they are usable at runtime for
 * validation in both environments without any dependency.
 *
 * Changes require coordinator (lead orchestrator) approval. Implementation
 * agents must import from this file and must not redeclare these types.
 */

export const MEMORY_SOURCE_TYPES = [
  'text',
  'web_url',
  'instagram',
  'youtube',
  'image',
  'screenshot',
  'photo',
  'video',
  'file',
  'unknown',
] as const;
export type MemorySourceType = (typeof MEMORY_SOURCE_TYPES)[number];

export const MEMORY_SOURCE_CHANNELS = [
  'app_upload',
  'ios_share_extension',
  'android_share_target',
  'browser_extension',
  'instagram_dm',
  'email_forward',
  'manual_entry',
  'unknown',
] as const;
export type MemorySourceChannel = (typeof MEMORY_SOURCE_CHANNELS)[number];

export const MEMORY_STATUSES = [
  'received',
  'uploaded',
  'queued',
  'processing',
  'ready',
  'needs_review',
  'failed',
] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

export const CONTENT_TYPES = [
  'place',
  'place_collection',
  'event',
  'product',
  'person',
  'article',
  'research',
  'design_inspiration',
  'food',
  'task',
  'general_inspiration',
  'other',
] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

export const INTEREST_OWNERS = [
  'user',
  'friend',
  'partner',
  'family',
  'work',
  'unknown',
] as const;
export type InterestOwner = (typeof INTEREST_OWNERS)[number];

export const SAVE_INTENTS = [
  'personal_interest',
  'future_action',
  'research',
  'work',
  'gift',
  'aspiration',
  'humor',
  'negative_example',
  'temporary_need',
  'unknown',
] as const;
export type SaveIntent = (typeof SAVE_INTENTS)[number];

export interface CaptureContext {
  timezone?: string;
  locale?: string;
  latitude?: number;
  longitude?: number;
  sharedFromApp?: string;
}

export interface CreateMemoryRequest {
  /** Client-generated UUID; allows upload-first flows to pre-assign the ID. */
  memoryId?: string;
  sourceType: MemorySourceType;
  sourceChannel: MemorySourceChannel;
  sourceUrl?: string;
  rawText?: string;
  /** Storage path within the private memory-assets bucket: {userId}/{memoryId}/original.{ext} */
  assetPath?: string;
  mimeType?: string;
  originalFilename?: string;
  captureContext?: CaptureContext;
  /** ISO 8601 */
  clientCreatedAt?: string;
  idempotencyKey: string;
}

export interface CreateMemoryResponse {
  memoryId: string;
  status: MemoryStatus;
  duplicateOfMemoryId?: string;
}

/** Message enqueued on the `memory-processing` pgmq queue. */
export interface MemoryProcessingMessage {
  schemaVersion: '1.0';
  memoryId: string;
  userId: string;
  attempt: number;
  /** ISO 8601 */
  enqueuedAt: string;
}

export const MEMORY_QUEUE_NAME = 'memory-processing';

export const API_ERROR_CODES = [
  'UNAUTHORIZED',
  'INVALID_REQUEST',
  'ASSET_NOT_FOUND',
  'ASSET_NOT_OWNED',
  'UNSUPPORTED_SOURCE',
  'QUEUE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiError {
  error: {
    code: ApiErrorCode | string;
    message: string;
    retryable: boolean;
    details?: Record<string, unknown>;
  };
}

/** Private storage bucket for original assets and thumbnails. */
export const MEMORY_ASSETS_BUCKET = 'memory-assets';
