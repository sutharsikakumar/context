/**
 * Pure request validation for the search-memories Edge Function.
 *
 * No Deno-only APIs — importable by both the Deno runtime (index.ts) and vitest
 * (tests/search/**). Never trusts a body-supplied user id; the caller derives
 * the user from the verified access token before this runs.
 */

import {
  CONTENT_TYPES,
  MEMORY_SOURCE_TYPES,
  type ContentType,
  type MemorySourceType,
} from '../_shared/contracts/index.ts';

/** Upper bound on the accepted result limit (brief §10: default 20, max 50). */
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
export const MIN_LIMIT = 1;
/** Guard against pathologically long queries reaching the embedding provider. */
export const MAX_QUERY_LENGTH = 1000;

export interface NormalizedSearchFilters {
  contentTypes: ContentType[] | null;
  sourceTypes: MemorySourceType[] | null;
  createdAfter: string | null;
  createdBefore: string | null;
  latitude: number | null;
  longitude: number | null;
  radiusKm: number | null;
}

export interface NormalizedSearchRequest {
  query: string;
  limit: number;
  filters: NormalizedSearchFilters;
}

export interface ValidationError {
  code: 'INVALID_REQUEST';
  message: string;
  details?: Record<string, unknown>;
}

export type ValidationResult =
  | { ok: true; value: NormalizedSearchRequest }
  | { ok: false; error: ValidationError };

function fail(message: string, details?: Record<string, unknown>): ValidationResult {
  return { ok: false, error: { code: 'INVALID_REQUEST', message, details } };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Validates an ISO-8601 timestamp string; returns the trimmed value or null. */
function parseIsoTimestamp(value: unknown, field: string): { ok: true; value: string | null } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, message: `${field} must be an ISO-8601 string` };
  const trimmed = value.trim();
  if (trimmed === '') return { ok: true, value: null };
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return { ok: false, message: `${field} is not a valid ISO-8601 timestamp` };
  return { ok: true, value: trimmed };
}

function validateStringEnumArray<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): { ok: true; value: T[] | null } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (!Array.isArray(value)) return { ok: false, message: `${field} must be an array` };
  if (value.length === 0) return { ok: true, value: null };
  const out: T[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !(allowed as readonly string[]).includes(item)) {
      return { ok: false, message: `${field} contains an unsupported value: ${String(item)}` };
    }
    if (!out.includes(item as T)) out.push(item as T);
  }
  return { ok: true, value: out };
}

function validateFiniteNumber(value: unknown, field: string): { ok: true; value: number } | { ok: false; message: string } {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, message: `${field} must be a finite number` };
  }
  return { ok: true, value };
}

