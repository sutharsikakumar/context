/**
 * Runtime validation of `CreateMemoryRequest` using the LOCKED shared enums.
 * PURE logic — throws `ApiErrorException` with locked codes on failure and
 * returns a normalized, trusted request object on success.
 *
 * NOTE: `userId` is intentionally NOT read from the body. Identity comes only
 * from the verified bearer token (brief §12).
 */
import {
  MEMORY_SOURCE_TYPES,
  MEMORY_SOURCE_CHANNELS,
  type CreateMemoryRequest,
  type MemorySourceType,
  type MemorySourceChannel,
  type CaptureContext,
} from '../_shared/contracts/index.ts';
import { ApiErrorException } from '../_shared/http/errors.ts';
import { parseAssetPath } from './assets.ts';

export const LIMITS = {
  idempotencyKey: 255,
  rawText: 100_000,
  sourceUrl: 4_000,
  mimeType: 255,
  originalFilename: 1_024,
  sharedFromApp: 255,
} as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalid(message: string, details?: Record<string, unknown>): never {
  throw new ApiErrorException('INVALID_REQUEST', message, { details });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireString(
  value: unknown,
  field: string,
  maxLen: number,
): string {
  if (typeof value !== 'string') invalid(`${field} must be a string.`);
  const s = (value as string).trim();
  if (s.length === 0) invalid(`${field} must not be empty.`);
  if (s.length > maxLen) invalid(`${field} exceeds the maximum length of ${maxLen}.`);
  return s;
}

function optionalString(
  value: unknown,
  field: string,
  maxLen: number,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') invalid(`${field} must be a string.`);
  const s = (value as string);
  if (s.length > maxLen) invalid(`${field} exceeds the maximum length of ${maxLen}.`);
  return s;
}

function validateCaptureContext(value: unknown): CaptureContext | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value)) invalid('captureContext must be an object.');
  const ctx: CaptureContext = {};
  const v = value as Record<string, unknown>;

  if (v.timezone !== undefined) ctx.timezone = optionalString(v.timezone, 'captureContext.timezone', 64);
  if (v.locale !== undefined) ctx.locale = optionalString(v.locale, 'captureContext.locale', 32);
  if (v.sharedFromApp !== undefined) {
    ctx.sharedFromApp = optionalString(v.sharedFromApp, 'captureContext.sharedFromApp', LIMITS.sharedFromApp);
  }
  if (v.latitude !== undefined && v.latitude !== null) {
    if (typeof v.latitude !== 'number' || !Number.isFinite(v.latitude) || v.latitude < -90 || v.latitude > 90) {
      invalid('captureContext.latitude must be a number between -90 and 90.');
    }
    ctx.latitude = v.latitude;
  }
  if (v.longitude !== undefined && v.longitude !== null) {
    if (typeof v.longitude !== 'number' || !Number.isFinite(v.longitude) || v.longitude < -180 || v.longitude > 180) {
      invalid('captureContext.longitude must be a number between -180 and 180.');
    }
    ctx.longitude = v.longitude;
  }
  return ctx;
}

/**
 * Validate a parsed JSON body into a trusted `CreateMemoryRequest`.
 * Throws `ApiErrorException('INVALID_REQUEST')` on any schema violation.
 */
export function validateCreateMemoryRequest(body: unknown): CreateMemoryRequest {
  if (!isPlainObject(body)) invalid('Request body must be a JSON object.');
  const b = body as Record<string, unknown>;

  // sourceType (locked enum)
  const sourceType = b.sourceType;
  if (typeof sourceType !== 'string' || !MEMORY_SOURCE_TYPES.includes(sourceType as MemorySourceType)) {
    invalid('sourceType is required and must be a valid MemorySourceType.', {
      allowed: MEMORY_SOURCE_TYPES,
    });
  }

  // sourceChannel (locked enum)
  const sourceChannel = b.sourceChannel;
  if (typeof sourceChannel !== 'string' || !MEMORY_SOURCE_CHANNELS.includes(sourceChannel as MemorySourceChannel)) {
    invalid('sourceChannel is required and must be a valid MemorySourceChannel.', {
      allowed: MEMORY_SOURCE_CHANNELS,
    });
  }

  // idempotencyKey (required)
  const idempotencyKey = requireString(b.idempotencyKey, 'idempotencyKey', LIMITS.idempotencyKey);

  // memoryId (optional UUID)
  let memoryId: string | undefined;
  if (b.memoryId !== undefined && b.memoryId !== null) {
    if (typeof b.memoryId !== 'string' || !UUID_RE.test(b.memoryId)) {
      invalid('memoryId must be a valid UUID.');
    }
    memoryId = b.memoryId;
  }

  // content fields
  const sourceUrl = optionalString(b.sourceUrl, 'sourceUrl', LIMITS.sourceUrl);
  const rawText = optionalString(b.rawText, 'rawText', LIMITS.rawText);
  const assetPath = optionalString(b.assetPath, 'assetPath', 1_024);
  const mimeType = optionalString(b.mimeType, 'mimeType', LIMITS.mimeType);
  const originalFilename = optionalString(b.originalFilename, 'originalFilename', LIMITS.originalFilename);

  // At least one content source (brief §7 step 3).
  const hasUrl = !!sourceUrl && sourceUrl.trim().length > 0;
  const hasText = !!rawText && rawText.trim().length > 0;
  const hasAsset = !!assetPath && assetPath.trim().length > 0;
  if (!hasUrl && !hasText && !hasAsset) {
    invalid('At least one of sourceUrl, rawText, or assetPath is required.');
  }

  // assetPath shape (ownership is checked later against the token).
  if (hasAsset && !parseAssetPath(assetPath!)) {
    invalid('assetPath is malformed. Expected {userId}/{memoryId}/original.{ext}.');
  }

  // clientCreatedAt (optional ISO 8601)
  let clientCreatedAt: string | undefined;
  if (b.clientCreatedAt !== undefined && b.clientCreatedAt !== null) {
    if (typeof b.clientCreatedAt !== 'string' || Number.isNaN(Date.parse(b.clientCreatedAt))) {
      invalid('clientCreatedAt must be an ISO 8601 timestamp.');
    }
    clientCreatedAt = b.clientCreatedAt;
  }

  const captureContext = validateCaptureContext(b.captureContext);

  const result: CreateMemoryRequest = {
    sourceType: sourceType as MemorySourceType,
    sourceChannel: sourceChannel as MemorySourceChannel,
    idempotencyKey,
  };
  if (memoryId) result.memoryId = memoryId;
  if (hasUrl) result.sourceUrl = sourceUrl;
  if (hasText) result.rawText = rawText;
  if (hasAsset) result.assetPath = assetPath;
  if (mimeType) result.mimeType = mimeType;
  if (originalFilename) result.originalFilename = originalFilename;
  if (clientCreatedAt) result.clientCreatedAt = clientCreatedAt;
  if (captureContext) result.captureContext = captureContext;

  return result;
}
