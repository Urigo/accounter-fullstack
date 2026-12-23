import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  adjustPriceForHolding,
  adjustStoredPrice,
  detectSecuritySplitEvents,
  detectSecuritySplits,
  findSplitEffectiveDate,
  planSplitAdjustments,
  planTelAvivSplitAdjustments,
  planUnknownSplitAdjustments,
  type AdjustablePrice,
  type KeySplitAdjustments,
  type PriceRestatement,
  type RejectedSplit,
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

/**
 * The mirror image: a corporate-event transfer out at price 0. Never read as a split; on the same
 * day as a transfer in it marks an exchange of units.
 */
const splitOut = (date: TimelessDateString, units: number, extra: Partial<SplitExecution> = {}) =>
  splitIn(date, units, { trade_type: TRANSFER_OUT, ...extra });

describe('detectSecuritySplits', () => {
  it('reads a forward split off an unpaired transfer in at price 0', () => {
    const booking = splitIn('2026-06-10', 30);
    const splits = detectSecuritySplits([buy('2026-01-05', 10), booking]);

    expect(splits).toEqual([
      {
        securityKey: KEY,
        date: '2026-06-10',
        ratio: 4,
        executionIds: [booking.id],
        bookings: [{ accountKey: `12-600-${ACCOUNT_A}`, date: '2026-06-10', unitsUncertainFrom: null }],
        ratioReadCleanly: true,
      },
    ]);
  });

  it('leaves out a same-day reversed buy and the unflagged sale that undoes it', () => {
    // the sale is booked ahead of the buy it undoes, with nothing held before them
    const reversal = sell('2026-01-05', 5, {
      net_value_trade_currency: '500',
      net_value_settlement_currency: '500',
      trade_gross_value_trade_currency: '500',
    });
    const undone = buy('2026-01-05', 5, {
      net_value_trade_currency: '-500',
      net_value_settlement_currency: '-500',
      trade_gross_value_trade_currency: '500',
    });
    const booking = splitIn('2026-06-10', 30);

    expect(
      detectSecuritySplitEvents([reversal, undone, buy('2026-01-05', 10), booking]),
    ).toEqual({
      splits: [
        expect.objectContaining({
          ratio: 4,
          bookings: [expect.objectContaining({ unitsUncertainFrom: null })],
        }),
      ],
      rejected: [],
    });
  });

  it('counts the units held before the booking date, after buys and sales', () => {
    const splits = detectSecuritySplits([
      buy('2026-01-05', 30),
      sell('2026-03-01', 10),
      splitIn('2026-06-10', 20),
    ]);

    expect(splits.map(split => split.ratio)).toEqual([2]);
  });

  it('rejects units that are not a whole multiple of the holding: a split of unknown ratio', () => {
    const booking = splitIn('2026-06-10', 15);
    expect(detectSecuritySplitEvents([buy('2026-01-05', 10), booking])).toEqual({
      splits: [],
      rejected: [
        {
          securityKey: KEY,
          date: '2026-06-10',
          bookings: [{ accountKey: `12-600-${ACCOUNT_A}`, date: '2026-06-10', unitsUncertainFrom: null }],
          reason: 'NOT_WHOLE_MULTIPLE',
          executionIds: [booking.id],
        },
      ],
    });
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

  it('gives one split for the bookings of several accounts, dated at the earliest, each kept', () => {
    const inA = splitIn('2026-06-10', 10, { account_number: ACCOUNT_A });
    const inB = splitIn('2026-06-12', 20, { account_number: ACCOUNT_B });
    const splits = detectSecuritySplits([
      buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
      buy('2026-01-05', 20, { account_number: ACCOUNT_B }),
      inA,
      inB,
    ]);

    expect(splits).toEqual([
      {
        securityKey: KEY,
        date: '2026-06-10',
        ratio: 2,
        executionIds: [inA.id, inB.id],
        bookings: [
          { accountKey: `12-600-${ACCOUNT_A}`, date: '2026-06-10', unitsUncertainFrom: null },
          { accountKey: `12-600-${ACCOUNT_B}`, date: '2026-06-12', unitsUncertainFrom: null },
        ],
        ratioReadCleanly: true,
      },
    ]);
  });

  it('rejects a split whose accounts disagree on the ratio', () => {
    const detection = detectSecuritySplitEvents([
      buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
      buy('2026-01-05', 10, { account_number: ACCOUNT_B }),
      splitIn('2026-06-10', 10, { account_number: ACCOUNT_A }),
      splitIn('2026-06-10', 20, { account_number: ACCOUNT_B }),
    ]);

    expect(detection.splits).toEqual([]);
    expect(detection.rejected.map(rejected => rejected.reason)).toEqual(['RATIOS_DISAGREE']);
  });

  it('a transfer out at price 0 is not a split', () => {
    // what a reverse split would look like, but a cancellation or a merger remnant does too
    expect(detectSecuritySplits([buy('2026-01-05', 100), splitOut('2026-06-10', 90)])).toEqual([]);
    expect(detectSecuritySplits([buy('2026-01-05', 100), splitOut('2026-06-10', 100)])).toEqual(
      [],
    );
  });

  describe('the pairing window with a transfer out of another account', () => {
    const withTransferIn = (inDate: TimelessDateString) =>
      detectSecuritySplits([
        buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
        buy('2026-01-05', 10, { account_number: ACCOUNT_B }),
        execution({
          trade_date: '2026-06-01',
          trade_type: TRANSFER_OUT,
          transaction_type: TRANSFERS,
          nv: '10',
          account_number: ACCOUNT_B,
        }),
        splitIn(inDate, 10, { account_number: ACCOUNT_A }),
      ]);

    it('pairs a transfer in up to 10 days after the transfer out', () => {
      expect(withTransferIn('2026-06-01')).toEqual([]);
      expect(withTransferIn('2026-06-11')).toEqual([]);
    });

    it('does not pair one 11 days after, or one before the transfer out', () => {
      expect(withTransferIn('2026-06-12').map(split => split.ratio)).toEqual([2]);
      expect(withTransferIn('2026-05-30').map(split => split.ratio)).toEqual([2]);
    });
  });

  it('merges a booking 12 days after another account booked the split', () => {
    const splits = detectSecuritySplits([
      buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
      buy('2026-01-05', 20, { account_number: ACCOUNT_B }),
      splitIn('2026-06-10', 10, { account_number: ACCOUNT_A }),
      splitIn('2026-06-22', 20, { account_number: ACCOUNT_B }),
    ]);

    expect(splits).toHaveLength(1);
    expect(splits[0]).toMatchObject({ date: '2026-06-10', ratio: 2 });
    expect(splits[0].bookings.map(booking => booking.date)).toEqual(['2026-06-10', '2026-06-22']);
  });

  it('anchors the merge window on the latest booking so far', () => {
    const ACCOUNT_C = 333333;
    const bookings = (thirdDate: TimelessDateString) =>
      detectSecuritySplits([
        buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
        buy('2026-01-05', 10, { account_number: ACCOUNT_B }),
        buy('2026-01-05', 10, { account_number: ACCOUNT_C }),
        splitIn('2026-06-01', 10, { account_number: ACCOUNT_A }),
        splitIn('2026-06-25', 10, { account_number: ACCOUNT_B }),
        splitIn(thirdDate, 10, { account_number: ACCOUNT_C }),
      ]);

    // 48 days after the first booking, but 23 after the second: one split
    expect(bookings('2026-07-18')).toHaveLength(1);
    // 31 days after the latest: a split of its own
    expect(bookings('2026-07-26').map(split => split.date)).toEqual(['2026-06-01', '2026-07-26']);
  });

  it('reads the ratio off the holding at the booking: a sale after the split skews it', () => {
    // a 2-for-1 split took effect, 5 units were sold, then the bank booked the 10 new units
    const splits = detectSecuritySplits([
      buy('2026-01-05', 10),
      sell('2026-06-08', 5),
      splitIn('2026-06-10', 10),
    ]);

    expect(splits.map(split => split.ratio)).toEqual([3]);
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

describe('planSplitAdjustments and adjustStoredPrice', () => {
  /** The tests read dates and instants in UTC, so they do not depend on the tenant's zone */
  const ZONE = 'UTC';

  const split = (
    date: TimelessDateString,
    ratio: number,
    bookings: { accountKey: string; date: TimelessDateString; unitsUncertainFrom?: TimelessDateString }[] = [
      { accountKey: 'account-a', date },
    ],
  ): SecuritySplit => ({
    securityKey: KEY,
    date,
    ratio,
    executionIds: bookings.map(booking => `split-${booking.accountKey}-${booking.date}`),
    bookings: bookings.map(booking => ({ unitsUncertainFrom: null, ...booking })),
    ratioReadCleanly: bookings.some(booking => booking.unitsUncertainFrom == null),
  });

  const restatement = (
    id: string,
    firstDetectedAt: string,
    impliedRatio: number | null,
    lastChangedDate: TimelessDateString | null,
    appliedAt: string | null = null,
  ): PriceRestatement => ({
    id,
    securityKey: KEY,
    firstDetectedAt: new Date(firstDetectedAt),
    lastChangedDate,
    impliedRatio,
    appliedAt: appliedAt ? new Date(appliedAt) : null,
  });

  const plan = (
    splits: SecuritySplit[],
    restatements: PriceRestatement[],
    latestHistoryWrittenAt: string | null,
  ) =>
    planSplitAdjustments({
      securityKey: KEY,
      splits,
      restatements,
      latestHistoryWrittenAt: latestHistoryWrittenAt ? new Date(latestHistoryWrittenAt) : null,
      timeZone: ZONE,
    });

  /** A stored HISTORY price; written early in the year unless the test says otherwise */
  const history = (
    date: TimelessDateString,
    basisRestatementId: string | null = null,
    fetchedAt = '2026-01-01T00:00:00Z',
  ): AdjustablePrice => ({
    securityKey: KEY,
    date,
    source: 'HISTORY',
    fetchedAt: new Date(fetchedAt),
    basisRestatementId,
  });

  const factorOf = (keyPlan: KeySplitAdjustments, price: AdjustablePrice) =>
    adjustStoredPrice(keyPlan, price).splitFactor;

  /** A 2-for-1 split booked on 10/06, effective a few days earlier: prices up to 04/06 changed */
  const SPLIT = split('2026-06-10', 2);
  const REWRITE = restatement('r1', '2026-06-12T00:00:00Z', 0.5, '2026-06-04');
  /** A scrape after the booking */
  const LATER_SCRAPE = '2026-06-20T00:00:00Z';

  it('approved: multiplies the prices written under the restatement', () => {
    const keyPlan = plan([SPLIT], [REWRITE], LATER_SCRAPE);

    expect(keyPlan.splits[0].restatement?.id).toBe('r1');
    expect(adjustStoredPrice(keyPlan, history('2026-05-01', 'r1'))).toEqual({
      splitFactor: 2,
      confirmed: true,
    });
  });

  it('skipped: keeps the old real prices, multiplies what is post-split or written since', () => {
    const keyPlan = plan([SPLIT], [REWRITE], LATER_SCRAPE);

    // stored before the bank rewrote the history, and kept: the real price
    expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
      splitFactor: 1,
      confirmed: true,
    });
    // dated after the last changed date: a post-split price whenever it was written
    expect(factorOf(keyPlan, history('2026-06-06'))).toBe(2);
    // written once the rewrite was known
    expect(factorOf(keyPlan, history('2026-03-01', 'r1'))).toBe(2);
  });

  it('never multiplies a price for the booking date or later', () => {
    const keyPlan = plan([SPLIT], [REWRITE], LATER_SCRAPE);

    expect(factorOf(keyPlan, history('2026-06-10', 'r1'))).toBe(1);
    expect(factorOf(keyPlan, history('2026-06-11', 'r1'))).toBe(1);
  });

  it('a skipped split, then a second one of the same ratio: each matches its own record', () => {
    const first = split('2026-03-10', 2);
    const second = split('2026-09-10', 2);
    const skipped = restatement('r1', '2026-03-12T00:00:00Z', 0.5, '2026-03-04');
    const approved = restatement('r2', '2026-09-12T00:00:00Z', 0.5, '2026-09-04');
    const keyPlan = plan([first, second], [skipped, approved], '2026-09-20T00:00:00Z');

    expect(keyPlan.splits.map(adjustment => adjustment.restatement?.id)).toEqual(['r1', 'r2']);
    // kept through both: real
    expect(factorOf(keyPlan, history('2026-01-05'))).toBe(1);
    // written again when the second was approved: on the basis of both
    expect(factorOf(keyPlan, history('2026-01-05', 'r2'))).toBe(4);
    // after the first split, written while the first was open
    expect(factorOf(keyPlan, history('2026-05-01', 'r1'))).toBe(1);
    expect(factorOf(keyPlan, history('2026-05-01', 'r2'))).toBe(2);
    // between the first split taking effect and its booking: post-split for the first only
    expect(factorOf(keyPlan, history('2026-03-07'))).toBe(2);
  });

  it('one restatement can span two splits, by the product of their ratios', () => {
    const first = split('2026-03-10', 2);
    const second = split('2026-05-10', 3);
    const spanning = restatement('r1', '2026-06-01T00:00:00Z', 1 / 6, '2026-03-04');
    const keyPlan = plan([first, second], [spanning], LATER_SCRAPE);

    expect(keyPlan.splits.map(adjustment => adjustment.restatement?.id)).toEqual(['r1', 'r1']);
    // when the second split took effect is not known: only the first of the run gets a day
    expect(keyPlan.splits.map(adjustment => adjustment.effectiveDate)).toEqual(['2026-03-05', null]);
    expect(factorOf(keyPlan, history('2026-01-05', 'r1'))).toBe(6);
    expect(factorOf(keyPlan, history('2026-01-05'))).toBe(1);
    expect(factorOf(keyPlan, history('2026-04-01'))).toBe(3);
  });

  it('matches across a long gap between scrapes: there is no time window', () => {
    const late = restatement('r1', '2026-11-20T00:00:00Z', 0.5, '2026-06-04');
    const keyPlan = plan([SPLIT], [late], '2026-11-20T00:00:00Z');

    expect(keyPlan.splits[0].restatement?.id).toBe('r1');
    expect(factorOf(keyPlan, history('2026-05-01', 'r1'))).toBe(2);
  });

  it('a first fetch between the split taking effect and its booking, then a scrape after it', () => {
    const keyPlan = plan([SPLIT], [], LATER_SCRAPE);

    expect(keyPlan.splits[0]).toMatchObject({ restatement: null, confirmed: true });
    expect(adjustStoredPrice(keyPlan, history('2026-06-06'))).toEqual({
      splitFactor: 2,
      confirmed: true,
    });
    expect(factorOf(keyPlan, history('2026-05-01'))).toBe(2);
  });

  it('confirms a split once a price is written from the start of its booking day', () => {
    expect(plan([SPLIT], [], '2026-06-10T00:00:00Z').splits[0].confirmed).toBe(true);
    expect(plan([SPLIT], [], '2026-06-09T23:59:59Z').splits[0].confirmed).toBe(false);
  });

  it('no scrape since the booking: leaves the price unmultiplied and unconfirmed', () => {
    const keyPlan = plan([SPLIT], [], '2026-06-08T00:00:00Z');

    expect(keyPlan.splits[0]).toMatchObject({ restatement: null, confirmed: false });
    expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
      splitFactor: 1,
      confirmed: false,
    });
    // the split does not apply to a price from its booking on
    expect(adjustStoredPrice(keyPlan, history('2026-06-12'))).toEqual({
      splitFactor: 1,
      confirmed: true,
    });
    expect(plan([SPLIT], [], null).splits[0].confirmed).toBe(false);
  });

  it('ignores a one-off correction that matches no split', () => {
    const correction = restatement('fix', '2026-06-12T00:00:00Z', 0.97, '2026-06-04');
    const keyPlan = plan([SPLIT], [correction], LATER_SCRAPE);

    expect(keyPlan.splits[0]).toMatchObject({ restatement: null, confirmed: true });
    // the split is confirmed by the later scrape; a price written under no restatement, or under
    // the correction since the booking, is adjusted
    expect(factorOf(keyPlan, history('2026-05-01'))).toBe(2);
    expect(factorOf(keyPlan, history('2026-05-01', 'fix', '2026-06-12T00:00:00Z'))).toBe(2);
  });

  it('an unmatched split: a price written under some restatement before the booking is real', () => {
    const correction = restatement('fix', '2026-03-12T00:00:00Z', 0.97, '2026-03-04');
    const keyPlan = plan([SPLIT], [correction], LATER_SCRAPE);

    expect(keyPlan.splits[0]).toMatchObject({ restatement: null, confirmed: true });
    expect(adjustStoredPrice(keyPlan, history('2026-05-01', 'fix', '2026-06-09T12:00:00Z'))).toEqual({
      splitFactor: 1,
      confirmed: true,
    });
    // written on the booking date or after, it is on the adjusted basis
    expect(factorOf(keyPlan, history('2026-05-01', 'fix', '2026-06-10T00:00:00Z'))).toBe(2);
  });

  it('matches a ratio within 2%, not beyond', () => {
    const matchOf = (impliedRatio: number | null) =>
      plan([SPLIT], [restatement('r1', '2026-06-12T00:00:00Z', impliedRatio, '2026-06-04')], null)
        .splits[0].restatement;

    expect(matchOf(0.509)).not.toBeNull();
    expect(matchOf(0.511)).toBeNull();
    expect(matchOf(null)).toBeNull();
  });

  describe.each([
    ['open', null],
    ['applied', '2026-06-25T00:00:00Z'],
  ])('a rewrite after the booking, %s', (_state, appliedAt) => {
    const OLDER = restatement('r0', '2026-02-01T00:00:00Z', 0.97, '2026-01-20');
    const LATE = restatement('r1', '2026-06-20T00:00:00Z', 0.5, '2026-06-12', appliedAt);
    const keyPlan = plan([SPLIT], [OLDER, LATE], LATER_SCRAPE);

    it('leaves the split unconfirmed, even after a later scrape', () => {
      expect(keyPlan.splits[0]).toMatchObject({
        restatement: null,
        lateRewrite: { id: 'r1' },
        confirmed: false,
      });
    });

    it('settles the rows written under it', () => {
      expect(adjustStoredPrice(keyPlan, history('2026-05-01', 'r1', LATER_SCRAPE))).toEqual({
        splitFactor: 2,
        confirmed: true,
      });
    });

    it('leaves any other row unmultiplied and unconfirmed', () => {
      for (const tag of [null, 'r0']) {
        expect(adjustStoredPrice(keyPlan, history('2026-05-01', tag, LATER_SCRAPE))).toEqual({
          splitFactor: 1,
          confirmed: false,
        });
      }
    });
  });

  it('a last changed date on the booking date itself is late too', () => {
    const onBooking = restatement('r1', '2026-06-20T00:00:00Z', 0.5, '2026-06-10');
    expect(plan([SPLIT], [onBooking], LATER_SCRAPE).splits[0]).toMatchObject({
      lateRewrite: { id: 'r1' },
      confirmed: false,
    });
  });

  it('a late rewrite of two splits in one gap matches by the product of their ratios', () => {
    const first = split('2026-03-10', 2);
    const second = split('2026-05-10', 3);
    const late = restatement('r1', '2026-06-01T00:00:00Z', 1 / 6, '2026-05-12');
    const keyPlan = plan([first, second], [late], LATER_SCRAPE);

    expect(keyPlan.splits.map(adjustment => adjustment.lateRewrite?.id)).toEqual(['r1', 'r1']);
    expect(adjustStoredPrice(keyPlan, history('2026-01-05', 'r1'))).toEqual({
      splitFactor: 6,
      confirmed: true,
    });
    expect(adjustStoredPrice(keyPlan, history('2026-01-05'))).toEqual({
      splitFactor: 1,
      confirmed: false,
    });
  });

  it('a split the bank did not rewrite blocks the run, and the restatement contradicts it', () => {
    const notRewritten = split('2026-03-10', 2);
    const rewritten = split('2026-05-10', 3);
    const thirds = restatement('r1', '2026-06-01T00:00:00Z', 1 / 3, '2026-03-04');
    const keyPlan = plan([notRewritten, rewritten], [thirds], LATER_SCRAPE);

    expect(keyPlan.splits.map(adjustment => adjustment.restatement)).toEqual([null, null]);
    expect(keyPlan.splits.map(adjustment => adjustment.conflictingRestatement?.id)).toEqual([
      'r1',
      undefined,
    ]);
    // the scrape after the second booking saw a split-like rewrite that fits no split: it does not
    // confirm the second split either
    expect(keyPlan.splits.map(adjustment => adjustment.confirmed)).toEqual([false, false]);
  });

  it('a split-like rewrite detected before the booking leaves the later scrape to confirm it', () => {
    const notRewritten = split('2026-03-10', 2);
    const rewritten = split('2026-05-10', 3);
    // detected on 2026-04-01, before the second booking
    const thirds = restatement('r1', '2026-04-01T00:00:00Z', 1 / 3, '2026-03-04');
    const keyPlan = plan([notRewritten, rewritten], [thirds], LATER_SCRAPE);

    expect(keyPlan.splits.map(adjustment => adjustment.confirmed)).toEqual([false, true]);
  });

  it('distrusts a split whose ratio the rewrite contradicts', () => {
    // read as 3 for 1 off the executions (a sale before the booking), rewritten as 2 for 1
    const skewed = split('2026-06-10', 3);
    const keyPlan = plan([skewed], [REWRITE], LATER_SCRAPE);

    expect(keyPlan.splits[0]).toMatchObject({
      restatement: null,
      conflictingRestatement: { id: 'r1' },
      confirmed: false,
    });
    for (const tag of [null, 'r1']) {
      expect(adjustStoredPrice(keyPlan, history('2026-05-01', tag))).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
    }
  });

  it('matches a run of three splits', () => {
    const splits = [split('2026-02-10', 2), split('2026-03-10', 2), split('2026-04-10', 3)];
    const keyPlan = plan(
      splits,
      [restatement('r1', '2026-05-01T00:00:00Z', 1 / 12, '2026-02-04')],
      LATER_SCRAPE,
    );

    expect(keyPlan.splits.map(adjustment => adjustment.restatement?.id)).toEqual(['r1', 'r1', 'r1']);
    expect(factorOf(keyPlan, history('2026-01-05', 'r1'))).toBe(12);
  });

  it('an approved restatement, then a split no restatement recorded', () => {
    const first = split('2026-03-10', 2);
    const second = split('2026-09-10', 2);
    const approved = restatement('r1', '2026-03-12T00:00:00Z', 0.5, '2026-03-04', '2026-03-13T00:00:00Z');
    const keyPlan = plan([first, second], [approved], '2026-09-20T00:00:00Z');

    expect(keyPlan.splits.map(adjustment => [adjustment.restatement?.id, adjustment.confirmed])).toEqual([
      ['r1', true],
      [undefined, true],
    ]);
    // written under r1 before the second booking: adjusted for the first split only
    expect(factorOf(keyPlan, history('2026-01-05', 'r1', '2026-03-13T00:00:00Z'))).toBe(2);
    // confirmed unchanged by an upload after the second booking: adjusted for both
    expect(factorOf(keyPlan, history('2026-01-05', 'r1', '2026-09-15T00:00:00Z'))).toBe(4);
  });

  it('a restatement with no last changed date matches the earliest split, by its tags only', () => {
    const undated = restatement('r1', '2026-06-12T00:00:00Z', 0.5, null);
    const keyPlan = plan([SPLIT], [undated], LATER_SCRAPE);

    expect(keyPlan.splits[0].restatement?.id).toBe('r1');
    expect(factorOf(keyPlan, history('2026-06-06', 'r1'))).toBe(2);
    expect(factorOf(keyPlan, history('2026-06-06'))).toBe(1);
  });

  it('takes restatements in detection order, then id, whatever order they come in', () => {
    const first = split('2026-03-10', 2);
    const second = split('2026-09-10', 2);
    const r1 = restatement('r1', '2026-03-12T00:00:00Z', 0.5, null);
    const r2 = restatement('r2', '2026-09-12T00:00:00Z', 0.5, null);

    expect(
      plan([first, second], [r2, r1], LATER_SCRAPE).splits.map(adjustment => adjustment.restatement?.id),
    ).toEqual(['r1', 'r2']);

    // detected after both bookings, so either could be the rewrite of either split
    const sameInstant = '2026-09-12T00:00:00Z';
    const b = restatement('b', sameInstant, 0.5, null);
    const a = restatement('a', sameInstant, 0.5, null);
    const keyPlan = plan([first, second], [b, a], LATER_SCRAPE);
    expect(keyPlan.splits.map(adjustment => adjustment.restatement?.id)).toEqual(['a', 'b']);
    expect([...keyPlan.restatementOrder]).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
  });

  it('a row tagged with a restatement it does not know is on no known basis', () => {
    const matchedPlan = plan([SPLIT], [REWRITE], LATER_SCRAPE);
    expect(adjustStoredPrice(matchedPlan, history('2026-05-01', 'unknown'))).toEqual({
      splitFactor: 1,
      confirmed: true,
    });

    const latePlan = plan(
      [SPLIT],
      [restatement('r1', '2026-06-20T00:00:00Z', 0.5, '2026-06-12')],
      LATER_SCRAPE,
    );
    expect(adjustStoredPrice(latePlan, history('2026-05-01', 'unknown'))).toEqual({
      splitFactor: 1,
      confirmed: false,
    });
  });

  it('takes a last known price from before the split took effect as is, whatever its tag', () => {
    const unconfirmed = plan([SPLIT], [], '2026-06-08T00:00:00Z');
    const lastKnown: AdjustablePrice = { ...history('2026-05-01', 'r1'), source: 'LAST_KNOWN' };

    expect(adjustStoredPrice(plan([SPLIT], [REWRITE], LATER_SCRAPE), lastKnown)).toEqual({
      splitFactor: 1,
      confirmed: true,
    });
    expect(adjustStoredPrice(unconfirmed, lastKnown)).toEqual({ splitFactor: 1, confirmed: true });
  });

  describe('a late rewrite first detected just before a later split of the same ratio', () => {
    const EARLIER = split('2026-03-10', 2);
    const LATER = split('2026-09-10', 2);
    // the bank rewrote for the earlier split after its booking; after a gap in scraping, the
    // rewrite is first seen in the 14 days before the later booking
    const LATE_FOR_EARLIER = restatement('r1', '2026-09-01T00:00:00Z', 0.5, '2026-03-12');
    const OWN_OF_LATER = restatement('r2', '2026-09-15T00:00:00Z', 0.5, '2026-09-04');
    const SCRAPED = '2026-09-20T00:00:00Z';
    /** A close between the two splits, written by the scrape that detected r1 */
    const between = (basisRestatementId: string | null) =>
      history('2026-07-01', basisRestatementId, '2026-09-01T00:00:00Z');
    const summary = (keyPlan: KeySplitAdjustments) =>
      keyPlan.splits.map(adjustment => ({
        restatement: adjustment.restatement?.id ?? null,
        lateRewrite: adjustment.lateRewrite?.id ?? null,
        conflictingRestatement: adjustment.conflictingRestatement?.id ?? null,
        confirmed: adjustment.confirmed,
      }));

    it('is given to neither split, and leaves both unconfirmed', () => {
      const keyPlan = plan([EARLIER, LATER], [LATE_FOR_EARLIER], SCRAPED);

      expect(summary(keyPlan)).toEqual([
        { restatement: null, lateRewrite: null, conflictingRestatement: 'r1', confirmed: false },
        { restatement: null, lateRewrite: null, conflictingRestatement: 'r1', confirmed: false },
      ]);
      expect(keyPlan.unexplainedRestatements.map(({ id }) => id)).toEqual(['r1']);
      for (const tag of [null, 'r1']) {
        // not multiplied across the later split, and valued after it not taken as confirmed
        expect(adjustStoredPrice(keyPlan, between(tag))).toEqual({
          splitFactor: 1,
          confirmed: false,
        });
        expect(adjustPriceForHolding(keyPlan, between(tag), '2026-09-20')).toMatchObject({
          confirmed: false,
        });
      }
    });

    it("is the earlier split's late rewrite once the later split's own rewrite arrives", () => {
      const keyPlan = plan([EARLIER, LATER], [LATE_FOR_EARLIER, OWN_OF_LATER], SCRAPED);

      expect(summary(keyPlan)).toEqual([
        { restatement: null, lateRewrite: 'r1', conflictingRestatement: null, confirmed: false },
        { restatement: 'r2', lateRewrite: null, conflictingRestatement: null, confirmed: true },
      ]);
      for (const tag of [null, 'r1']) {
        expect(adjustStoredPrice(keyPlan, between(tag))).toEqual({
          splitFactor: 1,
          confirmed: true,
        });
        expect(adjustPriceForHolding(keyPlan, between(tag), '2026-09-20')).toEqual({
          splitFactor: 0.5,
          confirmed: true,
        });
      }
    });

    it("a later split's own rewrite still matches when the earlier split was never restated", () => {
      const keyPlan = plan([EARLIER, LATER], [OWN_OF_LATER], SCRAPED);

      expect(summary(keyPlan)).toEqual([
        { restatement: null, lateRewrite: null, conflictingRestatement: null, confirmed: true },
        { restatement: 'r2', lateRewrite: null, conflictingRestatement: null, confirmed: true },
      ]);
    });

    it('each split still matches its own rewrite', () => {
      const ownOfEarlier = restatement('r0', '2026-03-05T00:00:00Z', 0.5, '2026-03-04');
      const keyPlan = plan([EARLIER, LATER], [ownOfEarlier, OWN_OF_LATER], SCRAPED);

      expect(summary(keyPlan)).toEqual([
        { restatement: 'r0', lateRewrite: null, conflictingRestatement: null, confirmed: true },
        { restatement: 'r2', lateRewrite: null, conflictingRestatement: null, confirmed: true },
      ]);
      expect(adjustPriceForHolding(keyPlan, between(null), '2026-09-20')).toEqual({
        splitFactor: 0.5,
        confirmed: true,
      });
    });
  });

  it('a late rewrite is anchored at the latest split it covers, not an old one before it', () => {
    // an old 4-for-1 split, rewritten and confirmed long ago, then a 2-for-1 one the bank rewrote
    // only after booking it
    const old = split('2020-06-10', 4);
    const late = restatement('r1', '2026-06-20T00:00:00Z', 0.5, '2026-06-12');
    const keyPlan = plan([old, SPLIT], [late], LATER_SCRAPE);

    expect(
      keyPlan.splits.map(adjustment => [adjustment.lateRewrite?.id, adjustment.confirmed]),
    ).toEqual([
      [undefined, true],
      ['r1', false],
    ]);
    // kept from before the rewrite: not known to be on either basis
    expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
      splitFactor: 1,
      confirmed: false,
    });
    expect(adjustStoredPrice(keyPlan, history('2026-05-01', 'r1', LATER_SCRAPE))).toEqual({
      splitFactor: 2,
      confirmed: true,
    });
    expect(adjustStoredPrice(keyPlan, history('2019-05-01', 'r1', LATER_SCRAPE))).toEqual({
      splitFactor: 8,
      confirmed: true,
    });
  });

  describe('a restatement detected long before a split is not its rewrite', () => {
    /** A rewrite in 2024 by half, a year before any split */
    const CORRECTION = restatement('r0', '2024-03-01T00:00:00Z', 0.5, '2024-02-28');
    const SCRAPE_2025 = '2025-06-20T00:00:00Z';

    it('does not match a 2-for-1 split a year later: its own rewrite does', () => {
      const split2025 = split('2025-06-10', 2);
      const own = restatement('r1', '2025-06-12T00:00:00Z', 0.5, '2025-06-04');
      const keyPlan = plan([split2025], [CORRECTION, own], SCRAPE_2025);

      expect(keyPlan.splits[0]).toMatchObject({ restatement: { id: 'r1' }, confirmed: true });
      expect(factorOf(keyPlan, history('2025-05-01', 'r1'))).toBe(2);
      expect(adjustStoredPrice(keyPlan, history('2025-05-01', 'r0'))).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
    });

    it('does not contradict a 3-for-1 split a year later', () => {
      const split2025 = split('2025-06-10', 3);
      const keyPlan = plan([split2025], [CORRECTION], SCRAPE_2025);

      expect(keyPlan.splits[0]).toMatchObject({
        restatement: null,
        conflictingRestatement: null,
        confirmed: true,
      });
      expect(adjustStoredPrice(keyPlan, history('2025-05-01'))).toEqual({
        splitFactor: 3,
        confirmed: true,
      });
    });

    it('still leaves the prices it rewrote unconfirmed: it matched nothing', () => {
      const keyPlan = plan([split('2025-06-10', 3)], [CORRECTION], SCRAPE_2025);

      expect(adjustStoredPrice(keyPlan, history('2024-01-05'))).toEqual({
        splitFactor: 3,
        confirmed: false,
      });
    });

    it('a restatement detected 14 days before the booking can still be its rewrite', () => {
      const early = (detectedAt: string) =>
        plan([SPLIT], [restatement('r1', detectedAt, 0.5, '2026-05-20')], LATER_SCRAPE).splits[0]
          .restatement?.id;

      expect(early('2026-05-27T00:00:00Z')).toBe('r1');
      expect(early('2026-05-26T23:59:59Z')).toBeUndefined();
    });
  });

  describe('a rewrite that matches no split and is not a correction', () => {
    /** A 3-for-2 split: split detection reads none, the bank rewrites prices by 2/3 */
    const THREE_FOR_TWO = restatement('r1', '2026-06-12T00:00:00Z', 2 / 3, '2026-06-04');

    it('leaves the HISTORY prices it changed unconfirmed, whatever their tag', () => {
      const keyPlan = plan([], [THREE_FOR_TWO], LATER_SCRAPE);

      expect(keyPlan.unexplainedRestatements.map(({ id }) => id)).toEqual(['r1']);
      for (const tag of [null, 'r1']) {
        expect(adjustStoredPrice(keyPlan, history('2026-06-04', tag))).toEqual({
          splitFactor: 1,
          confirmed: false,
        });
      }
      // after its last changed date, or a last known price: settled
      expect(adjustStoredPrice(keyPlan, history('2026-06-05'))).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
      const lastKnown: AdjustablePrice = { ...history('2026-05-01'), source: 'LAST_KNOWN' };
      expect(adjustStoredPrice(keyPlan, lastKnown)).toEqual({ splitFactor: 1, confirmed: true });
    });

    it('a correction within 10% plays no part', () => {
      for (const impliedRatio of [0.92, 1.08]) {
        const correction = restatement('fix', '2026-06-12T00:00:00Z', impliedRatio, '2026-06-04');
        const keyPlan = plan([], [correction], LATER_SCRAPE);

        expect(keyPlan.unexplainedRestatements).toEqual([]);
        expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
          splitFactor: 1,
          confirmed: true,
        });
      }
    });
  });

  it('a last known price in the booking lag is post-split: times the ratio until the booking', () => {
    const keyPlan = plan([SPLIT], [REWRITE], LATER_SCRAPE);
    const lastKnown = (date: TimelessDateString): AdjustablePrice => ({
      ...history(date),
      source: 'LAST_KNOWN',
    });

    // the split took effect the day after the last changed date
    expect(keyPlan.splits[0].effectiveDate).toBe('2026-06-05');
    // on its own date the account still held the units from before the split
    for (const date of ['2026-06-05', '2026-06-06'] as const) {
      expect(adjustStoredPrice(keyPlan, lastKnown(date))).toEqual({
        splitFactor: 2,
        confirmed: true,
      });
    }
    // valued after the booking, as is
    expect(adjustPriceForHolding(keyPlan, lastKnown('2026-06-06'), '2026-06-30')).toEqual({
      splitFactor: 1,
      confirmed: true,
    });
    // on or before the last changed date: from before the split
    expect(adjustPriceForHolding(keyPlan, lastKnown('2026-06-04'), '2026-06-30')).toEqual({
      splitFactor: 0.5,
      confirmed: true,
    });
    // with a late rewrite, it is not known when the split took effect: in the 14 days before the
    // booking, on no known basis; earlier, from before it
    const latePlan = plan(
      [SPLIT],
      [restatement('r1', '2026-06-20T00:00:00Z', 0.5, '2026-06-12')],
      LATER_SCRAPE,
    );
    expect(latePlan.splits[0].effectiveDate).toBeNull();
    expect(adjustPriceForHolding(latePlan, lastKnown('2026-06-06'), '2026-06-30')).toEqual({
      splitFactor: 1,
      confirmed: false,
    });
    expect(adjustPriceForHolding(latePlan, lastKnown('2026-05-27'), '2026-06-30')).toEqual({
      splitFactor: 1,
      confirmed: false,
    });
    expect(adjustPriceForHolding(latePlan, lastKnown('2026-05-26'), '2026-06-30')).toEqual({
      splitFactor: 0.5,
      confirmed: true,
    });
  });

  it('a last known price with no scrape since the booking: the 14 days before it are unknown', () => {
    const keyPlan = plan([SPLIT], [], null);
    const lastKnown = (date: TimelessDateString): AdjustablePrice => ({
      ...history(date),
      source: 'LAST_KNOWN',
    });

    expect(adjustStoredPrice(keyPlan, lastKnown('2026-06-01'))).toEqual({
      splitFactor: 1,
      confirmed: false,
    });
    expect(adjustStoredPrice(keyPlan, lastKnown('2026-05-20'))).toEqual({
      splitFactor: 1,
      confirmed: true,
    });
  });

  it('an applied 2-for-1 rewrite, then an open 3-for-1 one: each tag on its own basis', () => {
    const first = split('2026-03-10', 2);
    const second = split('2026-06-10', 3);
    const applied = restatement('r1', '2026-03-12T00:00:00Z', 0.5, '2026-03-04', '2026-03-13T00:00:00Z');
    const open = restatement('r2', '2026-06-12T00:00:00Z', 1 / 3, '2026-06-04');
    const keyPlan = plan([first, second], [applied, open], LATER_SCRAPE);

    expect(keyPlan.splits.map(adjustment => adjustment.restatement?.id)).toEqual(['r1', 'r2']);
    const factorsOn = (date: TimelessDateString) =>
      [null, 'r1', 'r2'].map(tag => adjustStoredPrice(keyPlan, history(date, tag)));
    // before both splits
    expect(factorsOn('2026-02-01')).toEqual([
      { splitFactor: 1, confirmed: true },
      { splitFactor: 2, confirmed: true },
      { splitFactor: 6, confirmed: true },
    ]);
    // between them
    expect(factorsOn('2026-04-01')).toEqual([
      { splitFactor: 1, confirmed: true },
      { splitFactor: 1, confirmed: true },
      { splitFactor: 3, confirmed: true },
    ]);
  });

  describe('adjustPriceForHolding', () => {
    it('a price from between the split taking effect and its booking, valued after the booking', () => {
      const gap = history('2026-06-07', null, '2026-06-08T00:00:00Z');

      const matched = plan([SPLIT], [REWRITE], LATER_SCRAPE);
      expect(adjustPriceForHolding(matched, gap, '2026-06-30')).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
      // on its own date the account still held the units from before the split
      expect(adjustStoredPrice(matched, gap)).toEqual({ splitFactor: 2, confirmed: true });

      // no restatement, confirmed by a scrape after the booking: the same
      const confirmedByScrape = plan([SPLIT], [], LATER_SCRAPE);
      expect(adjustPriceForHolding(confirmedByScrape, gap, '2026-06-30')).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
    });

    /** Account A books the split on 10/06, account B on 12/06 */
    const TWO_BOOKINGS = split('2026-06-10', 2, [
      { accountKey: 'account-a', date: '2026-06-10' },
      { accountKey: 'account-b', date: '2026-06-12' },
    ]);
    const BETWEEN = history('2026-06-11');

    it('counts a split from the account own booking', () => {
      const keyPlan = plan([TWO_BOOKINGS], [REWRITE], LATER_SCRAPE);

      expect(adjustStoredPrice(keyPlan, BETWEEN)).toEqual({ splitFactor: 1, confirmed: true });
      expect(adjustPriceForHolding(keyPlan, BETWEEN, '2026-06-11', 'account-a')).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
      expect(adjustPriceForHolding(keyPlan, BETWEEN, '2026-06-11', 'account-b')).toEqual({
        splitFactor: 2,
        confirmed: true,
      });
    });

    it('once the account booked the split, a price from between the bookings is as stored', () => {
      const keyPlan = plan([TWO_BOOKINGS], [REWRITE], LATER_SCRAPE);

      expect(adjustPriceForHolding(keyPlan, BETWEEN, '2026-06-30', 'account-b').splitFactor).toBe(1);
    });

    it('before the earliest booking, is the same for every account', () => {
      const keyPlan = plan([TWO_BOOKINGS], [REWRITE], LATER_SCRAPE);
      const before = history('2026-05-01', 'r1');

      expect(adjustPriceForHolding(keyPlan, before, '2026-05-01', 'account-a').splitFactor).toBe(2);
      expect(adjustPriceForHolding(keyPlan, before, '2026-05-01', 'account-b').splitFactor).toBe(2);
    });

    it('a price between the bookings is post-split, even while the rewrite is not settled', () => {
      const keyPlan = plan([TWO_BOOKINGS], [], null);

      expect(adjustPriceForHolding(keyPlan, BETWEEN, '2026-06-11', 'account-b')).toEqual({
        splitFactor: 2,
        confirmed: true,
      });
      expect(
        adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-05-01', 'account-b'),
      ).toEqual({ splitFactor: 1, confirmed: false });
    });

    it('an account that booked none of the split counts it from the earliest booking', () => {
      const keyPlan = plan([TWO_BOOKINGS], [REWRITE], LATER_SCRAPE);

      expect(adjustPriceForHolding(keyPlan, BETWEEN, '2026-06-11', 'account-c').splitFactor).toBe(
        1,
      );
    });

    it('a price before the booking, valued after it, with no restatement: by the write date', () => {
      // confirmed by a scrape since the booking
      const keyPlan = plan([TWO_BOOKINGS], [], LATER_SCRAPE);
      // written under no restatement: on the basis after the split, so taken as stored
      expect(
        adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-30', 'account-a'),
      ).toEqual({ splitFactor: 1, confirmed: true });
      // written under some restatement before the booking: real, so divided by the ratio
      expect(
        adjustPriceForHolding(
          keyPlan,
          history('2026-05-01', 'r0', '2026-06-01T00:00:00Z'),
          '2026-06-30',
          'account-a',
        ),
      ).toEqual({ splitFactor: 0.5, confirmed: true });
      // account B has not booked it by 11/06: it still holds the units from before
      expect(
        adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-11', 'account-b'),
      ).toEqual({ splitFactor: 2, confirmed: true });
    });

    it('a price before the booking, valued after it, on an unconfirmed basis', () => {
      // no scrape since the booking: whether the bank rewrote the price is not known
      const keyPlan = plan([TWO_BOOKINGS], [], '2026-06-08T00:00:00Z');
      expect(
        adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-30', 'account-a'),
      ).toEqual({ splitFactor: 1, confirmed: false });
      expect(
        adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-11', 'account-b'),
      ).toEqual({ splitFactor: 1, confirmed: false });
    });

    it('a price older than a split booked by the valuation date: rewritten as is, real divided', () => {
      const keyPlan = plan([TWO_BOOKINGS], [REWRITE], LATER_SCRAPE);

      // written under the rewrite: already in the units after the split
      expect(
        adjustPriceForHolding(keyPlan, history('2026-05-01', 'r1'), '2026-06-30', 'account-a'),
      ).toEqual({ splitFactor: 1, confirmed: true });
      // kept from before the rewrite, or a last known price: real, so in the units before it
      expect(
        adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-30', 'account-a'),
      ).toEqual({ splitFactor: 0.5, confirmed: true });
      expect(
        adjustPriceForHolding(
          keyPlan,
          { ...history('2026-05-01'), source: 'LAST_KNOWN' },
          '2026-06-30',
          'account-a',
        ),
      ).toEqual({ splitFactor: 0.5, confirmed: true });
    });
  });

  describe('units traded between the split taking effect and its booking', () => {
    const ACCOUNT = `12-600-${ACCOUNT_A}`;

    it('reads the ratio off the holding before the trade, and leaves the gap unconfirmed', () => {
      // held 10; 2 bought after the split took effect (post-split units); +10 booked: 2 for 1
      const splits = detectSecuritySplits([
        buy('2026-01-05', 10),
        buy('2026-06-05', 2),
        splitIn('2026-06-10', 10),
      ]);
      expect(splits.map(({ ratio, bookings }) => [ratio, bookings])).toEqual([
        [2, [{ accountKey: ACCOUNT, date: '2026-06-10', unitsUncertainFrom: '2026-06-05' }]],
      ]);

      const keyPlan = plan(splits, [REWRITE], LATER_SCRAPE);
      // from the trade to the booking the units mix both bases
      expect(adjustPriceForHolding(keyPlan, history('2026-06-07'), '2026-06-07', ACCOUNT)).toEqual({
        splitFactor: 2,
        confirmed: false,
      });
      // before the trade, and from the booking on, exact
      expect(
        adjustPriceForHolding(keyPlan, history('2026-06-01', 'r1'), '2026-06-04', ACCOUNT),
      ).toEqual({ splitFactor: 2, confirmed: true });
      expect(adjustPriceForHolding(keyPlan, history('2026-06-07'), '2026-06-30', ACCOUNT)).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
      // the price itself is settled: only a holding is not
      expect(adjustStoredPrice(keyPlan, history('2026-06-07'))).toEqual({
        splitFactor: 2,
        confirmed: true,
      });
    });

    it('rejects the booking when no holding in the window gives a whole multiple', () => {
      const reasons = (executions: SplitExecution[]) => {
        const detection = detectSecuritySplitEvents(executions);
        expect(detection.splits).toEqual([]);
        return detection.rejected.map(rejected => rejected.reason);
      };
      expect(
        reasons([buy('2026-01-05', 10), buy('2026-06-05', 3), splitIn('2026-06-10', 7)]),
      ).toEqual(['NOT_WHOLE_MULTIPLE']);
      // a trade more than 14 days before the booking is not tried
      expect(
        reasons([buy('2026-01-05', 10), buy('2026-05-20', 2), splitIn('2026-06-10', 10)]),
      ).toEqual(['NOT_WHOLE_MULTIPLE']);
    });

    it('takes the earliest trade in the window as where the units start to mix', () => {
      const [detected] = detectSecuritySplits([
        buy('2026-01-05', 10),
        buy('2026-06-03', 2),
        sell('2026-06-06', 2),
        splitIn('2026-06-10', 10),
      ]);
      expect(detected).toMatchObject({ ratio: 2, ratioReadCleanly: false });
      expect(detected.bookings[0].unitsUncertainFrom).toBe('2026-06-03');
    });

    it('a ratio read off a traded holding, with no restatement to confirm it: unresolved', () => {
      // held 10; 5 sold after a 2-for-1 split took effect; +10 booked: read as 3 for 1
      const detection = detectSecuritySplitEvents([
        buy('2026-01-05', 10),
        sell('2026-06-07', 5),
        splitIn('2026-06-10', 10),
      ]);
      expect(detection.splits).toMatchObject([{ ratio: 3, ratioReadCleanly: false }]);

      // scraped since the booking, and the bank restated nothing
      const keyPlan = plan(detection.splits, [], LATER_SCRAPE);
      expect(keyPlan.splits).toEqual([]);
      expect(keyPlan.unresolvedSplits).toMatchObject([
        { date: '2026-06-10', reason: 'RATIO_NOT_CONFIRMED', priceBasisUnknownFrom: null },
      ]);
      expect(adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-30', ACCOUNT)).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
      expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
      // after the booking, on the basis after it
      expect(adjustPriceForHolding(keyPlan, history('2026-06-15'), '2026-06-30', ACCOUNT)).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
    });

    it('an account that did not trade in the window, reading the same ratio, confirms it', () => {
      const detection = detectSecuritySplitEvents([
        buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
        buy('2026-01-05', 10, { account_number: ACCOUNT_B }),
        buy('2026-06-05', 2, { account_number: ACCOUNT_B }),
        splitIn('2026-06-10', 10, { account_number: ACCOUNT_A }),
        splitIn('2026-06-10', 10, { account_number: ACCOUNT_B }),
      ]);
      expect(detection.splits).toMatchObject([{ ratio: 2, ratioReadCleanly: true }]);

      const keyPlan = plan(detection.splits, [], LATER_SCRAPE);
      expect(keyPlan.splits).toMatchObject([{ ratio: 2, confirmed: true }]);
      expect(keyPlan.unresolvedSplits).toEqual([]);
      // the scrape since the booking saw the history rewritten: taken as stored
      expect(adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-30', ACCOUNT)).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
    });
  });

  describe('a split of unknown ratio', () => {
    const ACCOUNT = `12-600-${ACCOUNT_A}`;

    it('accounts reading different ratios: nothing before the booking is confirmed', () => {
      // A and B held 10 each; B sold 5 after a 2-for-1 split took effect; both booked +10
      const detection = detectSecuritySplitEvents([
        buy('2026-01-05', 10, { account_number: ACCOUNT_A }),
        buy('2026-01-05', 10, { account_number: ACCOUNT_B }),
        sell('2026-06-05', 5, { account_number: ACCOUNT_B }),
        splitIn('2026-06-10', 10, { account_number: ACCOUNT_A }),
        splitIn('2026-06-10', 10, { account_number: ACCOUNT_B }),
      ]);
      expect(detection.splits).toEqual([]);
      expect(detection.rejected).toMatchObject([{ date: '2026-06-10', reason: 'RATIOS_DISAGREE' }]);

      const foreign = planSplitAdjustments({
        securityKey: KEY,
        ...detection,
        restatements: [],
        latestHistoryWrittenAt: new Date(LATER_SCRAPE),
        timeZone: ZONE,
      });
      for (const valuationDate of ['2026-06-03', '2026-06-30'] as const) {
        expect(
          adjustPriceForHolding(foreign, history('2026-06-03'), valuationDate, ACCOUNT),
        ).toEqual({ splitFactor: 1, confirmed: false });
      }
      expect(
        adjustPriceForHolding(foreign, history('2026-06-15'), '2026-06-30', ACCOUNT),
      ).toEqual({ splitFactor: 1, confirmed: true });

      // a Tel Aviv price is real: before the 14 days before the booking, from before the split
      const telAviv = planTelAvivSplitAdjustments({ securityKey: KEY, ...detection, closes: [] });
      expect(
        adjustPriceForHolding(telAviv, history('2026-05-20'), '2026-05-20', ACCOUNT),
      ).toEqual({ splitFactor: 1, confirmed: true });
      expect(
        adjustPriceForHolding(telAviv, history('2026-06-03'), '2026-06-03', ACCOUNT),
      ).toEqual({ splitFactor: 1, confirmed: false });
      // valued after the booking, a price from before it is not converted: unconfirmed
      expect(
        adjustPriceForHolding(telAviv, history('2026-05-20'), '2026-06-30', ACCOUNT),
      ).toEqual({ splitFactor: 1, confirmed: false });
    });

    it('a Tel Aviv value while the units mix both bases of an unresolved split is unconfirmed', () => {
      // held 10; 2 bought after the split took effect; +10 booked; no drop in the closes
      const detection = detectSecuritySplitEvents([
        buy('2026-01-05', 10),
        buy('2026-06-05', 2),
        splitIn('2026-06-10', 10),
      ]);
      const keyPlan = planTelAvivSplitAdjustments({ securityKey: KEY, ...detection, closes: [] });
      expect(keyPlan.unresolvedSplits).toMatchObject([
        {
          reason: 'RATIO_NOT_CONFIRMED',
          bookings: [{ accountKey: ACCOUNT, date: '2026-06-10', unitsUncertainFrom: '2026-06-05' }],
        },
      ]);
      const lastKnown: AdjustablePrice = { ...history('2026-05-20'), source: 'LAST_KNOWN' };

      // a price from before the split, and units from before it
      expect(adjustPriceForHolding(keyPlan, lastKnown, '2026-06-04', ACCOUNT)).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
      // 12 units, 2 of them after the split
      expect(adjustPriceForHolding(keyPlan, lastKnown, '2026-06-08', ACCOUNT)).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
    });

    it('a 3-for-2 split: prices before the booking unconfirmed', () => {
      const detection = detectSecuritySplitEvents([buy('2026-01-05', 10), splitIn('2026-06-10', 5)]);
      expect(detection.rejected).toMatchObject([{ reason: 'NOT_WHOLE_MULTIPLE' }]);

      const keyPlan = planSplitAdjustments({
        securityKey: KEY,
        ...detection,
        restatements: [],
        latestHistoryWrittenAt: new Date(LATER_SCRAPE),
        timeZone: ZONE,
      });
      expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
      expect(adjustPriceForHolding(keyPlan, history('2026-05-01'), '2026-06-30', ACCOUNT)).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
    });

    it('a split booked under another key of the security: unknown before its booking', () => {
      // a dual listing: the other key's split says nothing of how this key's prices relate to it
      const otherSplit = { ...SPLIT, securityKey: OTHER_KEY };
      const plans = [
        plan([otherSplit], [], LATER_SCRAPE),
        planTelAvivSplitAdjustments({ securityKey: KEY, splits: [otherSplit], closes: [] }),
        planUnknownSplitAdjustments({ securityKey: KEY, splits: [otherSplit] }),
      ];
      for (const keyPlan of plans) {
        expect(keyPlan.splits).toEqual([]);
        expect(keyPlan.unresolvedSplits).toMatchObject([
          { securityKey: OTHER_KEY, reason: 'OTHER_KEY', priceBasisUnknownFrom: null },
        ]);
        expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
          splitFactor: 1,
          confirmed: false,
        });
        expect(adjustPriceForHolding(keyPlan, history('2026-06-15'), '2026-06-30')).toEqual({
          splitFactor: 1,
          confirmed: true,
        });
      }
    });
  });

  it("a rejected split takes its rewrite: the next split of the same ratio can't match it", () => {
    const rejected: RejectedSplit = {
      securityKey: KEY,
      date: '2026-03-01',
      bookings: [{ accountKey: 'account-a', date: '2026-03-01', unitsUncertainFrom: null }],
      reason: 'NOT_WHOLE_MULTIPLE',
      executionIds: ['split-rejected'],
    };
    const april = split('2026-04-05', 2);
    // after a gap between scrapes: the rewrite for the rejected split, first seen on 25/03
    const rewrite = restatement('r1', '2026-03-25T00:00:00Z', 0.5, '2026-02-19');
    const keyPlan = planSplitAdjustments({
      securityKey: KEY,
      splits: [april],
      rejected: [rejected],
      restatements: [rewrite],
      latestHistoryWrittenAt: new Date(LATER_SCRAPE),
      timeZone: ZONE,
    });

    expect(keyPlan.splits[0]).toMatchObject({ restatement: null, confirmed: false });
    expect(keyPlan.unexplainedRestatements.map(({ id }) => id)).toEqual(['r1']);
    expect(adjustStoredPrice(keyPlan, history('2026-03-20', 'r1', '2026-03-25T00:00:00Z'))).toEqual(
      { splitFactor: 1, confirmed: false },
    );
    // without the rejected split, the rewrite matches the April split
    const unrejected = plan([april], [rewrite], LATER_SCRAPE);
    expect(unrejected.splits[0].restatement?.id).toBe('r1');
  });

  it('a correction detected first does not leave the rejected split its rewrite to give away', () => {
    const s0 = split('2025-06-10', 2);
    const rejected: RejectedSplit = {
      securityKey: KEY,
      date: '2026-01-10',
      bookings: [
        { accountKey: 'account-a', date: '2026-01-10', unitsUncertainFrom: null },
        { accountKey: 'account-b', date: '2026-01-10', unitsUncertainFrom: null },
      ],
      reason: 'RATIOS_DISAGREE',
      executionIds: ['split-rejected-a', 'split-rejected-b'],
    };
    const february = split('2026-02-15', 2);
    const correction = restatement('r0', '2026-01-05T00:00:00Z', 0.99, '2025-12-20');
    const rejectedRewrite = restatement('r1', '2026-02-05T00:00:00Z', 0.5, '2026-01-07');
    const februaryRewrite = restatement('r2', '2026-03-07T00:00:00Z', 0.5, '2026-02-11');
    const keyPlan = planSplitAdjustments({
      securityKey: KEY,
      splits: [s0, february],
      rejected: [rejected],
      restatements: [correction, rejectedRewrite, februaryRewrite],
      latestHistoryWrittenAt: new Date('2026-03-07T00:00:00Z'),
      timeZone: ZONE,
    });

    expect(keyPlan.splits.map(({ date, restatement }) => [date, restatement?.id ?? null])).toEqual([
      ['2025-06-10', null],
      ['2026-02-15', 'r2'],
    ]);
    expect(keyPlan.unexplainedRestatements.map(({ id }) => id)).toEqual(['r1']);
    // written under r1, before the February split took effect: the price before it
    expect(
      adjustPriceForHolding(
        keyPlan,
        history('2026-02-04', 'r1', '2026-02-05T00:00:00Z'),
        '2026-02-04',
        'account-a',
      ),
    ).toEqual({ splitFactor: 1, confirmed: true });
  });

  describe('a dual listing: the same split booked under another key', () => {
    const otherKeySplit = (date: TimelessDateString, ratio: number): SecuritySplit => ({
      ...split(date, ratio, [{ accountKey: 'account-b', date }]),
      securityKey: OTHER_KEY,
    });

    it('joins the resolved split of the key: each account counts it from its own booking', () => {
      const keyPlan = plan([SPLIT, otherKeySplit('2026-06-12', 2)], [REWRITE], LATER_SCRAPE);

      expect(keyPlan.unresolvedSplits).toEqual([]);
      expect(keyPlan.splits[0].bookings.map(({ accountKey, date }) => [accountKey, date])).toEqual([
        ['account-a', '2026-06-10'],
        ['account-b', '2026-06-12'],
      ]);
      // account B still holds the units from before the split until its own booking
      const rewritten = history('2026-05-01', 'r1');
      expect(adjustPriceForHolding(keyPlan, rewritten, '2026-06-11', 'account-b')).toEqual({
        splitFactor: 2,
        confirmed: true,
      });
      expect(adjustPriceForHolding(keyPlan, rewritten, '2026-06-30', 'account-b')).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
    });

    it('stays unresolved when its ratio or its booking is too far off, or the own split is not resolved', () => {
      const unresolvedReasons = (keyPlan: KeySplitAdjustments) =>
        keyPlan.unresolvedSplits.map(({ securityKey, reason }) => [securityKey, reason]);

      // a ratio more than 2% off
      expect(
        unresolvedReasons(plan([SPLIT, otherKeySplit('2026-06-12', 3)], [REWRITE], LATER_SCRAPE)),
      ).toEqual([[OTHER_KEY, 'OTHER_KEY']]);
      // booked more than 14 days apart
      expect(
        unresolvedReasons(plan([SPLIT, otherKeySplit('2026-06-25', 2)], [REWRITE], LATER_SCRAPE)),
      ).toEqual([[OTHER_KEY, 'OTHER_KEY']]);
      // the own split's ratio is not confirmed
      const traded = split('2026-06-10', 2, [
        { accountKey: 'account-a', date: '2026-06-10', unitsUncertainFrom: '2026-06-05' },
      ]);
      expect(
        unresolvedReasons(plan([traded, otherKeySplit('2026-06-12', 2)], [], LATER_SCRAPE)),
      ).toEqual([
        [KEY, 'RATIO_NOT_CONFIRMED'],
        [OTHER_KEY, 'OTHER_KEY'],
      ]);
    });
  });

  describe('a Tel Aviv security', () => {
    const close = (date: TimelessDateString, closePrice: number) => ({ date, closePrice });
    /** Halved on 02/06, a 2-for-1 split the bank books on 10/06 */
    const DROP = [
      close('2026-05-20', 100),
      close('2026-05-28', 101),
      close('2026-06-01', 100),
      close('2026-06-02', 50.5),
      close('2026-06-03', 51),
      close('2026-06-08', 52),
    ];
    const lastKnown = (date: TimelessDateString): AdjustablePrice => ({
      ...history(date),
      source: 'LAST_KNOWN',
    });

    it('multiplies real prices from the day the close dropped to the booking, confirmed', () => {
      const keyPlan = planTelAvivSplitAdjustments({ securityKey: KEY, splits: [SPLIT], closes: DROP });

      expect(keyPlan.splits[0]).toMatchObject({ effectiveDate: '2026-06-02', confirmed: true });
      for (const price of [history('2026-06-02'), history('2026-06-08'), lastKnown('2026-06-03')]) {
        expect(adjustStoredPrice(keyPlan, price)).toEqual({ splitFactor: 2, confirmed: true });
        // valued after the booking, as is
        expect(adjustPriceForHolding(keyPlan, price, '2026-06-30')).toEqual({
          splitFactor: 1,
          confirmed: true,
        });
      }
      // before the drop: the real price before the split, whatever its tag
      expect(adjustStoredPrice(keyPlan, history('2026-06-01', 'r1'))).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
      expect(adjustPriceForHolding(keyPlan, history('2026-06-01'), '2026-06-30')).toEqual({
        splitFactor: 0.5,
        confirmed: true,
      });
    });

    it('leaves the 14 days before the booking unconfirmed when no close dropped by the ratio', () => {
      const flat = [
        close('2026-05-20', 100),
        close('2026-05-28', 101),
        close('2026-06-01', 99),
        close('2026-06-08', 100),
      ];
      const keyPlan = planTelAvivSplitAdjustments({ securityKey: KEY, splits: [SPLIT], closes: flat });

      expect(keyPlan.splits[0]).toMatchObject({ effectiveDate: null, confirmed: false });
      expect(adjustStoredPrice(keyPlan, history('2026-06-01'))).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
      expect(adjustPriceForHolding(keyPlan, history('2026-06-01'), '2026-06-30')).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
      // before the window: the real price before the split
      expect(adjustStoredPrice(keyPlan, history('2026-05-26'))).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
      expect(adjustPriceForHolding(keyPlan, history('2026-05-26'), '2026-06-30')).toEqual({
        splitFactor: 0.5,
        confirmed: true,
      });
    });

    it('finds the drop closest to the ratio, within 10% of it, and none on a tie', () => {
      const dropTo = (changes: number[]) =>
        findSplitEffectiveDate(
          SPLIT,
          changes.reduce(
            (closes, change, index) => [
              ...closes,
              close(`2026-06-0${index + 2}` as TimelessDateString, closes.at(-1)!.closePrice * change),
            ],
            [close('2026-06-01', 100)],
          ),
        );

      expect(dropTo([0.54])).toBe('2026-06-02');
      expect(dropTo([0.56])).toBeNull();
      expect(dropTo([0.6, 0.52])).toBe('2026-06-03');
      expect(dropTo([0.5, 1, 0.5])).toBeNull();
      // two drops within 1% of 1 ÷ the ratio of each other are a tie too
      expect(dropTo([0.5, 1, 0.504])).toBeNull();
      expect(dropTo([0.504, 1, 0.5])).toBeNull();
      // further apart, the closest wins
      expect(dropTo([0.5, 1, 0.51])).toBe('2026-06-02');
      expect(dropTo([0.51, 1, 0.5])).toBe('2026-06-04');
      // a drop on the booking date itself is after the split
      expect(findSplitEffectiveDate(SPLIT, [close('2026-06-09', 100), close('2026-06-10', 50)])).toBeNull();
    });

    it("reads only the split's own closes, and a change from at most 7 days before", () => {
      const march = split('2026-03-10', 2);
      const september = split('2026-09-10', 2);
      // no closes stored from 13/08 to 27/08
      const closes = [
        close('2026-02-26', 100),
        close('2026-03-02', 50),
        close('2026-03-09', 50),
        close('2026-08-28', 26),
        close('2026-09-01', 25),
      ];
      expect(findSplitEffectiveDate(march, closes)).toBe('2026-03-02');
      // 28/08 is about half of 09/03, but that close is of another split's window
      expect(findSplitEffectiveDate(september, closes)).toBeNull();
      // a close 14 days before is a gap in the history, not the day before
      expect(
        findSplitEffectiveDate(september, [close('2026-08-14', 50), close('2026-08-28', 25)]),
      ).toBeNull();
      expect(
        findSplitEffectiveDate(september, [close('2026-08-21', 50), close('2026-08-28', 25)]),
      ).toBe('2026-08-28');
    });
  });

  it('a key the bank does not say is foreign or Tel Aviv: unadjusted, unconfirmed before a booking', () => {
    const keyPlan = planUnknownSplitAdjustments({ securityKey: KEY, splits: [SPLIT] });
    const lastKnown: AdjustablePrice = { ...history('2026-06-06'), source: 'LAST_KNOWN' };

    for (const price of [history('2026-05-01'), history('2026-06-06', 'r1'), lastKnown]) {
      expect(adjustStoredPrice(keyPlan, price)).toEqual({ splitFactor: 1, confirmed: false });
      expect(adjustPriceForHolding(keyPlan, price, '2026-06-30')).toEqual({
        splitFactor: 1,
        confirmed: false,
      });
    }
    // from the booking on, after the split as for any key
    expect(adjustStoredPrice(keyPlan, history('2026-06-10'))).toEqual({
      splitFactor: 1,
      confirmed: true,
    });
    // with no split, nothing to settle
    expect(
      adjustStoredPrice(
        planUnknownSplitAdjustments({ securityKey: KEY, splits: [] }),
        history('2026-05-01'),
      ),
    ).toEqual({ splitFactor: 1, confirmed: true });
  });

  it('a large rewrite of a key thought Tel Aviv or unknown leaves the prices it changed unconfirmed', () => {
    const rewrite = restatement('r1', '2026-05-02T00:00:00Z', 0.5, '2026-04-30');
    const plans = [
      planTelAvivSplitAdjustments({ securityKey: KEY, splits: [], closes: [], restatements: [rewrite] }),
      planUnknownSplitAdjustments({ securityKey: KEY, splits: [], restatements: [rewrite] }),
    ];
    for (const keyPlan of plans) {
      for (const date of ['2026-04-01', '2026-04-30'] as const) {
        expect(adjustStoredPrice(keyPlan, history(date))).toEqual({
          splitFactor: 1,
          confirmed: false,
        });
      }
      expect(adjustStoredPrice(keyPlan, history('2026-05-01'))).toEqual({
        splitFactor: 1,
        confirmed: true,
      });
    }
  });

  it("leaves another key's splits and restatements out", () => {
    const keyPlan = planSplitAdjustments({
      securityKey: KEY,
      splits: [{ ...SPLIT, securityKey: OTHER_KEY }],
      restatements: [{ ...REWRITE, securityKey: OTHER_KEY }],
      latestHistoryWrittenAt: new Date(LATER_SCRAPE),
      timeZone: ZONE,
    });

    expect(keyPlan.splits).toEqual([]);
    expect(factorOf(keyPlan, { ...history('2026-05-01'), securityKey: OTHER_KEY })).toBe(1);
  });
});
