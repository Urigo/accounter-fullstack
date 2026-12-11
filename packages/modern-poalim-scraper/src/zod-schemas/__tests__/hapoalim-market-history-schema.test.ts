import { describe, expect, it } from 'vitest';
import { HapoalimMarketHistoryCoreSchema, HapoalimMarketHistoryStrictSchema } from '../hapoalim-market-history-schema.js';
import { issueLines, summariseLines } from '../two-tier.js';

/** The readable lines of a strict failure; [] when it passes. */
const strictLines = (raw: unknown) => {
  const result = HapoalimMarketHistoryStrictSchema.safeParse(raw);
  return result.success ? [] : summariseLines(issueLines(result.error.issues));
};

// Synthetic fixtures only — never lifted from a real bank capture.
const entry = (date: string, close: number) => ({
  Date: date,
  BaseRate: close - 1,
  LockRate: close,
  PercentChange: 1,
  OpeningRate: close - 1,
  DailyHigh: close + 1,
  DailyLow: close - 2,
  TradingValue: 1000,
  DailyNIS: 1000,
  Turnover: 10,
  ExMultiplier: 1,
  OrgLockRate: close,
  RedemptionRate: 0,
  ExDelta: 0,
  CloseVolume: 0,
  CloseRate: 0,
  RedemptionPercentChange: 0,
  CreationRate: 0,
  CreationPercentChange: 0,
  DailyVolatility: 0,
  PeriodPrecentageChange: 0,
  AvgRate: 50,
  Change: 1,
});

const header = {
  '-AsOfDate': '2026-01-08T18:00:00+02:00',
  '-Key': '99000001',
  '-LastDayBaseRate': 0,
  '-LastDayLockRate': 0,
  '-FirstDayBaseRate': 0,
  '-FirstDayLockRate': 0,
  '-AverageNIS': 0,
  '-AverageTurnover': 0,
  '-Yield': 0,
  '-StandardDeviation': 0,
};

const response = (history: Record<string, unknown>) => ({ History: { ...header, ...history } });

describe('HapoalimMarketHistoryStrictSchema', () => {
  it('accepts a range of trading days, with either offset the bank uses', () => {
    const result = HapoalimMarketHistoryStrictSchema.safeParse(
      response({
        Entry: [
          entry('2026-01-05T00:00:00.0000000-05:00', 100),
          entry('2026-01-06T00:00:00.0000000+02:00', 101),
        ],
      }),
    );
    expect(result.success).toBe(true);
    expect(result.data?.History.Entry.map(row => row.OrgLockRate)).toEqual([100, 101]);
  });

  it('normalises a range with no trading days (no Entry key, zeros in the header) to []', () => {
    const result = HapoalimMarketHistoryStrictSchema.safeParse(response({}));
    expect(result.success).toBe(true);
    expect(result.data?.History.Entry).toEqual([]);
  });

  it("normalises Entry: '' (an empty element) to []", () => {
    const result = HapoalimMarketHistoryStrictSchema.safeParse(response({ Entry: '' }));
    expect(result.success).toBe(true);
    expect(result.data?.History.Entry).toEqual([]);
  });

  it('wraps a lone Entry object into an array', () => {
    const result = HapoalimMarketHistoryStrictSchema.safeParse(
      response({ Entry: entry('2026-01-05T00:00:00.0000000+02:00', 100) }),
    );
    expect(result.success).toBe(true);
    expect(result.data?.History.Entry).toHaveLength(1);
  });

  it('rejects an unknown key on an entry, so bank-side additions surface', () => {
    expect(
      strictLines(
        response({ Entry: [{ ...entry('2026-01-05T00:00:00+02:00', 100), NewField: 1 }] }),
      ),
    ).toEqual(['History.Entry[0].NewField: unrecognized key']);
  });

  it('accepts an entry without an average price, which the bank leaves out of some entries', () => {
    const { AvgRate: _dropped, ...withoutAverage } = entry('2026-01-05T00:00:00+02:00', 100);
    expect(strictLines(response({ Entry: [withoutAverage] }))).toEqual([]);
  });

  it('rejects an entry missing a price', () => {
    const { OrgLockRate: _dropped, ...withoutClose } = entry('2026-01-05T00:00:00+02:00', 100);
    expect(strictLines(response({ Entry: [withoutClose] }))).toEqual([
      'History.Entry[0].OrgLockRate: Invalid input: expected number, received undefined',
    ]);
  });

  it('rejects an entry whose date is not a timestamp with an offset', () => {
    const result = HapoalimMarketHistoryStrictSchema.safeParse(
      response({ Entry: [entry('05/01/2026', 100)] }),
    );
    expect(result.success).toBe(false);
  });

  it('rejects an unknown key on the header', () => {
    expect(strictLines(response({ '-NewHeader': 1 }))).toEqual([
      'History.-NewHeader: unrecognized key',
    ]);
  });

  it('rejects a header missing its key', () => {
    const { '-Key': _dropped, ...withoutKey } = header;
    const result = HapoalimMarketHistoryStrictSchema.safeParse({ History: withoutKey });
    expect(result.success).toBe(false);
  });

  it('rejects an error payload', () => {
    const result = HapoalimMarketHistoryStrictSchema.safeParse({
      Exception: { '-ExceptionType': 'SomeException', Message: 'demo' },
    });
    expect(result.success).toBe(false);
  });
});

