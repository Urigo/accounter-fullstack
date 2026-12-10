import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import type {
  PoalimSecurityPriceInput,
  PoalimSecurityPriceRestatementInput,
} from '../../../../__generated__/types.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  chunk,
  median,
  opensHolding,
  planSecurityPriceApply,
  planSecurityPriceTargets,
  planSecurityPriceUpload,
  RESTATEMENT_CHANGES_CAP,
  restatementFetchFromOf,
  validatePoalimSecurityPriceRestatements,
  validatePoalimSecurityPrices,
  type SecurityPriceRow,
  type SecurityPriceTargetFacts,
  type StoredSecurityPrice,
} from '../security-prices.helper.js';

// Synthetic values only: made-up keys and round prices.
const KEY_A = '99000001';
const KEY_B = '99000002';
const RESTATEMENT_1 = '00000000-0000-7000-8000-000000000001';
const RESTATEMENT_2 = '00000000-0000-7000-8000-000000000002';
const RESTATEMENT_3 = '00000000-0000-7000-8000-000000000003';
const RESTATEMENT_4 = '00000000-0000-7000-8000-000000000004';

const input = (overrides: Partial<PoalimSecurityPriceInput> = {}): PoalimSecurityPriceInput => ({
  securityKey: KEY_A,
  date: '2026-01-05',
  closePrice: 100,
  currencyCode: 'USD',
  currencyDivider: 1,
  source: 'HISTORY',
  ...overrides,
});

const row = (overrides: Partial<SecurityPriceRow> = {}): SecurityPriceRow => ({
  securityKey: KEY_A,
  priceDate: '2026-01-05',
  closePrice: 100,
  currencyCode: 'USD',
  currencyDivider: 1,
  source: 'HISTORY',
  ...overrides,
});

const stored = (overrides: Partial<StoredSecurityPrice> = {}): StoredSecurityPrice => ({
  securityKey: KEY_A,
  priceDate: '2026-01-05',
  closePrice: '100',
  currencyCode: 'USD',
  currencyDivider: '1',
  source: 'HISTORY',
  basisRestatementId: null,
  ...overrides,
});

const badInput = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    return;
  }
  throw new Error('expected a BAD_USER_INPUT error');
};

describe('validatePoalimSecurityPrices', () => {
  it('normalises the key and the currency code', () => {
    expect(
      validatePoalimSecurityPrices([input({ securityKey: ` ${KEY_A} `, currencyCode: ' usd ' })]),
    ).toEqual([row()]);
  });

  it('turns a blank currency code and a missing divider into null', () => {
    expect(
      validatePoalimSecurityPrices([input({ currencyCode: '  ', currencyDivider: null })]),
    ).toEqual([row({ currencyCode: null, currencyDivider: null })]);
  });

  it('accepts a divider of 100', () => {
    expect(validatePoalimSecurityPrices([input({ currencyDivider: 100 })])[0].currencyDivider).toBe(
      100,
    );
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])('refuses a close price of %s', price => {
    badInput(() => validatePoalimSecurityPrices([input({ closePrice: price })]));
  });

  it.each([0, 10, 1000])('refuses a divider of %s', divider => {
    badInput(() => validatePoalimSecurityPrices([input({ currencyDivider: divider })]));
  });

  it('refuses an empty key', () => {
    badInput(() => validatePoalimSecurityPrices([input({ securityKey: '  ' })]));
  });

  it('collapses identical rows', () => {
    expect(validatePoalimSecurityPrices([input(), input()])).toEqual([row()]);
  });

  it('keeps the history close over a last known price for the same date, in either order', () => {
    const lastKnown = input({ source: 'LAST_KNOWN', closePrice: 90 });
    expect(validatePoalimSecurityPrices([lastKnown, input()])).toEqual([row()]);
    expect(validatePoalimSecurityPrices([input(), lastKnown])).toEqual([row()]);
  });

  it('refuses two different prices from the same source for the same date', () => {
    badInput(() => validatePoalimSecurityPrices([input(), input({ closePrice: 101 })]));
    badInput(() =>
      validatePoalimSecurityPrices([
        input({ source: 'LAST_KNOWN' }),
        input({ source: 'LAST_KNOWN', closePrice: 101 }),
      ]),
    );
  });

  it('ignores disagreeing last known prices when a history close is there, in any order', () => {
    const lastKnown1 = input({ source: 'LAST_KNOWN', closePrice: 90 });
    const lastKnown2 = input({ source: 'LAST_KNOWN', closePrice: 91 });
    expect(validatePoalimSecurityPrices([lastKnown1, lastKnown2, input()])).toEqual([row()]);
    expect(validatePoalimSecurityPrices([input(), lastKnown1, lastKnown2])).toEqual([row()]);
    expect(validatePoalimSecurityPrices([lastKnown1, input(), lastKnown2])).toEqual([row()]);
  });

  it('refuses disagreeing history closes, whatever surrounds them', () => {
    const lastKnown = input({ source: 'LAST_KNOWN', closePrice: 90 });
    badInput(() =>
      validatePoalimSecurityPrices([lastKnown, input(), input({ closePrice: 101 })]),
    );
    badInput(() =>
      validatePoalimSecurityPrices([input(), lastKnown, input({ closePrice: 101 })]),
    );
  });

  it('keeps different dates and keys apart', () => {
    expect(
      validatePoalimSecurityPrices([
        input(),
        input({ date: '2026-01-06' }),
        input({ securityKey: KEY_B }),
      ]),
    ).toHaveLength(3);
  });
});

