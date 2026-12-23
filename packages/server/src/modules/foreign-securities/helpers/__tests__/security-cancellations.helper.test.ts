import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  cancelledTradeType,
  pairCancellations,
  pairIncomeCorrections,
  pairSameDayReversals,
  postingDate,
  type CancellableExecution,
} from '../security-cancellations.helper.js';

/*
 * Pairing the bank's cancellation rows with the executions they cancel. All values are made up.
 */

const SELL = 'מכירה';
const BUY = 'קניה';
const DIVIDEND = 'דבידנד תשלום';
const USD_LABEL = 'דולר ארה"ב';
const ILS_LABEL = 'שקל חדש';

function execution(
  id: string,
  tradeDate: TimelessDateString,
  overrides: Partial<CancellableExecution> = {},
): CancellableExecution {
  return {
    id,
    trade_date: tradeDate,
    trade_type: SELL,
    security: '1111111',
    is_cancel_transaction: 'לא',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    trade_gross_value_trade_currency: '1000',
    net_value_trade_currency: '990',
    net_value_settlement_currency: null,
    net_value_nis: null,
    nv: '10',
    bank_number: 12,
    branch_number: 600,
    account_number: 111111,
    ...overrides,
  };
}

const cancellationOf = (id: string, tradeDate: TimelessDateString, overrides = {}) =>
  execution(id, tradeDate, {
    is_cancel_transaction: 'כן',
    net_value_trade_currency: '-990',
    nv: '-10',
    ...overrides,
  });

