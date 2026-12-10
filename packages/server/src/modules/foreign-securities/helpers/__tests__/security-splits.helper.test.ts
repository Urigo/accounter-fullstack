import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  detectSecuritySplits,
  matchSplitRestatements,
  splitFactorOf,
  type PriceRestatement,
  type SecuritySplit,
  type SplitExecution,
} from '../security-splits.helper.js';

/*
 * Splits read off the bank's execution records, and how they adjust stored prices. All keys,
 * accounts, units and prices are made up.
 */

const KEY = '99000001';
const OTHER_KEY = '99000002';
const ACCOUNT_A = 111111;
const ACCOUNT_B = 222222;
const USD_LABEL = 'דולר ארה"ב';

const BUY = 'קניה';
const SELL = 'מכירה';
const TRANSFER_IN = 'העברה לזכות הפקדון';
const TRANSFER_OUT = 'העברה לחובת הפקדון';
const CORPORATE_EVENTS = 'תשלומים ואירועי חברה';
const TRANSFERS = 'העברות';

let nextId = 0;

function execution(overrides: Partial<SplitExecution>): SplitExecution {
  nextId += 1;
  return {
    id: `e${String(nextId).padStart(3, '0')}`,
    trade_date: '2026-01-05',
    trade_type: BUY,
    transaction_type: BUY,
    trade_price: '100',
    security: KEY,
    nv: '10',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    net_value_trade_currency: '-1000',
    net_value_settlement_currency: '-1000',
    net_value_nis: '-3000',
    trade_gross_value_trade_currency: '1000',
    is_cancel_transaction: 'לא',
    bank_number: 12,
    branch_number: 600,
    account_number: ACCOUNT_A,
    ...overrides,
  };
}

const buy = (date: TimelessDateString, units: number, extra: Partial<SplitExecution> = {}) =>
  execution({ trade_date: date, nv: String(units), ...extra });

const sell = (date: TimelessDateString, units: number, extra: Partial<SplitExecution> = {}) =>
  execution({
    trade_date: date,
    trade_type: SELL,
    transaction_type: SELL,
    nv: String(units),
    net_value_trade_currency: '1000',
    net_value_settlement_currency: '1000',
    ...extra,
  });

/** The bank's booking of a forward split: a corporate-event transfer in at price 0 */
const splitIn = (date: TimelessDateString, units: number, extra: Partial<SplitExecution> = {}) =>
  execution({
    trade_date: date,
    trade_type: TRANSFER_IN,
    transaction_type: CORPORATE_EVENTS,
    trade_price: '0',
    nv: String(units),
    net_value_trade_currency: '0',
    net_value_settlement_currency: '0',
    net_value_nis: '0',
    trade_gross_value_trade_currency: '0',
    ...extra,
  });

/** The mirror image, taken for a reverse split */
const splitOut = (date: TimelessDateString, units: number, extra: Partial<SplitExecution> = {}) =>
  splitIn(date, units, { trade_type: TRANSFER_OUT, ...extra });

