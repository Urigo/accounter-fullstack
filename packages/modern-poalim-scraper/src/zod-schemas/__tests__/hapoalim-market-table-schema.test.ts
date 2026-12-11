import { describe, expect, it } from 'vitest';
import { HapoalimMarketTableCoreSchema, HapoalimMarketTableStrictSchema } from '../hapoalim-market-table-schema.js';
import { issueLines, summariseLines } from '../two-tier.js';

/** The readable lines of a strict failure; [] when it passes. */
const strictLines = (raw: unknown) => {
  const result = HapoalimMarketTableStrictSchema.safeParse(raw);
  return result.success ? [] : summariseLines(issueLines(result.error.issues));
};

// Synthetic fixtures only — never lifted from a real bank capture.
const foreign = {
  '-Key': '99000001',
  LastKnownRate: 100,
  LastKnownRateDate: '2026-01-08T10:30:00+02:00',
  CurrencyDivider: 1,
  CurrencyCode: 'USD',
  ItemType: 'Equity',
};

const bond = {
  '-Key': '99000002',
  LastKnownRate: 10_000,
  LastKnownRateDate: '2026-01-07T00:00:00+02:00',
  CurrencyDivider: 100,
  CurrencyCode: 'ILS',
  ItemType: 'Equity',
};

const response = (security: unknown, extra: Record<string, unknown> = {}) => ({
  Table: {
    '-AsOfDate': '2026-01-08T13:52:00+02:00',
    '-Total': Array.isArray(security) ? security.length : 1,
    ...(security === undefined ? {} : { Security: security }),
    ...extra,
  },
});

describe('HapoalimMarketTableStrictSchema', () => {
  it('accepts securities with every requested field', () => {
    const result = HapoalimMarketTableStrictSchema.safeParse(response([foreign, bond]));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security.map(row => row['-Key'])).toEqual(['99000001', '99000002']);
  });

  it('accepts a delisted or unknown key, which comes back with -Key alone', () => {
    const result = HapoalimMarketTableStrictSchema.safeParse(response([{ '-Key': '99000003' }]));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security[0]).toEqual({ '-Key': '99000003' });
  });

  it('accepts an index, which has no divider or currency', () => {
    const { CurrencyDivider: _d, CurrencyCode: _c, ...index } = foreign;
    const result = HapoalimMarketTableStrictSchema.safeParse(response([index]));
    expect(result.success).toBe(true);
  });

  it('wraps a lone Security object into an array', () => {
    const result = HapoalimMarketTableStrictSchema.safeParse(response(foreign));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security).toHaveLength(1);
  });

  it('normalises a missing Security to []', () => {
    const result = HapoalimMarketTableStrictSchema.safeParse(response(undefined));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security).toEqual([]);
  });

  it("normalises Security: '' (an empty element) to []", () => {
    const result = HapoalimMarketTableStrictSchema.safeParse(response('', { '-Total': 0 }));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security).toEqual([]);
  });

  it('rejects an unknown key on a security, so bank-side additions surface', () => {
    expect(strictLines(response([foreign, { ...bond, NewField: 1 }]))).toEqual([
      'Table.Security[1].NewField: unrecognized key',
    ]);
  });

  it('rejects a security without -Key', () => {
    const { '-Key': _dropped, ...withoutKey } = foreign;
    expect(strictLines(response([withoutKey]))).toEqual([
      'Table.Security[0].-Key: Invalid input: expected string, received undefined',
    ]);
  });

  it('rejects a null price, which the core tier lets through', () => {
    expect(strictLines(response([{ ...foreign, LastKnownRate: null }]))).toEqual([
      'Table.Security[0].LastKnownRate: Invalid input: expected number, received null',
    ]);
  });

  it('rejects a price date that is not a timestamp with an offset', () => {
    const result = HapoalimMarketTableStrictSchema.safeParse(
      response([{ ...foreign, LastKnownRateDate: '08/01/2026' }]),
    );
    expect(result.success).toBe(false);
  });

  it.each([['+00:00'], ['-00:00']])(
    'reports an intraday price time at UTC offset %s, keeping it in the core',
    offset => {
      const date = `2026-01-08T14:30:00${offset}`;
      const raw = response([{ ...foreign, LastKnownRateDate: date }]);
      expect(strictLines(raw)).toEqual([
        `Table.Security[0].LastKnownRateDate: last known rate time is at UTC offset 0; if the bank switched to UTC the day may be off (got ${date})`,
      ]);
      expect(HapoalimMarketTableCoreSchema.safeParse(raw).success).toBe(true);
    },
  );

  it.each([['2026-01-08T00:00:00+00:00'], ['2026-01-08T00:00:01.5+00:00'], ['2026-01-08T14:30:00+01:00']])(
    'accepts %s: midnight at offset 0, or an intraday time at another offset',
    date => {
      expect(strictLines(response([{ ...foreign, LastKnownRateDate: date }]))).toEqual([]);
    },
  );

  it('rejects an unknown key on the table', () => {
    const result = HapoalimMarketTableStrictSchema.safeParse(response([foreign], { NewField: 1 }));
    expect(result.success).toBe(false);
  });
});