function validateFilters(raw: unknown): { ok: true; value: NormalizedSearchFilters } | { ok: false; error: ValidationError } {
  const empty: NormalizedSearchFilters = {
    contentTypes: null,
    sourceTypes: null,
    createdAfter: null,
    createdBefore: null,
    latitude: null,
    longitude: null,
    radiusKm: null,
  };
  if (raw === undefined || raw === null) return { ok: true, value: empty };
  if (!isPlainObject(raw)) return { ok: false, error: { code: 'INVALID_REQUEST', message: 'filters must be an object' } };

  const contentTypes = validateStringEnumArray(raw.contentTypes, CONTENT_TYPES, 'filters.contentTypes');
  if (!contentTypes.ok) return { ok: false, error: { code: 'INVALID_REQUEST', message: contentTypes.message } };

  const sourceTypes = validateStringEnumArray(raw.sourceTypes, MEMORY_SOURCE_TYPES, 'filters.sourceTypes');
  if (!sourceTypes.ok) return { ok: false, error: { code: 'INVALID_REQUEST', message: sourceTypes.message } };

  const createdAfter = parseIsoTimestamp(raw.createdAfter, 'filters.createdAfter');
  if (!createdAfter.ok) return { ok: false, error: { code: 'INVALID_REQUEST', message: createdAfter.message } };

  const createdBefore = parseIsoTimestamp(raw.createdBefore, 'filters.createdBefore');
  if (!createdBefore.ok) return { ok: false, error: { code: 'INVALID_REQUEST', message: createdBefore.message } };

  if (createdAfter.value && createdBefore.value && Date.parse(createdAfter.value) > Date.parse(createdBefore.value)) {
    return { ok: false, error: { code: 'INVALID_REQUEST', message: 'filters.createdAfter must be before filters.createdBefore' } };
  }

  // Geo filter: latitude, longitude and radiusKm must be supplied together.
  const geoProvided = ['latitude', 'longitude', 'radiusKm'].filter((k) => raw[k] !== undefined && raw[k] !== null);
  let latitude: number | null = null;
  let longitude: number | null = null;
  let radiusKm: number | null = null;
  if (geoProvided.length > 0) {
    if (geoProvided.length !== 3) {
      return {
        ok: false,
        error: {
          code: 'INVALID_REQUEST',
          message: 'latitude, longitude and radiusKm must all be provided together',
        },
      };
    }
    const lat = validateFiniteNumber(raw.latitude, 'filters.latitude');
    if (!lat.ok) return { ok: false, error: { code: 'INVALID_REQUEST', message: lat.message } };
    if (lat.value < -90 || lat.value > 90) return { ok: false, error: { code: 'INVALID_REQUEST', message: 'filters.latitude must be between -90 and 90' } };

    const lng = validateFiniteNumber(raw.longitude, 'filters.longitude');
    if (!lng.ok) return { ok: false, error: { code: 'INVALID_REQUEST', message: lng.message } };
    if (lng.value < -180 || lng.value > 180) return { ok: false, error: { code: 'INVALID_REQUEST', message: 'filters.longitude must be between -180 and 180' } };

    const radius = validateFiniteNumber(raw.radiusKm, 'filters.radiusKm');
    if (!radius.ok) return { ok: false, error: { code: 'INVALID_REQUEST', message: radius.message } };
    if (radius.value <= 0 || radius.value > 20000) return { ok: false, error: { code: 'INVALID_REQUEST', message: 'filters.radiusKm must be between 0 and 20000' } };

    latitude = lat.value;
    longitude = lng.value;
    radiusKm = radius.value;
  }

  return {
    ok: true,
    value: {
      contentTypes: contentTypes.value,
      sourceTypes: sourceTypes.value,
      createdAfter: createdAfter.value,
      createdBefore: createdBefore.value,
      latitude,
      longitude,
      radiusKm,
    },
  };
}

/** Clamp a caller-supplied limit into [MIN_LIMIT, MAX_LIMIT]; default when absent. */
export function normalizeLimit(value: unknown): { ok: true; value: number } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, value: DEFAULT_LIMIT };
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, message: 'limit must be a number' };
  }
  const int = Math.floor(value);
  if (int < 1) return { ok: false, message: 'limit must be a positive integer' };
  return { ok: true, value: Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, int)) };
}

/**
 * Validate and normalize a raw request body into a `NormalizedSearchRequest`.
 * The shape mirrors `SearchMemoriesRequest` from the locked contracts.
 */
export function validateSearchRequest(body: unknown): ValidationResult {
  if (!isPlainObject(body)) return fail('Request body must be a JSON object');

  if (typeof body.query !== 'string') return fail('query is required and must be a string');
  const query = body.query.trim();
  if (query === '') return fail('query must not be empty');
  if (query.length > MAX_QUERY_LENGTH) {
    return fail(`query must be at most ${MAX_QUERY_LENGTH} characters`, { length: query.length });
  }

  const limit = normalizeLimit(body.limit);
  if (!limit.ok) return fail(limit.message);

  const filters = validateFilters(body.filters);
  if (!filters.ok) return { ok: false, error: filters.error };

  return { ok: true, value: { query, limit: limit.value, filters: filters.value } };
}
