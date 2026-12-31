import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DBProvider } from '../../../app-providers/db.provider.js';
import { VatProvider } from '../../../vat/providers/vat.provider.js';
import { CountriesProvider } from '../countries.provider.js';

/**
 * The countries and VAT providers are process-wide singletons that keep their table in a cache with
 * an expiry, and hand that cache to DataLoader as its `cacheMap`, so loads are shared by every
 * request until the entry expires.
 */
function fakeDb(rows: Array<Record<string, unknown>>) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  return { db: { query } as unknown as DBProvider, query };
}

const HOUR = 60 * 60 * 1000;

describe('reference data caches', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('CountriesProvider', () => {
    const rows = [
      { code: 'ISR', name: 'Israel' },
      { code: 'USA', name: 'United States' },
    ];

    it('reads the table once and serves every later load from the cache', async () => {
      const { db, query } = fakeDb(rows);
      const provider = new CountriesProvider(db);

      const first = await provider.getCountryByCodeLoader.load('ISR');
      const [again, other, missing] = await Promise.all([
        provider.getCountryByCodeLoader.load('ISR'),
        provider.getCountryByCodeLoader.load('USA'),
        provider.getCountryByCodeLoader.load('XXX'),
      ]);
      const all = await provider.getAllCountries();

      expect(first).toEqual({ code: 'ISR', name: 'Israel' });
      // the same object every time: nothing copies cached values
      expect(again).toBe(first);
      expect(other).toEqual({ code: 'USA', name: 'United States' });
      expect(missing).toBeUndefined();
      expect(all.map(country => country.code)).toEqual(['ISR', 'USA']);
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('reads the table again after an hour, and after clearCache', async () => {
      const { db, query } = fakeDb(rows);
      const provider = new CountriesProvider(db);

      await provider.getAllCountries();
      vi.advanceTimersByTime(HOUR);
      await provider.getAllCountries();
      expect(query).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1);
      await provider.getAllCountries();
      expect(query).toHaveBeenCalledTimes(2);

      provider.clearCache();
      await provider.getCountryByCodeLoader.load('ISR');
      expect(query).toHaveBeenCalledTimes(3);
    });
  });

  describe('VatProvider', () => {
    // ordered newest first, as the query returns them
    const rows = [
      { date: '2025-01-01', percentage: '18' },
      { date: '2015-10-01', percentage: '17' },
    ];

    it('gives the rate in force on each date and reads the table once a day', async () => {
      const { db, query } = fakeDb(rows);
      const provider = new VatProvider(db);

      const rates = await Promise.all(
        ['2026-12-16', '2025-01-01', '2024-12-31', '2010-01-01'].map(date =>
          provider.getVatValueByDateLoader.load(date as never),
        ),
      );
      expect(rates).toEqual([18, 18, 17, null]);

      vi.advanceTimersByTime(24 * HOUR);
      expect(await provider.getVatValueByDateLoader.load('2026-12-16' as never)).toBe(18);
      expect(query).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1);
      await provider.getVatValueByDateLoader.load('2026-12-16' as never);
      expect(query).toHaveBeenCalledTimes(2);
    });
  });
});