describe('HapoalimMarketTableCoreSchema', () => {
  it('passes a row with an unknown field through, keeping that field', () => {
    const result = HapoalimMarketTableCoreSchema.safeParse(response([{ ...foreign, NewField: 1 }]));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security[0]).toMatchObject({ LastKnownRate: 100, NewField: 1 });
  });

  it('ignores the type of a field it does not use', () => {
    const result = HapoalimMarketTableCoreSchema.safeParse(response([{ ...foreign, ItemType: 5 }]));
    expect(result.success).toBe(true);
  });

  it('accepts a key with no price, as for a delisted security', () => {
    const result = HapoalimMarketTableCoreSchema.safeParse(response([{ '-Key': '99000003' }]));
    expect(result.success).toBe(true);
  });

  it('wraps a lone Security object into an array', () => {
    const result = HapoalimMarketTableCoreSchema.safeParse(response(foreign));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security).toEqual([foreign]);
  });

  it.each([
    ["''", ''],
    ['null', null],
    ['absent', undefined],
  ])('normalises Security: %s to []', (_label, security) => {
    const result = HapoalimMarketTableCoreSchema.safeParse(response(security, { '-Total': 0 }));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security).toEqual([]);
  });

  it('accepts null price fields, so one odd row does not drop the batch', () => {
    const odd = {
      '-Key': '99000003',
      LastKnownRate: null,
      LastKnownRateDate: null,
      CurrencyDivider: null,
      CurrencyCode: null,
    };
    const result = HapoalimMarketTableCoreSchema.safeParse(response([foreign, odd]));
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security).toEqual([foreign, odd]);
  });

  it('drops a row with a price of the wrong type, and keeps the rest of the batch', () => {
    const raw = response([{ ...foreign, LastKnownRate: '100' }, bond]);
    const result = HapoalimMarketTableCoreSchema.safeParse(raw);
    expect(result.success).toBe(true);
    expect(result.data?.Table.Security).toEqual([bond]);
    // The strict tier still says why.
    expect(strictLines(raw)).toHaveLength(1);
  });

  it('lets a missing or odd -Total through, for the batch check to report', () => {
    const raw = response([foreign]);
    const { '-Total': _dropped, ...withoutTotal } = raw.Table;
    expect(HapoalimMarketTableCoreSchema.safeParse({ Table: withoutTotal }).success).toBe(true);
    expect(
      HapoalimMarketTableCoreSchema.safeParse({ Table: { ...withoutTotal, '-Total': 'x' } }).success,
    ).toBe(true);
  });

  it('drops a row with an impossible price date, which the strict tier reports', () => {
    const raw = response([{ ...foreign, LastKnownRateDate: '2026-13-45T10:30:00+02:00' }]);
    expect(HapoalimMarketTableCoreSchema.safeParse(raw).data?.Table.Security).toEqual([]);
    expect(strictLines(raw)).toEqual([
      'Table.Security[0].LastKnownRateDate: 2026-13-45 is not a calendar date',
    ]);
  });

  it.each([
    '0001-01-01T00:00:00.0000000',
    '0001-01-01T00:00:00',
    '0001-01-01T00:00:00+02:00',
    '0001-01-01',
  ])("reads the bank's no-date value %s as no date, keeping the divider and currency", noDate => {
    const raw = response([{ ...foreign, LastKnownRateDate: noDate }]);
    expect(strictLines(raw)).toEqual([]);
    const result = HapoalimMarketTableCoreSchema.safeParse(raw);
    expect(result.data?.Table.Security[0]).toMatchObject({
      LastKnownRateDate: null,
      CurrencyDivider: 1,
      CurrencyCode: 'USD',
    });
  });

  it('still refuses a malformed date that is not the no-date value', () => {
    expect(strictLines(response([{ ...foreign, LastKnownRateDate: '0002-01-01T00:00:00' }]))).toEqual([
      'Table.Security[0].LastKnownRateDate: expected a timestamp like 2024-01-15T00:00:00+02:00, got 0002-01-01T00:00:00',
    ]);
    expect(strictLines(response([{ ...foreign, LastKnownRateDate: '00010101' }]))).toHaveLength(1);
  });

  it('refuses a year-1 value that is not exactly the no-date value, in both tiers', () => {
    const raw = response([{ ...foreign, LastKnownRateDate: '0001-01-01Tgarbage' }]);
    expect(strictLines(raw)).toEqual([
      'Table.Security[0].LastKnownRateDate: expected a timestamp like 2024-01-15T00:00:00+02:00, got 0001-01-01Tgarbage',
    ]);
    expect(HapoalimMarketTableCoreSchema.safeParse(raw).data?.Table.Security).toEqual([]);
  });

  it.each([
    ['0001-01-02T00:00:00+02:00', '0001-01-02'],
    ['0000-12-31T22:00:00-02:00', '0000-12-31'],
    ['1899-12-31T00:00:00+02:00', '1899-12-31'],
    ['3000-01-01T00:00:00+02:00', '3000-01-01'],
  ])(
    'refuses the price date %s, outside the years 1900-2999, in both tiers',
    (date, day) => {
      const raw = response([{ ...foreign, LastKnownRateDate: date }, bond]);
      expect(strictLines(raw)).toEqual([
        `Table.Security[0].LastKnownRateDate: ${day} is outside the years 1900-2999`,
      ]);
      expect(
        HapoalimMarketTableCoreSchema.safeParse(raw).data?.Table.Security.map(row => row['-Key']),
      ).toEqual([bond['-Key']]);
    },
  );

  it('checks only the date part of a price date', () => {
    const ok = HapoalimMarketTableCoreSchema.safeParse(
      response([{ ...foreign, LastKnownRateDate: '2026-01-08' }]),
    );
    const bad = HapoalimMarketTableCoreSchema.safeParse(
      response([{ ...foreign, LastKnownRateDate: '08/01/2026' }]),
    );
    expect(ok.data?.Table.Security).toHaveLength(1);
    expect(bad.data?.Table.Security).toEqual([]);
  });
});