describe('pairCancellations', () => {
  it('drops a cancellation together with the execution it cancels', () => {
    const original = execution('s1', '2025-02-01');
    const other = execution('s2', '2025-02-05', { trade_gross_value_trade_currency: '2000' });
    const cancellation = cancellationOf('c1', '2025-02-03');

    const result = pairCancellations([original, other, cancellation]);

    expect(result.live.map(e => e.id)).toEqual(['s2']);
    expect(result.pairs).toEqual([{ original, cancellation }]);
    expect(result.orphanCancellations).toEqual([]);
  });

  it('pairs with the latest matching execution at or before the cancellation', () => {
    const older = execution('s1', '2025-01-10');
    const newer = execution('s2', '2025-02-01');
    const later = execution('s3', '2025-03-01');
    const cancellation = cancellationOf('c1', '2025-02-01');

    const result = pairCancellations([older, newer, later, cancellation]);

    expect(result.pairs.map(pair => pair.original.id)).toEqual(['s2']);
    expect(result.live.map(e => e.id)).toEqual(['s1', 's3']);
  });

  it('cancels each original once', () => {
    const first = execution('s1', '2025-01-10');
    const second = execution('s2', '2025-01-20');

    const result = pairCancellations([
      first,
      second,
      cancellationOf('c1', '2025-02-01'),
      cancellationOf('c2', '2025-02-02'),
    ]);

    expect(result.pairs.map(pair => [pair.original.id, pair.cancellation.id])).toEqual([
      ['s2', 'c1'],
      ['s1', 'c2'],
    ]);
    expect(result.live).toEqual([]);
  });

  it('requires the same trade type, security, account, amount and units', () => {
    const result = pairCancellations([
      execution('buy', '2025-01-10', { trade_type: BUY }),
      execution('other-security', '2025-01-10', { security: '2222222' }),
      execution('other-account', '2025-01-10', { account_number: 222222 }),
      execution('other-amount', '2025-01-10', { trade_gross_value_trade_currency: '1500' }),
      execution('other-units', '2025-01-10', { nv: '15' }),
      cancellationOf('c1', '2025-02-01'),
    ]);

    expect(result.pairs).toEqual([]);
    expect(result.orphanCancellations.map(e => e.id)).toEqual(['c1']);
    expect(result.live.map(e => e.id)).toEqual([
      'buy',
      'other-security',
      'other-account',
      'other-amount',
      'other-units',
    ]);
  });

  it('pairs a cancelled buy the bank reports as a sale', () => {
    // as the bank reports it: the cancellation is a sale with the buy's amount and units, positive
    const bought = execution('b1', '2026-01-29', {
      trade_type: BUY,
      trade_gross_value_trade_currency: '400000',
      net_value_trade_currency: '-400000',
      nv: '265.69',
    });
    const cancellation = execution('c1', '2026-01-29', {
      is_cancel_transaction: 'כן',
      trade_gross_value_trade_currency: '400000',
      net_value_trade_currency: '400000',
      nv: '265.69',
    });

    const result = pairCancellations([bought, cancellation]);

    expect(result.pairs).toEqual([{ original: bought, cancellation }]);
    expect(result.live).toEqual([]);
    expect(result.orphanCancellations).toEqual([]);
  });

  it('pairs a cancelled sale reported as a buy', () => {
    const sold = execution('s1', '2025-01-10');
    const cancellation = execution('c1', '2025-01-12', {
      trade_type: BUY,
      is_cancel_transaction: 'כן',
      net_value_trade_currency: '-990',
    });

    expect(pairCancellations([sold, cancellation]).pairs).toEqual([
      { original: sold, cancellation },
    ]);
  });

  it('tells rows with no cash amount apart by their units', () => {
    const noCash = { trade_gross_value_trade_currency: null, net_value_trade_currency: '0' };
    const fiveUnits = execution('d1', '2025-04-01', { ...noCash, nv: '5' });
    const tenUnits = execution('d2', '2025-04-02', { ...noCash, nv: '10' });
    const cancellation = cancellationOf('c1', '2025-04-03', { ...noCash, nv: '-5' });

    const result = pairCancellations([fiveUnits, tenUnits, cancellation]);

    expect(result.pairs).toEqual([{ original: fiveUnits, cancellation }]);
    expect(result.live.map(e => e.id)).toEqual(['d2']);
  });

  it('does not count two missing amounts as the same amount', () => {
    const noAmounts = { trade_gross_value_trade_currency: null, net_value_trade_currency: null };
    const original = execution('s1', '2025-01-10', noAmounts);
    const cancellation = cancellationOf('c1', '2025-01-12', noAmounts);

    const result = pairCancellations([original, cancellation]);

    expect(result.pairs).toEqual([]);
    expect(result.orphanCancellations.map(e => e.id)).toEqual(['c1']);
  });

  it('pairs within the security when two securities share an amount', () => {
    const bondA = execution('a', '2025-03-01', { security: '2222222' });
    const bondB = execution('b', '2025-03-02', { security: '3333333' });
    const cancellationOfA = cancellationOf('c1', '2025-03-03', { security: '2222222' });

    const result = pairCancellations([bondA, bondB, cancellationOfA]);

    expect(result.pairs).toEqual([{ original: bondA, cancellation: cancellationOfA }]);
    expect(result.live.map(e => e.id)).toEqual(['b']);
  });

  it('matches on the net amount when the gross is not reported', () => {
    const original = execution('s1', '2025-01-10', { trade_gross_value_trade_currency: null });
    const cancellation = cancellationOf('c1', '2025-01-12', {
      trade_gross_value_trade_currency: null,
    });

    expect(pairCancellations([original, cancellation]).pairs).toEqual([
      { original, cancellation },
    ]);
  });

  it('never pairs with an execution after the cancellation', () => {
    const result = pairCancellations([
      cancellationOf('c1', '2025-01-01'),
      execution('s1', '2025-01-02'),
    ]);

    expect(result.orphanCancellations.map(e => e.id)).toEqual(['c1']);
    expect(result.live.map(e => e.id)).toEqual(['s1']);
  });
});