describe('validatePoalimSecurityPriceRestatements', () => {
  const restatement = (
    securityKey: string,
    prices: PoalimSecurityPriceInput[] = [input({ securityKey })],
  ): PoalimSecurityPriceRestatementInput => ({
    securityKey,
    basedOnRestatementId: RESTATEMENT_1,
    prices,
  });

  it('returns a request per key and the checked prices of every restatement', () => {
    expect(
      validatePoalimSecurityPriceRestatements([
        restatement(KEY_A, [input(), input({ date: '2026-01-06' })]),
        restatement(` ${KEY_B} `, [input({ securityKey: KEY_B })]),
      ]),
    ).toEqual({
      requests: [
        { securityKey: KEY_A, basedOnRestatementId: RESTATEMENT_1 },
        { securityKey: KEY_B, basedOnRestatementId: RESTATEMENT_1 },
      ],
      rows: [
        row(),
        row({ priceDate: '2026-01-06' }),
        row({ securityKey: KEY_B }),
      ],
    });
  });

  it('refuses a key listed twice', () => {
    badInput(() =>
      validatePoalimSecurityPriceRestatements([restatement(KEY_A), restatement(` ${KEY_A}`)]),
    );
  });

  it('refuses a price of another key', () => {
    badInput(() =>
      validatePoalimSecurityPriceRestatements([
        restatement(KEY_A, [input(), input({ securityKey: KEY_B })]),
      ]),
    );
  });

  it('refuses a restatement with no prices', () => {
    badInput(() => validatePoalimSecurityPriceRestatements([restatement(KEY_A, [])]));
  });

  it('refuses a last known price, even next to history closes', () => {
    expect(() =>
      validatePoalimSecurityPriceRestatements([
        restatement(KEY_A, [input(), input({ date: '2026-01-06', source: 'LAST_KNOWN' })]),
      ]),
    ).toThrow(/HISTORY closes only/);
    badInput(() =>
      validatePoalimSecurityPriceRestatements([
        restatement(KEY_A, [input({ source: 'LAST_KNOWN' })]),
      ]),
    );
  });

  it('refuses an empty key', () => {
    badInput(() => validatePoalimSecurityPriceRestatements([restatement(' ')]));
  });
});

