import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCacheInstance } from '../cache.js';

describe('getCacheInstance', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns what was stored, the same object and not a copy', () => {
    const cache = getCacheInstance({ stdTTL: 60 });
    const value = { code: 'IL', name: 'Israel' };
    cache.set('country-IL', value);

    expect(cache.get('country-IL')).toBe(value);
    expect(cache.get('country-US')).toBeUndefined();
  });

  it('keeps null as a value, so a cached miss is told apart from no entry', () => {
    const cache = getCacheInstance({ stdTTL: 60 });
    cache.set('516263498', null);

    expect(cache.get('516263498')).toBeNull();
  });

  it('expires an entry once its stdTTL has passed, as node-cache did', () => {
    const cache = getCacheInstance({ stdTTL: 60 });
    cache.set('key', 'value');

    vi.advanceTimersByTime(60_000);
    expect(cache.get('key')).toBe('value');
    vi.advanceTimersByTime(1);
    expect(cache.get('key')).toBeUndefined();
  });

  it('lets a write set its own ttl, in seconds', () => {
    const cache = getCacheInstance({ stdTTL: 60 });
    cache.set('long', 'value', 600);

    vi.advanceTimersByTime(120_000);
    expect(cache.get('long')).toBe('value');
    vi.advanceTimersByTime(480_001);
    expect(cache.get('long')).toBeUndefined();
  });

  it('keeps entries until deleted when no ttl is given', () => {
    const cache = getCacheInstance();
    cache.set('key', 'value');

    vi.advanceTimersByTime(365 * 24 * 60 * 60 * 1000);
    expect(cache.get('key')).toBe('value');
  });

  it('deletes one entry, or all of them', () => {
    const cache = getCacheInstance({ stdTTL: 60 });
    cache.set('a', 1);
    cache.set('b', 2);

    expect(cache.delete('a')).toBe(true);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);

    cache.clear();
    expect(cache.get('b')).toBeUndefined();
  });

  it('drops expired entries that are never read again, on a later write', () => {
    const cache = getCacheInstance({ stdTTL: 30 });
    cache.set('a', 1);
    cache.set('b', 2);

    // expired, but the sweep runs at most once a minute
    vi.advanceTimersByTime(31_000);
    cache.set('c', 3);
    expect(cache.size).toBe(3);

    vi.advanceTimersByTime(30_001);
    cache.set('d', 4);
    expect(cache.size).toBe(1);
    expect(cache.get('d')).toBe(4);
  });
});
