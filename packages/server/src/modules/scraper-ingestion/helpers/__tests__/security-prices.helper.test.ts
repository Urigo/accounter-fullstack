import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import type { PoalimSecurityPriceInput } from '../../../../__generated__/types.js';
import {
  chunk,
  normaliseReplaceSecurityKeys,
  opensHolding,
  planSecurityPriceTargets,
  planSecurityPriceUpload,
  validatePoalimSecurityPrices,
  type SecurityPriceRow,
  type SecurityPriceTargetFacts,
  type StoredSecurityPrice,
} from '../security-prices.helper.js';

// Synthetic values only: made-up keys and round prices.
const KEY_A = '99000001';
const KEY_B = '99000002';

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

describe('normaliseReplaceSecurityKeys', () => {
  it('trims and de-duplicates', () => {
    expect(normaliseReplaceSecurityKeys([KEY_A, ` ${KEY_A}`, KEY_B])).toEqual([KEY_A, KEY_B]);
  });

  it('treats a missing list as empty', () => {
    expect(normaliseReplaceSecurityKeys(null)).toEqual([]);
    expect(normaliseReplaceSecurityKeys(undefined)).toEqual([]);
  });

  it('refuses an empty key', () => {
    badInput(() => normaliseReplaceSecurityKeys(['']));
  });
});

describe('planSecurityPriceUpload', () => {
  const plan = (params: {
    rows: SecurityPriceRow[];
    current?: StoredSecurityPrice[];
    deleted?: StoredSecurityPrice[];
    replaceSecurityKeys?: string[];
  }) => {
    const current = params.current ?? [];
    const deleted = params.deleted ?? [];
    return planSecurityPriceUpload({
      rows: params.rows,
      before: [...deleted, ...current],
      current,
      deleted,
      replaceSecurityKeys: params.replaceSecurityKeys ?? [],
    });
  };

  it('inserts a price for a date with none', () => {
    const result = plan({ rows: [row()] });
    expect(result).toMatchObject({ inserted: 1, updated: 0, unchanged: 0, removed: 0 });
    expect(result.writes).toEqual([row()]);
  });

  it('leaves an equal price alone, however the numeric is written', () => {
    const result = plan({
      rows: [row({ closePrice: 100.5 })],
      current: [stored({ closePrice: '100.50' })],
    });
    expect(result).toMatchObject({ inserted: 0, updated: 0, unchanged: 1 });
    expect(result.writes).toEqual([]);
    expect(result.rewrittenSecurityKeys).toEqual([]);
  });

  it('lets a history close overwrite a last known price', () => {
    const result = plan({
      rows: [row()],
      current: [stored({ source: 'LAST_KNOWN', closePrice: '95' })],
    });
    expect(result).toMatchObject({ updated: 1 });
    expect(result.writes).toEqual([row()]);
    expect(result.rewrittenSecurityKeys).toEqual([]);
  });

  it('upgrades a last known price to a history close of the same value', () => {
    const result = plan({ rows: [row()], current: [stored({ source: 'LAST_KNOWN' })] });
    expect(result).toMatchObject({ updated: 1 });
    expect(result.writes).toHaveLength(1);
  });

  it('never lets a last known price overwrite a history close', () => {
    const result = plan({
      rows: [row({ source: 'LAST_KNOWN', closePrice: 95 })],
      current: [stored()],
    });
    expect(result).toMatchObject({ unchanged: 1, updated: 0 });
    expect(result.writes).toEqual([]);
  });

  it('updates a last known price that moved', () => {
    const result = plan({
      rows: [row({ source: 'LAST_KNOWN', closePrice: 95 })],
      current: [stored({ source: 'LAST_KNOWN' })],
    });
    expect(result).toMatchObject({ updated: 1 });
  });

  it('updates, without reporting a rewrite, when only the currency details change', () => {
    const result = plan({ rows: [row({ currencyDivider: 100 })], current: [stored()] });
    expect(result).toMatchObject({ updated: 1 });
    expect(result.rewrittenSecurityKeys).toEqual([]);
  });

  it('reports a rewritten history and still applies the new close', () => {
    const result = plan({
      rows: [row({ closePrice: 50 }), row({ securityKey: KEY_B })],
      current: [stored({ closePrice: '100' }), stored({ securityKey: KEY_B })],
    });
    expect(result.rewrittenSecurityKeys).toEqual([KEY_A]);
    expect(result.writes).toEqual([row({ closePrice: 50 })]);
    expect(result).toMatchObject({ updated: 1, unchanged: 1 });
  });

  it('reports each rewritten key once, sorted', () => {
    const result = plan({
      rows: [
        row({ securityKey: KEY_B, closePrice: 1 }),
        row({ closePrice: 1 }),
        row({ priceDate: '2026-01-06', closePrice: 1 }),
      ],
      current: [
        stored({ securityKey: KEY_B }),
        stored(),
        stored({ priceDate: '2026-01-06' }),
      ],
    });
    expect(result.rewrittenSecurityKeys).toEqual([KEY_A, KEY_B]);
  });

  describe('replace mode', () => {
    it('counts against what was stored before the delete, and writes everything back', () => {
      const result = plan({
        rows: [row(), row({ priceDate: '2026-01-06', closePrice: 50 }), row({ priceDate: '2026-01-07' })],
        deleted: [stored(), stored({ priceDate: '2026-01-06' })],
        replaceSecurityKeys: [KEY_A],
      });
      expect(result).toMatchObject({ inserted: 1, updated: 1, unchanged: 1, removed: 0 });
      expect(result.writes).toHaveLength(3);
    });

    it('never reports a replaced key as rewritten', () => {
      const result = plan({
        rows: [row({ closePrice: 50 })],
        deleted: [stored()],
        replaceSecurityKeys: [KEY_A],
      });
      expect(result.rewrittenSecurityKeys).toEqual([]);
    });

    it('counts deleted closes the upload does not bring back as removed', () => {
      const result = plan({
        rows: [row()],
        deleted: [stored(), stored({ priceDate: '2026-01-02' }), stored({ priceDate: '2026-01-01' })],
        replaceSecurityKeys: [KEY_A],
      });
      expect(result).toMatchObject({ unchanged: 1, removed: 2 });
    });

    it('stores a last known price where a deleted close was, and counts it as updated', () => {
      const result = plan({
        rows: [row({ source: 'LAST_KNOWN' })],
        deleted: [stored()],
        replaceSecurityKeys: [KEY_A],
      });
      expect(result).toMatchObject({ updated: 1, removed: 0 });
      expect(result.writes).toHaveLength(1);
    });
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
});