describe('detectSecuritySplits', () => {
  it('reads a forward split off an unpaired transfer in at price 0', () => {
    const booking = splitIn('2026-06-10', 30);
    const splits = detectSecuritySplits([buy('2026-01-05', 10), booking]);

    expect(splits).toEqual([
      { securityKey: KEY, date: '2026-06-10', ratio: 4, executionIds: [booking.id] },
    ]);
  });

  it('counts the units held before the booking date, after buys and sales', () => {
    const splits = detectSecuritySplits([
      buy('2026-01-05', 30),
      sell('2026-03-01', 10),
      splitIn('2026-06-10', 20),
    ]);

    expect(splits.map(split => split.ratio)).toEqual([2]);
  });

  it('ignores units that are not a whole multiple of the holding', () => {
    expect(detectSecuritySplits([buy('2026-01-05', 10), splitIn('2026-06-10', 15)])).toEqual([]);
  });

  it('ignores a transfer in when nothing was held', () => {
    expect(detectSecuritySplits([splitIn('2026-06-10', 20)])).toEqual([]);
  });

  it('ignores a transfer in with a price, or with no price', () => {
    expect(
      detectSecuritySplits([buy('2026-01-05', 10), splitIn('2026-06-10', 10, { trade_price: '5' })]),
    ).toEqual([]);
    expect(
      detectSecuritySplits([buy('2026-01-05', 10), splitIn('2026-06-10', 10, { trade_price: null })]),
    ).toEqual([]);
  });

  it('ignores a transfer in that is not a corporate event', () => {
    expect(
      detectSecuritySplits([
        buy('2026-01-05', 10),
        splitIn('2026-06-10', 10, { transaction_type: TRANSFERS }),
      ]),
    ).toEqual([]);
  });

  it('ignores a transfer in that pairs with a transfer out of another of the owner accounts', () => {
    const splits = detectSecuritySplits([
      buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
      buy('2026-01-05', 10, { account_number: ACCOUNT_B }),
      execution({
        trade_date: '2026-06-05',
        trade_type: TRANSFER_OUT,
        transaction_type: TRANSFERS,
        nv: '10',
        account_number: ACCOUNT_B,
      }),
      splitIn('2026-06-10', 10, { account_number: ACCOUNT_A }),
    ]);

    expect(splits).toEqual([]);
  });

  it('ignores a cancelled booking', () => {
    const booking = splitIn('2026-06-10', 10);
    const cancellation = splitIn('2026-06-12', 10, { is_cancel_transaction: 'כן' });

    expect(detectSecuritySplits([buy('2026-01-05', 10), booking, cancellation])).toEqual([]);
  });

  it('ignores a day with corporate-event transfers both in and out: an exchange of units', () => {
    expect(
      detectSecuritySplits([
        buy('2026-01-05', 10),
        splitOut('2026-06-10', 10),
        splitIn('2026-06-10', 20),
      ]),
    ).toEqual([]);
  });

  it('gives one split for the bookings of several accounts, dated at the earliest', () => {
    const inA = splitIn('2026-06-10', 10, { account_number: ACCOUNT_A });
    const inB = splitIn('2026-06-12', 20, { account_number: ACCOUNT_B });
    const splits = detectSecuritySplits([
      buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
      buy('2026-01-05', 20, { account_number: ACCOUNT_B }),
      inA,
      inB,
    ]);

    expect(splits).toEqual([
      { securityKey: KEY, date: '2026-06-10', ratio: 2, executionIds: [inA.id, inB.id] },
    ]);
  });

  it('drops a split whose accounts disagree on the ratio', () => {
    expect(
      detectSecuritySplits([
        buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
        buy('2026-01-05', 10, { account_number: ACCOUNT_B }),
        splitIn('2026-06-10', 10, { account_number: ACCOUNT_A }),
        splitIn('2026-06-10', 20, { account_number: ACCOUNT_B }),
      ]),
    ).toEqual([]);
  });

  it('reads a reverse split off a transfer out leaving a whole fraction of the holding', () => {
    const booking = splitOut('2026-06-10', 90);
    const splits = detectSecuritySplits([buy('2026-01-05', 100), booking]);

    expect(splits).toHaveLength(1);
    expect(splits[0].ratio).toBeCloseTo(0.1, 12);
  });

  it('ignores a transfer out that takes everything, or leaves an uneven remainder', () => {
    expect(detectSecuritySplits([buy('2026-01-05', 100), splitOut('2026-06-10', 100)])).toEqual(
      [],
    );
    expect(detectSecuritySplits([buy('2026-01-05', 100), splitOut('2026-06-10', 30)])).toEqual([]);
  });

  it('detects per key', () => {
    const splits = detectSecuritySplits([
      buy('2026-01-05', 10, { security: KEY }),
      buy('2026-01-05', 10, { security: OTHER_KEY }),
      splitIn('2026-06-10', 10, { security: OTHER_KEY }),
    ]);

    expect(splits.map(split => split.securityKey)).toEqual([OTHER_KEY]);
  });

  it('handles fractional holdings', () => {
    const splits = detectSecuritySplits([buy('2026-01-05', 2.5), splitIn('2026-06-10', 5)]);

    expect(splits.map(split => split.ratio)).toEqual([3]);
  });
});

