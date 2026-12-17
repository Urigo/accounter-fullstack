import { describe, expect, it } from 'vitest';
import type { EodhdListing } from '../../../app-providers/eodhd-client.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  chooseEodListing,
  eodPriceCurrency,
  eodPriceUnit,
  heldPeriods,
  mergeRanges,
  planEodRequests,
  closesStartLate,
  fetchedRangesToRecord,
  subtractRanges,
} from '../security-eod-prices.helper.js';

const BUY = 'קניה';
const SELL = 'מכירה';
const DIVIDEND = 'דבידנד תשלום';

describe('heldPeriods', () => {
  it('runs an open position to the end date', () => {
    expect(
      heldPeriods(
        [
          { trade_date: '2026-01-05', trade_type: BUY, nv: '10' },
          { trade_date: '2026-02-01', trade_type: DIVIDEND, nv: '0' },
        ],
        '2026-06-30',
      ),
    ).toEqual([{ from: '2026-01-05', to: '2026-06-30' }]);
  });

  it('closes a period on the day the units return to zero, and opens a new one on a later buy', () => {
    expect(
      heldPeriods(
        [
          { trade_date: '2026-01-05', trade_type: BUY, nv: '10' },
          { trade_date: '2026-02-10', trade_type: SELL, nv: '4' },
          { trade_date: '2026-03-01', trade_type: SELL, nv: '6' },
          { trade_date: '2026-05-01', trade_type: BUY, nv: '1' },
          { trade_date: '2026-05-20', trade_type: SELL, nv: '1' },
        ],
        '2026-12-31',
      ),
    ).toEqual([
      { from: '2026-01-05', to: '2026-03-01' },
      { from: '2026-05-01', to: '2026-05-20' },
    ]);
  });

  it('treats a fractional residue as sold out, and a sell never seen bought as held', () => {
    expect(
      heldPeriods(
        [
          { trade_date: '2026-01-05', trade_type: BUY, nv: '0.1' },
          { trade_date: '2026-01-05', trade_type: BUY, nv: '0.2' },
          { trade_date: '2026-01-07', trade_type: SELL, nv: '0.3' },
        ],
        '2026-12-31',
      ),
    ).toEqual([{ from: '2026-01-05', to: '2026-01-07' }]);
    expect(
      heldPeriods([{ trade_date: '2026-03-01', trade_type: SELL, nv: '5' }], '2026-04-01'),
    ).toEqual([{ from: '2026-03-01', to: '2026-04-01' }]);
  });

  it('ignores executions after the end date and trade types it does not know', () => {
    expect(
      heldPeriods(
        [
          { trade_date: '2026-01-05', trade_type: 'סוג לא מוכר', nv: '10' },
          { trade_date: '2026-07-01', trade_type: BUY, nv: '10' },
        ],
        '2026-06-30',
      ),
    ).toEqual([]);
  });
});

describe('fetchedRangesToRecord', () => {
  const today = '2026-12-14';
  const got = (first: string, last: string) =>
    ({ first, last }) as { first: TimelessDateString; last: TimelessDateString };

  it('records an old range that returned closes as final', () => {
    expect(
      fetchedRangesToRecord(
        { from: '2026-01-01', to: '2026-06-30' },
        got('2026-01-02', '2026-06-29'),
        today,
      ),
    ).toEqual([{ from: '2026-01-01', to: '2026-06-30', retryAfterHours: null }]);
  });

  it('asks an old range with no closes again in a month, not never', () => {
    expect(fetchedRangesToRecord({ from: '2026-01-01', to: '2026-06-30' }, null, today)).toEqual([
      { from: '2026-01-01', to: '2026-06-30', retryAfterHours: 30 * 24 },
    ]);
  });

  it('records a recent range as final up to the last close, and the days after it for later', () => {
    expect(
      fetchedRangesToRecord(
        { from: '2026-12-01', to: '2026-12-13' },
        got('2026-12-01', '2026-12-11'),
        today,
      ),
    ).toEqual([
      { from: '2026-12-01', to: '2026-12-11', retryAfterHours: null },
      { from: '2026-12-12', to: '2026-12-13', retryAfterHours: 12 },
    ]);
    expect(
      fetchedRangesToRecord(
        { from: '2026-12-01', to: '2026-12-11' },
        got('2026-12-01', '2026-12-11'),
        today,
      ),
    ).toEqual([{ from: '2026-12-01', to: '2026-12-11', retryAfterHours: null }]);
  });

  it('records a recent range with no close for a retry in hours, so it is not asked on every request', () => {
    expect(fetchedRangesToRecord({ from: '2026-12-12', to: '2026-12-13' }, null, today)).toEqual([
      { from: '2026-12-12', to: '2026-12-13', retryAfterHours: 12 },
    ]);
  });

  it('asks again later for the days before closes that start late, such as a plan with one year of history', () => {
    const requested = { from: '2023-02-22', to: '2026-12-13' } as const;
    const received = got('2025-12-15', '2026-12-11');
    expect(closesStartLate(requested, received)).toBe(true);
    expect(fetchedRangesToRecord(requested, received, today)).toEqual([
      { from: '2023-02-22', to: '2025-12-14', retryAfterHours: 30 * 24 },
      { from: '2025-12-15', to: '2026-12-11', retryAfterHours: null },
      { from: '2026-12-12', to: '2026-12-13', retryAfterHours: 12 },
    ]);
  });

  it('takes a first close a few days in as the full history: holidays, weekly fund prices', () => {
    const requested = { from: '2025-12-22', to: '2026-03-31' } as const;
    const received = got('2025-12-29', '2026-03-31');
    expect(closesStartLate(requested, received)).toBe(false);
    expect(fetchedRangesToRecord(requested, received, today)).toEqual([
      { from: '2025-12-22', to: '2026-03-31', retryAfterHours: null },
    ]);
  });
});