describe('HapoalimMarketHistoryCoreSchema', () => {
  it('passes a response with an unknown field through, keeping that field', () => {
    const raw = response({ Entry: [{ ...entry('2026-01-05T00:00:00+02:00', 100), NewField: 1 }] });
    const result = HapoalimMarketHistoryCoreSchema.safeParse(raw);
    expect(result.success).toBe(true);
    expect(result.data?.History.Entry[0]).toMatchObject({ OrgLockRate: 100, NewField: 1 });
  });

  it('ignores the type of a field it does not use', () => {
    const raw = response({ Entry: [{ ...entry('2026-01-05T00:00:00+02:00', 100), AvgRate: 'n/a' }] });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(true);
  });

  it('normalises a missing Entry to [] like the strict schema', () => {
    const result = HapoalimMarketHistoryCoreSchema.safeParse(response({}));
    expect(result.data?.History.Entry).toEqual([]);
  });

  it('rejects a close of the wrong type', () => {
    const raw = response({
      Entry: [{ ...entry('2026-01-05T00:00:00+02:00', 100), OrgLockRate: '100' }],
    });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(false);
  });

  it('lets a null close through, which the strict schema reports', () => {
    const raw = response({
      Entry: [{ ...entry('2026-01-05T00:00:00+02:00', 100), OrgLockRate: null }],
    });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(true);
    expect(HapoalimMarketHistoryStrictSchema.safeParse(raw).success).toBe(false);
  });

  it('checks only the date part of an entry date', () => {
    const raw = response({ Entry: [entry('2026-01-05', 100)] });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(true);
    expect(HapoalimMarketHistoryStrictSchema.safeParse(raw).success).toBe(false);
  });

  it("rejects a time other than the exchange's midnight", () => {
    const raw = response({ Entry: [entry('2026-01-04T22:00:00Z', 100)] });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(false);
  });

  it.each([['2024-13-01'], ['2024-02-30']])('rejects the impossible date %s in both tiers', date => {
    const raw = response({ Entry: [entry(`${date}T00:00:00+02:00`, 100)] });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(false);
    expect(strictLines(raw)).toEqual([`History.Entry[0].Date: ${date} is not a calendar date`]);
  });

  it.each([
    ['0001-01-01T00:00:00+02:00', '0001-01-01T00:00:00+02:00'],
    ['0001-01-01', '0001-01-01T00:00:00+02:00'],
  ])('rejects the bank\'s "no date" %s as an entry date, in both tiers', (coreDate, strictDate) => {
    expect(
      HapoalimMarketHistoryCoreSchema.safeParse(response({ Entry: [entry(coreDate, 100)] })).success,
    ).toBe(false);
    expect(strictLines(response({ Entry: [entry(strictDate, 100)] }))).toEqual([
      `History.Entry[0].Date: ${strictDate} is the bank's "no date", where a date is required`,
    ]);
  });

  it.each([['1899-12-31'], ['3000-01-01']])(
    'rejects the entry date %s, outside the years 1900-2999, in both tiers',
    date => {
      const raw = response({ Entry: [entry(`${date}T00:00:00+02:00`, 100)] });
      expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(false);
      expect(strictLines(raw)).toEqual([
        `History.Entry[0].Date: ${date} is outside the years 1900-2999`,
      ]);
    },
  );

  it('accepts 29 February in a leap year', () => {
    const raw = response({ Entry: [entry('2024-02-29T00:00:00+02:00', 100)] });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(true);
    expect(HapoalimMarketHistoryStrictSchema.safeParse(raw).success).toBe(true);
  });

  it('rejects an entry whose date does not start with a date', () => {
    const raw = response({ Entry: [entry('05/01/2026', 100)] });
    expect(HapoalimMarketHistoryCoreSchema.safeParse(raw).success).toBe(false);
  });

  it('rejects a history without its key', () => {
    const { '-Key': _dropped, ...withoutKey } = header;
    expect(HapoalimMarketHistoryCoreSchema.safeParse({ History: withoutKey }).success).toBe(false);
  });
});