describe('median', () => {
  it('is the middle value, or the mean of the two middle ones', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([0.25])).toBe(0.25);
    expect(median([])).toBeNull();
  });
});

describe('planSecurityPriceUpload', () => {
  const plan = (
    rows: SecurityPriceRow[],
    storedRows: StoredSecurityPrice[],
    newest: Record<string, string> = {},
  ) =>
    planSecurityPriceUpload({
      rows,
      stored: storedRows,
      newestRestatementIds: new Map(Object.entries(newest)),
    });
  const nothingRestated = { newRestatements: [], redetectedSecurityKeys: [] };

  it('inserts a price for a date with none', () => {
    const result = plan([row()], []);
    expect(result).toMatchObject({
      inserted: 1,
      updated: 0,
      unchanged: 0,
      confirmed: [],
      ...nothingRestated,
    });
    expect(result.writes).toEqual([row()]);
  });

  it('confirms an equal price without writing it, however the numeric is written', () => {
    const result = plan([row({ closePrice: 100.5 })], [stored({ closePrice: '100.50' })]);
    expect(result).toMatchObject({ inserted: 0, updated: 0, unchanged: 1, ...nothingRestated });
    expect(result.writes).toEqual([]);
    expect(result.confirmed).toEqual([{ securityKey: KEY_A, priceDate: '2026-01-05' }]);
  });

  it('lets a history close overwrite a last known price, without a restatement', () => {
    const result = plan([row()], [stored({ source: 'LAST_KNOWN', closePrice: '95' })]);
    expect(result).toMatchObject({ updated: 1, ...nothingRestated });
    expect(result.writes).toEqual([row()]);
  });

  it('never lets a last known price overwrite a history close, nor confirm it', () => {
    const result = plan([row({ source: 'LAST_KNOWN', closePrice: 95 })], [stored()]);
    expect(result).toMatchObject({ unchanged: 1, updated: 0, confirmed: [], ...nothingRestated });
    expect(result.writes).toEqual([]);
  });

  it('updates a last known price that moved, without a restatement', () => {
    const result = plan(
      [row({ source: 'LAST_KNOWN', closePrice: 95 })],
      [stored({ source: 'LAST_KNOWN' })],
    );
    expect(result).toMatchObject({ updated: 1, ...nothingRestated });
    expect(result.writes).toHaveLength(1);
  });

  it('updates the currency details of an unchanged history close, without a restatement', () => {
    const result = plan([row({ currencyDivider: 100 })], [stored()]);
    expect(result).toMatchObject({ updated: 1, ...nothingRestated });
  });

  it('holds back a differing history close and counts it in a new restatement only', () => {
    const result = plan(
      [
        row({ priceDate: '2026-01-06', closePrice: 50 }),
        row({ closePrice: 52 }),
        row({ priceDate: '2026-01-07' }),
        row({ securityKey: KEY_B }),
      ],
      [stored({ priceDate: '2026-01-06' }), stored(), stored({ securityKey: KEY_B })],
    );

    expect(result).toMatchObject({ inserted: 1, updated: 0, unchanged: 1 });
    expect(result.writes).toEqual([row({ priceDate: '2026-01-07' })]);
    expect(result.confirmed).toEqual([{ securityKey: KEY_B, priceDate: '2026-01-05' }]);
    expect(result.redetectedSecurityKeys).toEqual([]);
    expect(result.newRestatements).toEqual([
      {
        securityKey: KEY_A,
        firstChangedDate: '2026-01-05',
        lastChangedDate: '2026-01-06',
        changedCount: 2,
        impliedRatio: 0.51,
        changes: [
          { date: '2026-01-05', storedPrice: 100, newPrice: 52 },
          { date: '2026-01-06', storedPrice: 100, newPrice: 50 },
        ],
      },
    ]);
  });

  it('gives the median of new / stored as the implied ratio', () => {
    const result = plan(
      [
        row({ priceDate: '2026-01-05', closePrice: 50 }),
        row({ priceDate: '2026-01-06', closePrice: 25 }),
        row({ priceDate: '2026-01-07', closePrice: 90 }),
      ],
      [
        stored({ priceDate: '2026-01-05' }),
        stored({ priceDate: '2026-01-06' }),
        stored({ priceDate: '2026-01-07' }),
      ],
    );
    expect(result.newRestatements[0].impliedRatio).toBe(0.5);
  });

  it('gives one restatement per security, sorted by key', () => {
    const result = plan(
      [row({ securityKey: KEY_B, closePrice: 1 }), row({ closePrice: 1 })],
      [stored({ securityKey: KEY_B }), stored()],
    );
    expect(result.newRestatements.map(r => r.securityKey)).toEqual([KEY_A, KEY_B]);
  });

  it('keeps at most 50 changes, oldest first, and the exact count', () => {
    const dates = Array.from(
      { length: 60 },
      (_, i) =>
        `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}` as TimelessDateString,
    );
    const result = plan(
      [...dates].reverse().map(priceDate => row({ priceDate, closePrice: 50 })),
      dates.map(priceDate => stored({ priceDate })),
    );
    const [restatement] = result.newRestatements;
    expect(restatement.changedCount).toBe(60);
    expect(restatement.changes).toHaveLength(RESTATEMENT_CHANGES_CAP);
    expect(restatement.changes[0].date).toBe(dates[0]);
    expect(restatement.firstChangedDate).toBe(dates[0]);
    expect(restatement.lastChangedDate).toBe(dates[59]);
  });

  it('makes a new restatement from closes stored under the newest one, with their ratio alone', () => {
    const result = plan(
      [
        // Kept by the user under no basis: the first rewrite again.
        row({ priceDate: '2026-01-05', closePrice: 50 }),
        // Written under the first rewrite: the bank rewrote again.
        row({ priceDate: '2026-01-06', closePrice: 25 }),
        row({ priceDate: '2026-01-07', closePrice: 25 }),
      ],
      [
        stored({ priceDate: '2026-01-05' }),
        stored({ priceDate: '2026-01-06', closePrice: '50', basisRestatementId: RESTATEMENT_1 }),
        stored({ priceDate: '2026-01-07', closePrice: '50', basisRestatementId: RESTATEMENT_1 }),
      ],
      { [KEY_A]: RESTATEMENT_1 },
    );
    expect(result.redetectedSecurityKeys).toEqual([KEY_A]);
    expect(result.newRestatements).toEqual([
      {
        securityKey: KEY_A,
        firstChangedDate: '2026-01-06',
        lastChangedDate: '2026-01-07',
        changedCount: 2,
        impliedRatio: 0.5,
        changes: [
          { date: '2026-01-06', storedPrice: 50, newPrice: 25 },
          { date: '2026-01-07', storedPrice: 50, newPrice: 25 },
        ],
      },
    ]);
  });

  it('only detects the open restatements again for closes stored under an older basis', () => {
    const result = plan(
      [
        row({ priceDate: '2026-01-05', closePrice: 25 }),
        row({ priceDate: '2026-01-06', closePrice: 25 }),
      ],
      [
        stored({ priceDate: '2026-01-05' }),
        stored({ priceDate: '2026-01-06', closePrice: '50', basisRestatementId: RESTATEMENT_1 }),
      ],
      { [KEY_A]: RESTATEMENT_2 },
    );
    expect(result).toMatchObject({
      newRestatements: [],
      redetectedSecurityKeys: [KEY_A],
      writes: [],
      unchanged: 0,
    });
  });
});

