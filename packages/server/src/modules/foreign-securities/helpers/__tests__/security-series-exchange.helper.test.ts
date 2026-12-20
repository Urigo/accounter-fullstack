import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  calculateFifoCostBasis,
  calculateFifoHolding,
} from '../security-cost-basis.helper.js';
import { costBasisProblem } from '../security-disposal.helper.js';
import { calculatePositionCostBasis } from '../security-position.helper.js';
import {
  isSeriesExchangeLeg,
  loadedSeriesExchangeSource,
  pairSeriesExchange,
  resolveSeriesExchanges,
  type SeriesExchangeExecution,
} from '../security-series-exchange.helper.js';
import type { SecurityExecutionRow } from '../../types.js';

/*
 * A fund moves its holders to a new series: a no-cash transfer out of the old security and a
 * transfer in of the same units of the new one, the same day, in the same account. The new series
 * takes over the old series' lots. All values are made up.
 */

const USD_LABEL = 'דולר ארה"ב';
const ACCOUNT = 111111;
const OTHER_ACCOUNT = 222222;
const SERIES_A = '1000001';
const SERIES_B = '1000002';
const SERIES_C = '1000003';
const CORPORATE_ACTIONS = 'תשלומים ואירועי חברה';
const COMPULSORY_TENDER_OFFER = 'הצעת רכש כפויה';
const SHARE_CONSOLIDATION = 'איחוד מניות';
const TRANSFER_IN = 'העברה לזכות הפקדון';
const TRANSFER_OUT = 'העברה לחובת הפקדון';

type Row = SeriesExchangeExecution;

function execution(overrides: Partial<Row> & Pick<Row, 'id'>): Row {
  return {
    trade_date: '2025-01-15',
    trade_type: 'קניה',
    security: SERIES_A,
    isin: null,
    symbol: null,
    nv: '100',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    net_value_trade_currency: '-250000',
    net_value_settlement_currency: '-250000',
    net_value_nis: '-900000',
    transaction_type: 'קניה',
    trade_price: '2500',
    is_cancel_transaction: 'לא',
    payment_type: null,
    trade_gross_value_trade_currency: '250000',
    bank_number: 12,
    branch_number: 600,
    account_number: ACCOUNT,
    ...overrides,
  };
}

const buy = (
  id: string,
  security: string,
  tradeDate: TimelessDateString,
  units: number,
  cost: number,
) =>
  execution({
    id,
    security,
    trade_date: tradeDate,
    nv: String(units),
    net_value_trade_currency: String(-cost),
    net_value_settlement_currency: String(-cost),
    trade_gross_value_trade_currency: String(cost),
  });

const sell = (
  id: string,
  security: string,
  tradeDate: TimelessDateString,
  units: number,
  proceeds: number,
  tradeType = 'מכירה',
) =>
  execution({
    id,
    security,
    trade_date: tradeDate,
    trade_type: tradeType,
    transaction_type: tradeType === 'מכירה' ? 'מכירה' : CORPORATE_ACTIONS,
    nv: String(units),
    net_value_trade_currency: String(proceeds),
    net_value_settlement_currency: String(proceeds),
    trade_gross_value_trade_currency: String(proceeds),
  });

const redemption = (id: string, security: string, tradeDate: TimelessDateString, units: number) =>
  sell(id, security, tradeDate, units, units * 2600, 'פדיון');

/** One no-cash leg of a series exchange, as the bank files it */
function leg(
  id: string,
  direction: 'in' | 'out',
  security: string,
  tradeDate: TimelessDateString,
  units: number,
  overrides: Partial<Row> = {},
): Row {
  return execution({
    id,
    security,
    trade_date: tradeDate,
    trade_type: direction === 'in' ? TRANSFER_IN : TRANSFER_OUT,
    transaction_type: CORPORATE_ACTIONS,
    payment_type: COMPULSORY_TENDER_OFFER,
    nv: String(units),
    trade_price: direction === 'in' ? '2600' : '0',
    net_value_trade_currency: '0',
    net_value_settlement_currency: '0',
    net_value_nis: '0',
    trade_gross_value_trade_currency: '0',
    ...overrides,
  });
}

const EXCHANGE_DAY: TimelessDateString = '2026-02-01';

/** Every execution of the owner, by security: the histories the exchange is resolved from */
function portfolio(rows: Row[]): Map<string, Row[]> {
  const histories = new Map<string, Row[]>();
  for (const row of rows) {
    histories.set(row.security, [...(histories.get(row.security) ?? []), row]);
  }
  return histories;
}

async function costBasisOf(rows: Row[], disposal: Row) {
  const histories = portfolio(rows);
  const history = histories.get(disposal.security)!;
  const exchanges = await resolveSeriesExchanges(
    history,
    Currency.Usd,
    loadedSeriesExchangeSource(histories.values()),
  );
  return {
    exchanges,
    costBasis: calculateFifoCostBasis(history, disposal, Currency.Usd, exchanges),
  };
}