describe('cancelledTradeType', () => {
  it('reads a sale that brings money in as the opposite trade: a cancelled buy', () => {
    expect(cancelledTradeType(execution('c1', '2025-01-01', { net_value_trade_currency: '990' }))).toBe(
      BUY,
    );
  });

  it('reads a buy that takes money out as the opposite trade: a cancelled sale', () => {
    expect(
      cancelledTradeType(
        execution('c1', '2025-01-01', { trade_type: BUY, net_value_trade_currency: '-990' }),
      ),
    ).toBe(SELL);
  });

  it("keeps the trade type of a cancellation with the original's values negated", () => {
    expect(cancelledTradeType(cancellationOf('c1', '2025-01-01'))).toBe(SELL);
    expect(
      cancelledTradeType(
        execution('c2', '2025-01-01', { trade_type: BUY, net_value_trade_currency: '990' }),
      ),
    ).toBe(BUY);
    expect(
      cancelledTradeType(
        execution('c3', '2025-01-01', { trade_type: DIVIDEND, net_value_trade_currency: '-50' }),
      ),
    ).toBe(DIVIDEND);
  });

  it("reads the settlement currency's net when the trade currency's is empty", () => {
    const cancellation = execution('c1', '2025-01-01', {
      net_value_trade_currency: null,
      net_value_settlement_currency: '990',
    });

    expect(cancelledTradeType(cancellation)).toBe(BUY);
  });

  it("reads the shekel net only on a shekel execution, as it is a foreign one's commission", () => {
    const noForeignNet = {
      trade_type: BUY,
      net_value_trade_currency: null,
      net_value_settlement_currency: '0',
    };

    expect(
      cancelledTradeType(
        execution('c1', '2025-01-01', {
          ...noForeignNet,
          trade_currency: ILS_LABEL,
          settlement_currency: ILS_LABEL,
          net_value_nis: '-990',
        }),
      ),
    ).toBe(SELL);
    // a cancelled buy with its values negated, and the shekel commission it was charged
    expect(
      cancelledTradeType(execution('c2', '2025-01-01', { ...noForeignNet, net_value_nis: '-15' })),
    ).toBe(BUY);
  });

  it('keeps the trade type when there is no net amount to read', () => {
    expect(
      cancelledTradeType(execution('c1', '2025-01-01', { net_value_trade_currency: null })),
    ).toBe(SELL);
  });
});

describe('pairSameDayReversals', () => {
  const DAY = '2025-04-01' as TimelessDateString;
  const buyOf = (id: string, units: number, amount: number, overrides = {}) =>
    execution(id, DAY, {
      trade_type: BUY,
      nv: String(units),
      trade_gross_value_trade_currency: null,
      net_value_trade_currency: String(-amount),
      ...overrides,
    });
  const saleOf = (id: string, units: number, amount: number, overrides = {}) =>
    execution(id, DAY, {
      trade_type: SELL,
      nv: String(units),
      trade_gross_value_trade_currency: null,
      net_value_trade_currency: String(amount),
      ...overrides,
    });

  it('pairs an unflagged sale with the buy of the same day, units and amount it reverses', () => {
    const reversed = buyOf('b1', 100, 10_000);
    const kept = buyOf('b2', 98, 10_000);
    const sale = saleOf('s1', 100, 10_000);

    const result = pairSameDayReversals([reversed, kept, sale]);

    expect(result.pairs).toEqual([{ buy: reversed, sale }]);
    expect(result.live.map(e => e.id)).toEqual(['b2']);
  });

  it('leaves a round trip whose net amounts differ, as commissions make them', () => {
    const result = pairSameDayReversals([buyOf('b1', 10, 1010), saleOf('s1', 10, 990)]);

    expect(result.pairs).toEqual([]);
  });

  it('leaves a sale whose gross differs from the buy, even at the same net', () => {
    const result = pairSameDayReversals([
      buyOf('b1', 10, 1000, { trade_gross_value_trade_currency: '990' }),
      saleOf('s1', 10, 1000, { trade_gross_value_trade_currency: '1010' }),
    ]);

    expect(result.pairs).toEqual([]);
  });

  it('pairs only on the same day, in the same account and for the same units', () => {
    const result = pairSameDayReversals([
      buyOf('b1', 10, 1000),
      saleOf('s-later', 10, 1000, { trade_date: '2025-04-02' }),
      saleOf('s-other-account', 10, 1000, { account_number: 222222 }),
      saleOf('s-other-units', 9, 1000),
    ]);

    expect(result.pairs).toEqual([]);
  });

  it('leaves an ambiguous match for FIFO: two buys a sale could reverse, or two sales of one buy', () => {
    expect(
      pairSameDayReversals([buyOf('b1', 10, 1000), buyOf('b2', 10, 1000), saleOf('s1', 10, 1000)])
        .pairs,
    ).toEqual([]);
    expect(
      pairSameDayReversals([buyOf('b1', 10, 1000), saleOf('s1', 10, 1000), saleOf('s2', 10, 1000)])
        .pairs,
    ).toEqual([]);
  });

  it('leaves flagged cancellations to pairCancellations', () => {
    const result = pairSameDayReversals([
      buyOf('b1', 10, 1000),
      saleOf('s1', 10, 1000, { is_cancel_transaction: 'כן' }),
    ]);

    expect(result.pairs).toEqual([]);
  });
});

