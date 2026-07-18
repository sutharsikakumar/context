import { describe, expect, it } from 'vitest';

import {
  buildOptimisticSavedItem,
  hashContent,
} from '../../src/services/saved-items/optimistic.ts';
import type { SharedItemInput } from '../../src/types/saved-item.ts';

const input: SharedItemInput = {
  sourceType: 'url',
  originalUrl: 'https://www.instagram.com/reel/abc/',
  sharedText: 'that ramen place',
  sourceApp: 'Instagram',
};

describe('buildOptimisticSavedItem', () => {
  it('produces a renderable saved item immediately (no annotation needed)', () => {
    const item = buildOptimisticSavedItem(input, 'id-1', 'user-1', '2026-07-18T12:00:00Z');
    expect(item.id).toBe('id-1');
    expect(item.userId).toBe('user-1');
    expect(item.originalUrl).toBe('https://www.instagram.com/reel/abc/');
    expect(item.originalSharedText).toBe('that ramen place');
    expect(item.savedAt).toBe('2026-07-18T12:00:00Z');
  });

  it('never carries a processing status field', () => {
    const item = buildOptimisticSavedItem(input, 'id-1', 'user-1');
    const keys = Object.keys(item);
    for (const banned of ['status', 'queued', 'processing', 'ready', 'state']) {
      expect(keys).not.toContain(banned);
    }
  });

  it('preserves the original content verbatim (immutability at the boundary)', () => {
    const text = 'line one\nline two\n\nline four';
    const item = buildOptimisticSavedItem(
      { sourceType: 'text', sharedText: text },
      'id-2',
      'user-1',
    );
    expect(item.originalSharedText).toBe(text);
  });
});

describe('hashContent', () => {
  it('is stable for identical input and differs for different input', () => {
    expect(hashContent('abc')).toBe(hashContent('abc'));
    expect(hashContent('abc')).not.toBe(hashContent('abd'));
    expect(hashContent('abc').startsWith('djb2:')).toBe(true);
  });
});