describe('isSeriesExchangeLeg', () => {
  it('takes a no-cash one-sided transfer filed under corporate actions', () => {
    expect(isSeriesExchangeLeg(leg('in', 'in', SERIES_B, EXCHANGE_DAY, 100))).toBe(true);
    expect(isSeriesExchangeLeg(leg('out', 'out', SERIES_A, EXCHANGE_DAY, 100))).toBe(true);
  });

  it('leaves out a transfer between accounts, one with cash, a cancelled one and a buy', () => {
    expect(
      isSeriesExchangeLeg(
        leg('t', 'in', SERIES_B, EXCHANGE_DAY, 100, {
          transaction_type: 'העברות',
          payment_type: null,
        }),
      ),
    ).toBe(false);
    expect(
      isSeriesExchangeLeg(
        leg('c', 'in', SERIES_B, EXCHANGE_DAY, 100, { net_value_trade_currency: '10' }),
      ),
    ).toBe(false);
    expect(
      isSeriesExchangeLeg(
        leg('x', 'in', SERIES_B, EXCHANGE_DAY, 100, { is_cancel_transaction: 'כן' }),
      ),
    ).toBe(false);
    expect(isSeriesExchangeLeg(buy('b', SERIES_A, '2025-01-15', 100, 250_000))).toBe(false);
  });
});

describe('pairSeriesExchange', () => {
  const transferIn = leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 100);

  it('pairs the one transfer out of another security of the same units', () => {
    const transferOut = leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100);
    expect(pairSeriesExchange(transferIn, [transferOut, transferIn])).toEqual({
      kind: 'EXCHANGE',
      transferOut,
    });
  });

  it('ignores other days, other accounts and the same security', () => {
    expect(
      pairSeriesExchange(transferIn, [
        leg('later', 'out', SERIES_A, '2026-02-02', 100),
        leg('elsewhere', 'out', SERIES_A, EXCHANGE_DAY, 100, { account_number: OTHER_ACCOUNT }),
        leg('own', 'out', SERIES_B, EXCHANGE_DAY, 100),
      ]),
    ).toEqual({ kind: 'NONE' });
  });

  it('reports other units, more than one candidate and another bucket as near misses', () => {
    const near = (sameDay: Row[]) => pairSeriesExchange(transferIn, sameDay);
    expect(near([leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 99)])).toEqual({
      kind: 'NEAR_MISS',
      reviewNote: expect.stringContaining('other units'),
    });
    expect(
      near([
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
        leg('out-c', 'out', SERIES_C, EXCHANGE_DAY, 100),
      ]),
    ).toEqual({ kind: 'NEAR_MISS', reviewNote: expect.stringContaining('more than one') });
    expect(
      near([
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100, {
          transaction_type: 'העברות',
          payment_type: null,
        }),
      ]),
    ).toEqual({ kind: 'NEAR_MISS', reviewNote: expect.stringContaining('not corporate actions') });
    expect(
      near([
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
        leg('in-c', 'in', SERIES_C, EXCHANGE_DAY, 100),
      ]),
    ).toEqual({ kind: 'NEAR_MISS', reviewNote: expect.stringContaining('another transfer in') });
  });
});

