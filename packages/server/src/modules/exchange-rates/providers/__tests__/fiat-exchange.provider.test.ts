import { describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { DBProvider } from '../../../app-providers/db.provider.js';
import type { IGetExchangeRatesByDatesResult } from '../../types.js';
import { FiatExchangeProvider } from '../fiat-exchange.provider.js';

function rateRow(exchangeDate: string, usd: string): IGetExchangeRatesByDatesResult {
  return {
    exchange_date: exchangeDate as TimelessDateString,
    usd,
    eur: null,
    gbp: null,
    cad: null,
    jpy: null,
    aud: null,
    sek: null,
  } as unknown as IGetExchangeRatesByDatesResult;
}

/** A provider whose rates query returns whatever `rows` holds at the time it runs. */
function providerWithRows(rows: IGetExchangeRatesByDatesResult[]) {
  const query = vi.fn(async () => ({ rows: [...rows], rowCount: rows.length }));
  const provider = new FiatExchangeProvider({ query } as unknown as DBProvider);
  return { provider, query };
}

describe('FiatExchangeProvider.getExchangeRatesByDatesLoader', () => {
  it('resolves to null, instead of failing, when no rates are stored that early', async () => {
    const { provider } = providerWithRows([]);

    await expect(
      provider.getExchangeRatesByDatesLoader.load('2026-01-15' as TimelessDateString),
    ).resolves.toBeNull();
  });

  it('gives each date the latest rates on or before it', async () => {
    const { provider } = providerWithRows([
      rateRow('2026-01-12', '3.7'),
      rateRow('2026-01-10', '3.6'),
    ]);

    const [early, between, late] = await provider.getExchangeRatesByDatesLoader.loadMany([
      '2026-01-05' as TimelessDateString,
      '2026-01-11' as TimelessDateString,
      '2026-01-15' as TimelessDateString,
    ]);

    expect(early).toBeNull();
    expect(between).toMatchObject({ exchange_date: '2026-01-10' });
    expect(late).toMatchObject({ exchange_date: '2026-01-12' });
  });

  it('does not keep a date with no rates in the cache, so rates loaded later are found', async () => {
    const rows: IGetExchangeRatesByDatesResult[] = [];
    const { provider, query } = providerWithRows(rows);
    const date = '2026-01-15' as TimelessDateString;

    await expect(provider.getExchangeRatesByDatesLoader.load(date)).resolves.toBeNull();

    rows.push(rateRow('2026-01-15', '3.7'));
    await expect(provider.getExchangeRatesByDatesLoader.load(date)).resolves.toMatchObject({
      exchange_date: '2026-01-15',
    });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('keeps found rates in the cache', async () => {
    const { provider, query } = providerWithRows([rateRow('2026-01-10', '3.6')]);
    const date = '2026-01-15' as TimelessDateString;

    await provider.getExchangeRatesByDatesLoader.load(date);
    await provider.getExchangeRatesByDatesLoader.load(date);

    expect(query).toHaveBeenCalledTimes(1);
  });
});