describe('planSecurityPriceApply', () => {
  const request = { securityKey: KEY_A, basedOnRestatementId: RESTATEMENT_2 };
  const recorded = [
    { id: RESTATEMENT_1, securityKey: KEY_A, open: false },
    { id: RESTATEMENT_2, securityKey: KEY_A, open: true },
    { id: RESTATEMENT_3, securityKey: KEY_B, open: true },
  ];
  const plan = (
    rows: SecurityPriceRow[],
    storedRows: StoredSecurityPrice[],
    overrides: Partial<Parameters<typeof planSecurityPriceApply>[0]> = {},
  ) =>
    planSecurityPriceApply({ requests: [request], rows, recorded, stored: storedRows, ...overrides });

  it('writes every price under the restatement it is based on, and counts against before', () => {
    const result = plan(
      [row({ closePrice: 50 }), row({ priceDate: '2026-01-06' }), row({ priceDate: '2026-01-07' })],
      [stored(), stored({ priceDate: '2026-01-06' })],
    );

    expect(result.writes).toHaveLength(3);
    expect(result.basisRestatementIds).toEqual(new Map([[KEY_A, RESTATEMENT_2]]));
    expect(result).toMatchObject({ inserted: 1, updated: 1, unchanged: 1, removed: 0 });
  });

  it('counts stored history closes the apply does not bring back as removed', () => {
    const result = plan(
      [row({ priceDate: '2026-01-01' }), row()],
      [stored({ priceDate: '2026-01-01' }), stored({ priceDate: '2026-01-02' }), stored()],
    );
    expect(result).toMatchObject({ unchanged: 2, removed: 1 });
    expect(result.deleteThrough).toEqual([{ securityKey: KEY_A, lastDate: '2026-01-05' }]);
  });

  it('keeps stored history closes dated after the applied history, uncounted', () => {
    // An upload stored the close of 2026-01-08 while the history was being fetched.
    const result = plan(
      [row({ priceDate: '2026-01-01', closePrice: 50 }), row({ closePrice: 50 })],
      [
        stored({ priceDate: '2026-01-01' }),
        stored(),
        stored({ priceDate: '2026-01-08', closePrice: '51', basisRestatementId: RESTATEMENT_2 }),
      ],
    );
    expect(result.deleteThrough).toEqual([{ securityKey: KEY_A, lastDate: '2026-01-05' }]);
    expect(result.writes).toHaveLength(2);
    expect(result).toMatchObject({ inserted: 0, updated: 2, unchanged: 0, removed: 0 });
  });

  it('counts a history close over a last known price as updated, and keeps other ones', () => {
    const result = plan(
      [row({ priceDate: '2026-02-27' })],
      [
        stored({ priceDate: '2026-02-27', source: 'LAST_KNOWN', closePrice: '95' }),
        stored({ priceDate: '2026-03-31', source: 'LAST_KNOWN' }),
      ],
    );
    expect(result).toMatchObject({ updated: 1, removed: 0 });
  });

  it('closes the open restatements of the key up to the one it is based on', () => {
    const result = plan([row()], [], {
      recorded: [
        { id: RESTATEMENT_1, securityKey: KEY_A, open: true },
        { id: RESTATEMENT_2, securityKey: KEY_A, open: true },
        { id: RESTATEMENT_3, securityKey: KEY_B, open: true },
      ],
    });
    expect(result.closeRestatementIds).toEqual([RESTATEMENT_1, RESTATEMENT_2]);
  });

  it('refuses a restatement that is not an open one of the key', () => {
    badInput(() => plan([row()], [], { requests: [{ ...request, basedOnRestatementId: RESTATEMENT_1 }] }));
    badInput(() => plan([row()], [], { requests: [{ ...request, basedOnRestatementId: RESTATEMENT_3 }] }));
    badInput(() => plan([row()], [], { recorded: [] }));
  });

  it('refuses a stale fetch: the key has a newer restatement than the one it is based on', () => {
    badInput(() =>
      plan([row()], [], {
        recorded: [...recorded, { id: RESTATEMENT_4, securityKey: KEY_A, open: true }],
      }),
    );
  });

  it('refuses a history starting after the oldest stored close', () => {
    badInput(() =>
      plan(
        [row({ priceDate: '2026-01-06' })],
        [stored(), stored({ priceDate: '2026-01-06' })],
      ),
    );
    // A stored last known price earlier than the history does not count.
    expect(
      plan(
        [row({ priceDate: '2026-01-06' })],
        [stored({ source: 'LAST_KNOWN' }), stored({ priceDate: '2026-01-06' })],
      ),
    ).toMatchObject({ unchanged: 1, removed: 0 });
  });

  it('refuses a history ending before a close stored before the rewrite', () => {
    // 2026-01-07 was stored under no basis, before the rewrite: the history stops short of it.
    badInput(() =>
      plan(
        [row({ priceDate: '2026-01-05', closePrice: 50 }), row({ priceDate: '2026-01-06', closePrice: 50 })],
        [
          stored(),
          stored({ priceDate: '2026-01-06' }),
          stored({ priceDate: '2026-01-07' }),
          stored({ priceDate: '2026-01-08', closePrice: '51', basisRestatementId: RESTATEMENT_2 }),
        ],
      ),
    );
    // A later last known price is not a history close, so it does not count.
    expect(
      plan(
        [row({ closePrice: 50 })],
        [stored(), stored({ priceDate: '2026-01-07', source: 'LAST_KNOWN' })],
      ),
    ).toMatchObject({ updated: 1, removed: 0 });
  });

  it('refuses a history ending before a close stored under an older restatement', () => {
    // 2026-01-08 was written under the first rewrite; the second one is being applied.
    badInput(() =>
      plan(
        [row({ closePrice: 50 })],
        [
          stored(),
          stored({ priceDate: '2026-01-08', closePrice: '51', basisRestatementId: RESTATEMENT_1 }),
        ],
      ),
    );
  });
});