describe('matchSplitRestatements and splitFactorOf', () => {
  /** The tests read dates and instants in UTC, so they do not depend on the tenant's zone */
  const ZONE = 'UTC';

  const split = (date: TimelessDateString, ratio: number): SecuritySplit => ({
    securityKey: KEY,
    date,
    ratio,
    executionIds: [`split-${date}`],
  });

  const restatement = (
    id: string,
    detectedAt: string,
    impliedRatio: number | null,
    lastChangedDate: TimelessDateString | null = null,
  ): PriceRestatement => ({
    id,
    securityKey: KEY,
    detectedAt: new Date(detectedAt),
    lastChangedDate,
    impliedRatio,
  });

  const price = (date: TimelessDateString, fetchedAt: string) => ({
    securityKey: KEY,
    date,
    fetchedAt: new Date(fetchedAt),
  });

  /** A 2-for-1 split booked on 10/06, effective a few days earlier: prices up to 04/06 changed */
  const SPLIT = split('2026-06-10', 2);
  const REWRITE = restatement('r1', '2026-06-12T00:00:00Z', 0.5, '2026-06-04');

  it('approved: multiplies a price written again once the rewrite was detected', () => {
    const rewrites = matchSplitRestatements([SPLIT], [REWRITE], ZONE);

    expect(rewrites[0].restatement).toBe(REWRITE);
    expect(splitFactorOf(rewrites, price('2026-05-01', '2026-06-12T01:00:00Z'))).toBe(2);
  });

  it('skipped: keeps the old real prices, multiplies what is post-split or written since', () => {
    const rewrites = matchSplitRestatements([SPLIT], [REWRITE], ZONE);

    // stored before the bank rewrote the history, and kept: the real price
    expect(splitFactorOf(rewrites, price('2026-05-01', '2026-05-02T08:00:00Z'))).toBe(1);
    // dated after the last changed date: a post-split price whenever it was written
    expect(splitFactorOf(rewrites, price('2026-06-06', '2026-06-07T08:00:00Z'))).toBe(2);
    // a date first stored at the detection or after it arrives on the rewritten basis
    expect(splitFactorOf(rewrites, price('2026-03-01', '2026-06-12T00:00:00Z'))).toBe(2);
  });

  it('first fetch with no restatement: multiplies every price before the booking', () => {
    const rewrites = matchSplitRestatements([SPLIT], [], ZONE);

    expect(rewrites[0].restatement).toBeNull();
    expect(splitFactorOf(rewrites, price('2026-01-05', '2026-07-01T00:00:00Z'))).toBe(2);
    // between the split taking effect and its booking, written before any detection
    expect(splitFactorOf(rewrites, price('2026-06-08', '2026-06-08T20:00:00Z'))).toBe(2);
  });

  it('never multiplies a price for the booking date or later', () => {
    const rewrites = matchSplitRestatements([SPLIT], [REWRITE], ZONE);

    expect(splitFactorOf(rewrites, price('2026-06-10', '2026-07-01T00:00:00Z'))).toBe(1);
    expect(splitFactorOf(rewrites, price('2026-06-11', '2026-07-01T00:00:00Z'))).toBe(1);
  });

  it('two splits on one key, the first skipped and the second approved', () => {
    const first = split('2026-03-10', 2);
    const second = split('2026-09-10', 3);
    const skipped = restatement('r1', '2026-03-12T00:00:00Z', 0.5, '2026-03-04');
    const approved = restatement('r2', '2026-09-12T00:00:00Z', 1 / 3, '2026-09-04');
    const rewrites = matchSplitRestatements([first, second], [skipped, approved], ZONE);

    expect(rewrites.map(rewrite => rewrite.restatement?.id)).toEqual(['r1', 'r2']);
    // kept through both: real
    expect(splitFactorOf(rewrites, price('2026-01-05', '2026-01-06T00:00:00Z'))).toBe(1);
    // written again when the second was approved: on the basis of both
    expect(splitFactorOf(rewrites, price('2026-01-05', '2026-09-12T01:00:00Z'))).toBe(6);
    // after the first split, kept until the second was approved
    expect(splitFactorOf(rewrites, price('2026-05-01', '2026-05-02T00:00:00Z'))).toBe(1);
    expect(splitFactorOf(rewrites, price('2026-05-01', '2026-09-12T01:00:00Z'))).toBe(3);
    // between the first split taking effect and its booking: post-split for the first only
    expect(splitFactorOf(rewrites, price('2026-03-07', '2026-03-08T00:00:00Z'))).toBe(2);
  });

  it('does not match a ratio more than 1% off, or none', () => {
    expect(
      matchSplitRestatements([SPLIT], [restatement('r1', '2026-06-12T00:00:00Z', 0.504)], ZONE)[0]
        .restatement?.id,
    ).toBe('r1');
    expect(
      matchSplitRestatements([SPLIT], [restatement('r1', '2026-06-12T00:00:00Z', 0.506)], ZONE)[0]
        .restatement,
    ).toBeNull();
    expect(
      matchSplitRestatements([SPLIT], [restatement('r1', '2026-06-12T00:00:00Z', null)], ZONE)[0]
        .restatement,
    ).toBeNull();
  });

  it('matches a detection from 30 days before the booking to 30 days after it, not beyond', () => {
    const matchOf = (detectedAt: string) =>
      matchSplitRestatements([SPLIT], [restatement('r1', detectedAt, 0.5)], ZONE)[0].restatement;

    expect(matchOf('2026-05-11T12:00:00Z')).not.toBeNull();
    expect(matchOf('2026-07-10T23:00:00Z')).not.toBeNull();
    expect(matchOf('2026-05-10T23:00:00Z')).toBeNull();
    expect(matchOf('2026-07-11T00:00:00Z')).toBeNull();
  });

  it('takes the matching restatement detected closest to the booking', () => {
    const rewrites = matchSplitRestatements(
      [SPLIT],
      [restatement('far', '2026-06-25T00:00:00Z', 0.5), restatement('near', '2026-06-08T00:00:00Z', 0.5)],
      ZONE,
    );

    expect(rewrites[0].restatement?.id).toBe('near');
  });

  it('gives a restatement wanted by two splits to the one booked closer to its detection', () => {
    const early = split('2026-06-10', 2);
    const late = split('2026-06-30', 2);
    const shared = restatement('shared', '2026-06-25T00:00:00Z', 0.5);

    const alone = matchSplitRestatements([early, late], [shared], ZONE);
    expect(alone.map(rewrite => rewrite.restatement?.id ?? null)).toEqual([null, 'shared']);

    // the other split then takes its next closest match
    const withAnother = matchSplitRestatements(
      [early, late],
      [shared, restatement('other', '2026-06-12T00:00:00Z', 0.5)],
      ZONE,
    );
    expect(withAnother.map(rewrite => rewrite.restatement?.id)).toEqual(['other', 'shared']);
  });

  it('ignores a restatement of another key', () => {
    const rewrites = matchSplitRestatements(
      [SPLIT],
      [{ ...REWRITE, securityKey: OTHER_KEY }],
      ZONE,
    );

    expect(rewrites[0].restatement).toBeNull();
  });

  it('applies a reverse split by its fractional ratio', () => {
    const rewrites = matchSplitRestatements(
      [split('2026-06-10', 0.1)],
      [restatement('r1', '2026-06-12T00:00:00Z', 10, '2026-06-04')],
      ZONE,
    );

    expect(rewrites[0].restatement?.id).toBe('r1');
    expect(splitFactorOf(rewrites, price('2026-05-01', '2026-06-13T00:00:00Z'))).toBeCloseTo(
      0.1,
      12,
    );
  });

  it('leaves another key alone', () => {
    const rewrites = matchSplitRestatements([SPLIT], [], ZONE);

    expect(
      splitFactorOf(rewrites, {
        ...price('2026-05-01', '2026-07-01T00:00:00Z'),
        securityKey: OTHER_KEY,
      }),
    ).toBe(1);
  });
});