describe('pairIncomeCorrections', () => {
  const POSTING_DAY: TimelessDateString = '2025-03-19';
  const dividend = (id: string, overrides: Partial<CancellableExecution> = {}) =>
    execution(id, POSTING_DAY, {
      trade_type: DIVIDEND,
      nv: '0',
      net_value_trade_currency: '750',
      ...overrides,
    });
  const cancelledDividend = (id: string, overrides: Partial<CancellableExecution> = {}) =>
    dividend(id, { is_cancel_transaction: 'כן', net_value_trade_currency: '-700', ...overrides });

  it('pairs a cancelled dividend with its re-payment on the same posting date', () => {
    const cancellation = cancelledDividend('c1');
    const repayment = dividend('d1');

    expect(pairIncomeCorrections([repayment, cancellation])).toEqual([
      { cancellation, repayment },
    ]);
  });

  it('needs the same security, account, gross and day', () => {
    const cancellation = cancelledDividend('c1');

    expect(
      pairIncomeCorrections([
        cancellation,
        dividend('other-security', { security: '2222222' }),
        dividend('other-account', { account_number: 222222 }),
        dividend('other-gross', { trade_gross_value_trade_currency: '1200' }),
        execution('other-day', '2025-03-20', { trade_type: DIVIDEND, nv: '0' }),
      ]),
    ).toEqual([]);
  });

  it('pairs each re-payment once', () => {
    const first = cancelledDividend('c1');
    const second = cancelledDividend('c2');
    const repayment = dividend('d1');

    expect(pairIncomeCorrections([first, second, repayment])).toEqual([
      { cancellation: first, repayment },
    ]);
  });

  describe('a correction posted months after the payment it corrects', () => {
    // The bank keeps the original's trade and value dates on the cancellation and the re-payment;
    // only the settlement date says when it posted them. The original sorts first by id.
    const ORIGINAL_DAY: TimelessDateString = '2024-11-04';
    const backDated = (id: string, settlementDate: TimelessDateString, overrides = {}) =>
      dividend(id, {
        trade_date: ORIGINAL_DAY,
        value_date: ORIGINAL_DAY,
        settlement_date: settlementDate,
        ...overrides,
      });
    const original = backDated('a-original', ORIGINAL_DAY, { net_value_trade_currency: '700' });
    const cancellation = backDated('b-cancellation', POSTING_DAY, {
      is_cancel_transaction: 'כן',
      net_value_trade_currency: '-700',
    });
    const repayment = backDated('c-repayment', POSTING_DAY);

    it('takes the payment posted with the cancellation, not the original', () => {
      expect(pairIncomeCorrections([original, cancellation, repayment])).toEqual([
        { cancellation, repayment },
      ]);
    });

    it('does not take the original when the re-payment is missing', () => {
      expect(pairIncomeCorrections([original, cancellation])).toEqual([]);
    });

    it('cancels the original in pairCancellations, and the re-payment stands', () => {
      const result = pairCancellations([original, cancellation, repayment]);

      expect(result.pairs).toEqual([{ original, cancellation }]);
      expect(result.live.map(e => e.id)).toEqual(['c-repayment']);
    });
  });

  it('reads the posting date off the settlement date, then the value date, then the trade date', () => {
    expect(
      postingDate({ trade_date: '2025-01-01', value_date: '2025-01-03', settlement_date: '2025-01-05' }),
    ).toBe('2025-01-05');
    expect(postingDate({ trade_date: '2025-01-01', value_date: '2025-01-03', settlement_date: null })).toBe(
      '2025-01-03',
    );
    expect(postingDate({ trade_date: '2025-01-01' })).toBe('2025-01-01');
  });

  it('does not pair a cancelled sale', () => {
    expect(pairIncomeCorrections([cancellationOf('c1', POSTING_DAY), execution('s1', POSTING_DAY)])).toEqual([]);
  });
});