describe('restatementFetchFromOf', () => {
  const fact = (overrides: Partial<SecurityPriceTargetFacts> = {}): SecurityPriceTargetFacts => ({
    securityKey: KEY_A,
    firstTradeDate: '2024-03-10',
    firstDayTradeTypes: ['קניה'],
    firstSeenDate: null,
    earliestHistoryDate: '2024-03-11',
    latestHistoryDate: '2026-01-05',
    ...overrides,
  });

  it('is the full history start of the key', () => {
    expect(
      restatementFetchFromOf({
        fact: fact(),
        ownerHistoryStart: '2020-01-01',
        firstChangedDate: '2025-01-01',
      }),
    ).toBe('2024-03-10');
  });

  it('is never later than the oldest stored history close', () => {
    expect(
      restatementFetchFromOf({
        fact: fact({ earliestHistoryDate: '2024-01-02' }),
        ownerHistoryStart: '2020-01-01',
        firstChangedDate: '2025-01-01',
      }),
    ).toBe('2024-01-02');
  });

  it('starts a key known only from its stored prices at its oldest close, even before the owner history', () => {
    expect(
      restatementFetchFromOf({
        fact: fact({ firstTradeDate: null, firstDayTradeTypes: null }),
        ownerHistoryStart: '2025-01-01',
        firstChangedDate: '2025-06-01',
      }),
    ).toBe('2024-03-11');
  });

  it('falls back to the first changed date for a key with no facts', () => {
    expect(
      restatementFetchFromOf({
        fact: undefined,
        ownerHistoryStart: '2020-01-01',
        firstChangedDate: '2025-01-01',
      }),
    ).toBe('2025-01-01');
  });
});

