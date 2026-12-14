import { describe, expect, it } from 'vitest';
import type { EodhdListing } from '../../../app-providers/eodhd-client.js';
import {
  chooseEodListing,
  eodPriceCurrency,
  eodPriceUnit,
  heldPeriods,
  mergeRanges,
  planEodRequests,
  settledFetchedRange,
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

describe('ranges', () => {
  it('merges overlapping, adjacent and near ranges', () => {
    expect(
      mergeRanges([
        { from: '2026-03-01', to: '2026-03-10' },
        { from: '2026-01-01', to: '2026-01-31' },
        { from: '2026-02-01', to: '2026-02-05' },
      ]),
    ).toEqual([
      { from: '2026-01-01', to: '2026-02-05' },
      { from: '2026-03-01', to: '2026-03-10' },
    ]);
    expect(
      mergeRanges(
        [
          { from: '2026-01-01', to: '2026-01-31' },
          { from: '2026-03-01', to: '2026-03-10' },
        ],
        30,
      ),
    ).toEqual([{ from: '2026-01-01', to: '2026-03-10' }]);
  });

  it('subtracts covered ranges', () => {
    expect(
      subtractRanges(
        [{ from: '2026-01-01', to: '2026-12-31' }],
        [
          { from: '2025-12-01', to: '2026-01-31' },
          { from: '2026-06-01', to: '2026-06-30' },
          { from: '2026-12-31', to: '2027-01-05' },
        ],
      ),
    ).toEqual([
      { from: '2026-02-01', to: '2026-05-31' },
      { from: '2026-07-01', to: '2026-12-30' },
    ]);
    expect(
      subtractRanges([{ from: '2026-01-01', to: '2026-01-31' }], [{ from: '2025-01-01', to: '2027-01-01' }]),
    ).toEqual([]);
  });

  it('plans the held days with a lookback, capped at the last day, less what was fetched', () => {
    expect(
      planEodRequests(
        [
          { from: '2025-12-31', to: '2026-01-15' },
          { from: '2026-06-01', to: '2026-12-31' },
        ],
        [{ from: '2025-12-24', to: '2026-01-10' }],
        '2026-12-13',
      ),
    ).toEqual([
      { from: '2026-01-11', to: '2026-01-15' },
      { from: '2026-05-25', to: '2026-12-13' },
    ]);
  });

  it('records an old range whole, and a recent one only up to its last close', () => {
    const today = '2026-12-14';
    expect(
      settledFetchedRange({ from: '2026-01-01', to: '2026-06-30' }, '2026-06-29', today),
    ).toEqual({ from: '2026-01-01', to: '2026-06-30' });
    expect(
      settledFetchedRange({ from: '2026-12-01', to: '2026-12-13' }, '2026-12-11', today),
    ).toEqual({ from: '2026-12-01', to: '2026-12-11' });
    expect(settledFetchedRange({ from: '2026-12-10', to: '2026-12-13' }, null, today)).toBeNull();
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