const listing = (overrides: Partial<EodhdListing>): EodhdListing => ({
  symbol: `${overrides.code ?? 'X'}.${overrides.exchange ?? 'US'}`,
  code: 'X',
  exchange: 'US',
  name: null,
  type: 'ETF',
  currency: 'USD',
  isin: null,
  isPrimary: false,
  ...overrides,
});

describe('chooseEodListing', () => {
  const spxs = [
    listing({ code: 'SPXP', exchange: 'LSE', currency: 'GBX', isin: 'IE00B3YCGJ38' }),
    listing({ code: 'SPXS', exchange: 'LSE', currency: 'USD', isin: 'IE00B3YCGJ38' }),
    listing({ code: 'P500', exchange: 'XETRA', currency: 'EUR', isin: 'IE00B3YCGJ38' }),
  ];

  it('picks the listing in the currency held, on the exchange the bank symbol names', () => {
    expect(
      chooseEodListing(spxs, { isin: 'IE00B3YCGJ38', currency: 'USD', bankSymbol: 'SPXS LN' })
        ?.symbol,
    ).toBe('SPXS.LSE');
    expect(
      chooseEodListing(spxs, { isin: 'IE00B3YCGJ38', currency: 'EUR', bankSymbol: null })?.symbol,
    ).toBe('P500.XETRA');
  });

  it('prefers the home market over regional copies', () => {
    expect(
      chooseEodListing(
        [
          listing({ code: 'AMZ', exchange: 'F', currency: 'EUR', isin: 'US0231351067' }),
          listing({ code: 'AMZN', exchange: 'US', currency: 'USD', isin: 'US0231351067' }),
        ],
        { isin: 'US0231351067', currency: 'USD', bankSymbol: 'AMZN' },
      )?.symbol,
    ).toBe('AMZN.US');
  });

  it('takes a pence listing for a pound holding when there is nothing else', () => {
    expect(
      chooseEodListing(
        [listing({ code: 'GB00B2PLJG05', exchange: 'EUFUND', currency: 'GBX', isin: 'GB00B2PLJG05' })],
        { isin: 'GB00B2PLJG05', currency: 'GBP', bankSymbol: 'ARTEIP GBP' },
      )?.symbol,
    ).toBe('GB00B2PLJG05.EUFUND');
  });

  it('returns null without listings', () => {
    expect(chooseEodListing([], { isin: 'X', currency: 'USD', bankSymbol: null })).toBeNull();
  });
});

describe('eodPriceUnit', () => {
  it('reads minor units as their main currency', () => {
    expect(eodPriceUnit('GBX')).toEqual({ currency: 'GBP', divider: 100 });
    expect(eodPriceUnit('GBp')).toEqual({ currency: 'GBP', divider: 100 });
    expect(eodPriceUnit('ILA')).toEqual({ currency: 'ILS', divider: 100 });
    expect(eodPriceUnit('usd')).toEqual({ currency: 'USD', divider: 1 });
    expect(eodPriceUnit(null)).toEqual({ currency: null, divider: 1 });
  });

  it('knows only the currencies the app knows', () => {
    expect(eodPriceCurrency('GBX')).toBe('GBP');
    expect(eodPriceCurrency('USD')).toBe('USD');
    expect(eodPriceCurrency('XYZ')).toBeNull();
  });
});