describe('chunk', () => {
  it('splits into chunks of at most the given size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});

describe('opensHolding', () => {
  it('is true when every first-day execution starts the holding', () => {
    expect(opensHolding(['קניה'])).toBe(true);
    expect(opensHolding(['קניה', 'העברה לזכות הפקדון'])).toBe(true);
  });

  it('ignores unknown types next to an opening one', () => {
    expect(opensHolding(['קניה', 'not a trade type'])).toBe(true);
  });

  it('is false when the first day also sells, transfers out, redeems or pays out', () => {
    expect(opensHolding(['מכירה', 'העברה לזכות הפקדון'])).toBe(false);
    expect(opensHolding(['קניה', 'מכירה'])).toBe(false);
    expect(opensHolding(['קניה', 'העברה לחובת הפקדון'])).toBe(false);
    expect(opensHolding(['קניה', 'פדיון'])).toBe(false);
    expect(opensHolding(['קניה', 'דבידנד תשלום'])).toBe(false);
  });

  it('is false for a sale, a transfer out or a payout, and for unknown or missing types', () => {
    expect(opensHolding(['מכירה'])).toBe(false);
    expect(opensHolding(['העברה לחובת הפקדון'])).toBe(false);
    expect(opensHolding(['דבידנד תשלום'])).toBe(false);
    expect(opensHolding(['not a trade type'])).toBe(false);
    expect(opensHolding(null)).toBe(false);
  });
});

describe('planSecurityPriceTargets', () => {
  const facts = (overrides: Partial<SecurityPriceTargetFacts>): SecurityPriceTargetFacts => ({
    securityKey: KEY_A,
    firstTradeDate: null,
    firstDayTradeTypes: null,
    firstSeenDate: null,
    earliestHistoryDate: null,
    latestHistoryDate: null,
    ...overrides,
  });

  it('starts a week before the newest stored history close', () => {
    expect(
      planSecurityPriceTargets([
        facts({
          firstTradeDate: '2024-01-15',
          firstDayTradeTypes: ['קניה'],
          latestHistoryDate: '2026-03-03',
        }),
      ]),
    ).toEqual([{ securityKey: KEY_A, fetchFrom: '2026-02-24' }]);
  });

  it('starts at the first trade when the first execution is a buy', () => {
    expect(
      planSecurityPriceTargets([
        facts({ firstTradeDate: '2024-01-15', firstDayTradeTypes: ['קניה'] }),
        facts({ securityKey: KEY_B, firstTradeDate: '2023-06-01', firstDayTradeTypes: ['קניה'] }),
      ]),
    ).toEqual([
      { securityKey: KEY_A, fetchFrom: '2024-01-15' },
      { securityKey: KEY_B, fetchFrom: '2023-06-01' },
    ]);
  });

  it('starts a key held before its executions at the start of the owner history', () => {
    expect(
      planSecurityPriceTargets([
        facts({ firstTradeDate: '2024-01-15', firstDayTradeTypes: ['מכירה'] }),
        facts({ securityKey: KEY_B, firstTradeDate: '2023-06-01', firstDayTradeTypes: ['קניה'] }),
        facts({ securityKey: '99000003', firstSeenDate: '2025-02-01' }),
      ]),
    ).toEqual([
      { securityKey: KEY_A, fetchFrom: '2023-06-01' },
      { securityKey: KEY_B, fetchFrom: '2023-06-01' },
      { securityKey: '99000003', fetchFrom: '2023-06-01' },
    ]);
  });

  it('falls back to the first portfolio listing when the owner has no executions', () => {
    expect(planSecurityPriceTargets([facts({ firstSeenDate: '2025-02-01' })])).toEqual([
      { securityKey: KEY_A, fetchFrom: '2025-02-01' },
    ]);
  });

  it('leaves out a key with no date at all', () => {
    expect(planSecurityPriceTargets([facts({})])).toEqual([]);
  });

  it('leaves out a key known only from its stored prices', () => {
    expect(
      planSecurityPriceTargets([
        facts({ earliestHistoryDate: '2026-01-05', latestHistoryDate: '2026-01-08' }),
        facts({ securityKey: KEY_B, firstTradeDate: '2024-03-10', firstDayTradeTypes: ['קניה'] }),
      ]),
    ).toEqual([{ securityKey: KEY_B, fetchFrom: '2024-03-10' }]);
  });
});
