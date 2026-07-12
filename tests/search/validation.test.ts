import { describe, it, expect } from 'vitest';
import {
  validateSearchRequest,
  normalizeLimit,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  MAX_QUERY_LENGTH,
} from '../../supabase/functions/search-memories/validation.ts';

describe('validateSearchRequest', () => {
  it('accepts a minimal valid request and applies the default limit', () => {
    const r = validateSearchRequest({ query: 'blue dress' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.query).toBe('blue dress');
      expect(r.value.limit).toBe(DEFAULT_LIMIT);
      expect(r.value.filters.contentTypes).toBeNull();
    }
  });

  it('trims the query and rejects empty/whitespace queries', () => {
    const trimmed = validateSearchRequest({ query: '  cafe  ' });
    expect(trimmed.ok).toBe(true);
    if (trimmed.ok) expect(trimmed.value.query).toBe('cafe');

    for (const bad of ['', '   ', 123, null, undefined]) {
      const r = validateSearchRequest({ query: bad });
      expect(r.ok).toBe(false);
    }
  });

  it('rejects a non-object body', () => {
    expect(validateSearchRequest(null).ok).toBe(false);
    expect(validateSearchRequest('hello').ok).toBe(false);
    expect(validateSearchRequest([]).ok).toBe(false);
  });

  it('rejects an over-long query', () => {
    const r = validateSearchRequest({ query: 'x'.repeat(MAX_QUERY_LENGTH + 1) });
    expect(r.ok).toBe(false);
  });

  it('clamps a limit above the maximum and rejects non-positive limits', () => {
    const clamped = validateSearchRequest({ query: 'q', limit: 999 });
    expect(clamped.ok).toBe(true);
    if (clamped.ok) expect(clamped.value.limit).toBe(MAX_LIMIT);

    expect(validateSearchRequest({ query: 'q', limit: 0 }).ok).toBe(false);
    expect(validateSearchRequest({ query: 'q', limit: -5 }).ok).toBe(false);
    expect(validateSearchRequest({ query: 'q', limit: 'ten' }).ok).toBe(false);
  });

  it('validates contentTypes and sourceTypes against the enums', () => {
    const good = validateSearchRequest({
      query: 'q',
      filters: { contentTypes: ['place', 'food'], sourceTypes: ['instagram'] },
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.value.filters.contentTypes).toEqual(['place', 'food']);
      expect(good.value.filters.sourceTypes).toEqual(['instagram']);
    }

    expect(validateSearchRequest({ query: 'q', filters: { contentTypes: ['nope'] } }).ok).toBe(false);
    expect(validateSearchRequest({ query: 'q', filters: { sourceTypes: ['nope'] } }).ok).toBe(false);
    expect(validateSearchRequest({ query: 'q', filters: { contentTypes: 'place' } }).ok).toBe(false);
  });

  it('treats empty filter arrays as no filter (null)', () => {
    const r = validateSearchRequest({ query: 'q', filters: { contentTypes: [] } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.filters.contentTypes).toBeNull();
  });

  it('validates ISO timestamps and their ordering', () => {
    const good = validateSearchRequest({
      query: 'q',
      filters: { createdAfter: '2026-07-01T00:00:00Z', createdBefore: '2026-07-11T00:00:00Z' },
    });
    expect(good.ok).toBe(true);

    expect(validateSearchRequest({ query: 'q', filters: { createdAfter: 'not-a-date' } }).ok).toBe(false);
    const inverted = validateSearchRequest({
      query: 'q',
      filters: { createdAfter: '2026-07-11T00:00:00Z', createdBefore: '2026-07-01T00:00:00Z' },
    });
    expect(inverted.ok).toBe(false);
  });

  it('requires latitude, longitude and radiusKm together and within range', () => {
    const good = validateSearchRequest({
      query: 'q',
      filters: { latitude: 37.76, longitude: -122.43, radiusKm: 2 },
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.value.filters.latitude).toBeCloseTo(37.76);
      expect(good.value.filters.radiusKm).toBe(2);
    }

    expect(validateSearchRequest({ query: 'q', filters: { latitude: 37.76 } }).ok).toBe(false);
    expect(validateSearchRequest({ query: 'q', filters: { latitude: 999, longitude: 0, radiusKm: 1 } }).ok).toBe(false);
    expect(validateSearchRequest({ query: 'q', filters: { latitude: 0, longitude: 0, radiusKm: -1 } }).ok).toBe(false);
  });

  it('never trusts a body-supplied userId (it is simply ignored)', () => {
    const r = validateSearchRequest({ query: 'q', userId: 'attacker', user_id: 'attacker' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.prototype.hasOwnProperty.call(r.value, 'userId')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(r.value, 'user_id')).toBe(false);
    }
  });
});

describe('normalizeLimit', () => {
  it('defaults, clamps and rejects', () => {
    expect(normalizeLimit(undefined)).toEqual({ ok: true, value: DEFAULT_LIMIT });
    expect(normalizeLimit(5)).toEqual({ ok: true, value: 5 });
    expect(normalizeLimit(1000)).toEqual({ ok: true, value: MAX_LIMIT });
    expect(normalizeLimit(3.9)).toEqual({ ok: true, value: 3 });
    expect(normalizeLimit(0).ok).toBe(false);
    expect(normalizeLimit(Number.NaN).ok).toBe(false);
  });
});
