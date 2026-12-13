import { describe, expect, it } from 'vitest';
import { toPayoneerInstant } from '../payoneer-scraper-ingestion.provider.js';

describe('toPayoneerInstant', () => {
  it('pins an offset-less Payoneer time to UTC', () => {
    expect(toPayoneerInstant('2026-01-15T06:04:27.577')).toBe('2026-01-15T06:04:27.577Z');
  });

  it('keeps an explicit offset', () => {
    expect(toPayoneerInstant('2026-01-15T06:04:27Z')).toBe('2026-01-15T06:04:27Z');
    expect(toPayoneerInstant('2026-01-15T08:04:27+02:00')).toBe('2026-01-15T08:04:27+02:00');
  });
});