describe('a fund series exchange in the cost basis', () => {
  const buyA = buy('buy-a', SERIES_A, '2025-01-15', 100, 250_000);

  it('carries the old series lot into the new series (compulsory tender offer)', async () => {
    const target = redemption('redeem-b', SERIES_B, '2027-01-10', 100);
    const { costBasis } = await costBasisOf(
      [
        buyA,
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
        leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 100),
        target,
      ],
      target,
    );

    expect(costBasis).toMatchObject({
      redeemedUnits: 100,
      coveredUnits: 100,
      unknownCostUnits: 0,
      missingUnits: 0,
      openingPositionUnknown: false,
      costForeign: 250_000,
      lots: [{ executionId: 'buy-a', tradeDate: '2025-01-15', units: 100, costForeign: 250_000 }],
      reviewNotes: [],
    });
    expect(costBasisProblem(target as SecurityExecutionRow, costBasis)).toBeNull();
  });

  it('carries it through a share consolidation, whose transfer out is priced at zero', async () => {
    const target = redemption('redeem-b', SERIES_B, '2027-01-10', 100);
    const consolidation = { payment_type: SHARE_CONSOLIDATION };
    const { costBasis } = await costBasisOf(
      [
        buyA,
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100, consolidation),
        leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 100, { ...consolidation, trade_price: '2500' }),
        target,
      ],
      target,
    );

    expect(costBasis.coveredUnits).toBe(100);
    expect(costBasis.costForeign).toBe(250_000);
    expect(costBasis.lots.map(lot => lot.executionId)).toEqual(['buy-a']);
  });

  it('carries only what is left after a disposal before the exchange, in FIFO order', async () => {
    const target = redemption('redeem-b', SERIES_B, '2027-01-10', 90);
    const { costBasis } = await costBasisOf(
      [
        buy('buy-a1', SERIES_A, '2025-01-15', 100, 250_000),
        buy('buy-a2', SERIES_A, '2025-03-15', 50, 130_000),
        sell('sell-a', SERIES_A, '2025-06-01', 60, 160_000),
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 90),
        leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 90),
        target,
      ],
      target,
    );

    expect(costBasis.lots).toEqual([
      { executionId: 'buy-a1', tradeDate: '2025-01-15', units: 40, costForeign: 100_000 },
      { executionId: 'buy-a2', tradeDate: '2025-03-15', units: 50, costForeign: 130_000 },
    ]);
  });

  it('puts the carried lots in line by acquisition date among the new series own lots', async () => {
    // 10 units of B bought before the exchange, after A's lot: A's lot goes first
    const target = redemption('redeem-b', SERIES_B, '2027-01-10', 100);
    const { costBasis } = await costBasisOf(
      [
        buyA,
        buy('buy-b', SERIES_B, '2025-06-01', 10, 26_000),
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
        leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 100),
        target,
      ],
      target,
    );

    expect(costBasis.lots.map(lot => lot.executionId)).toEqual(['buy-a']);
  });

  it('follows a chain of exchanges back to the original purchase', async () => {
    const target = redemption('redeem-c', SERIES_C, '2027-06-01', 100);
    const { costBasis, exchanges } = await costBasisOf(
      [
        buyA,
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
        leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 100),
        leg('out-b', 'out', SERIES_B, '2027-02-01', 100),
        leg('in-c', 'in', SERIES_C, '2027-02-01', 100),
        target,
      ],
      target,
    );

    expect(costBasis.lots).toEqual([
      { executionId: 'buy-a', tradeDate: '2025-01-15', units: 100, costForeign: 250_000 },
    ]);
    expect([...exchanges.sources.keys()].sort()).toEqual(['in-b', 'in-c']);
  });

  it('leaves a near miss of unknown cost, with a note for review', async () => {
    const target = redemption('redeem-b', SERIES_B, '2027-01-10', 99);
    const { costBasis } = await costBasisOf(
      [
        buyA,
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
        leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 99),
        target,
      ],
      target,
    );

    expect(costBasis.unknownCostUnits).toBe(99);
    expect(costBasis.reviewNotes).toEqual([expect.stringContaining('fund series exchange')]);
    expect(costBasisProblem(target as SecurityExecutionRow, costBasis)).toContain(
      'Review it: if it is an exchange',
    );
  });

  it('does not carry a transfer out that moved to another of the owner accounts', async () => {
    const target = redemption('redeem-b', SERIES_B, '2027-01-10', 100);
    const { costBasis } = await costBasisOf(
      [
        buyA,
        leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
        // A arrives in another account: a move, so the transfer out was not an exchange
        leg('arrive-a', 'in', SERIES_A, '2026-02-03', 100, {
          account_number: OTHER_ACCOUNT,
          transaction_type: 'העברות',
          payment_type: null,
        }),
        leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 100),
        target,
      ],
      target,
    );

    expect(costBasis.unknownCostUnits).toBe(100);
    expect(costBasis.reviewNotes).toEqual([
      expect.stringContaining('taken in by a transfer in of its own security'),
    ]);
  });

  it('leaves a split of the new series a split', async () => {
    // a 2-for-1 split credit of B, at price 0, beside nothing of another security
    const target = redemption('redeem-b', SERIES_B, '2027-01-10', 20);
    const { costBasis } = await costBasisOf(
      [
        buy('buy-b', SERIES_B, '2025-06-01', 10, 26_000),
        leg('split-b', 'in', SERIES_B, EXCHANGE_DAY, 10, {
          payment_type: SHARE_CONSOLIDATION,
          trade_price: '0',
        }),
        target,
      ],
      target,
    );

    expect(costBasis.lots).toEqual([
      { executionId: 'buy-b', tradeDate: '2025-06-01', units: 20, costForeign: 26_000 },
    ]);
  });

  it('holds the carried lots at the year end', async () => {
    const rows = [
      buyA,
      leg('out-a', 'out', SERIES_A, EXCHANGE_DAY, 100),
      leg('in-b', 'in', SERIES_B, EXCHANGE_DAY, 100),
    ];
    const histories = portfolio(rows);
    const history = histories.get(SERIES_B)!;
    const exchanges = await resolveSeriesExchanges(
      history,
      Currency.Usd,
      loadedSeriesExchangeSource(histories.values()),
    );

    expect(calculateFifoHolding(history, '2026-12-31', Currency.Usd, exchanges)).toMatchObject({
      units: 100,
      coveredUnits: 100,
      unknownCostUnits: 0,
      costForeign: 250_000,
    });
    // the security page's cost of holding: the old series' purchase, not units of unknown cost
    expect(calculatePositionCostBasis(history, USD_LABEL, undefined, exchanges)).toMatchObject({
      amount: 250_000,
      coveredQuantity: 100,
      unknownCostQuantity: 0,
    });
    expect(calculatePositionCostBasis(history, USD_LABEL)).toMatchObject({
      amount: 0,
      unknownCostQuantity: 100,
    });
    // the old series no longer holds anything
    expect(calculateFifoHolding(histories.get(SERIES_A)!, '2026-12-31', Currency.Usd).units).toBe(
      0,
    );
  });
});
