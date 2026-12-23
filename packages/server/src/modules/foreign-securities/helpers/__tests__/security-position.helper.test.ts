import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { calculateFifoHolding, type CostBasisExecution } from '../security-cost-basis.helper.js';
import {
  calculatePositionCostBasis,
  calculateSecurityPosition,
  isOpenPosition,
  type PositionExecution,
} from '../security-position.helper.js';

function execution(overrides: Partial<PositionExecution> = {}): PositionExecution {
  return {
    trade_date: '2024-03-10',
    trade_type: 'קניה',
    nv: '10',
    net_value_trade_currency: '-1000.00',
    trade_currency: 'דולר ארה"ב',
    ...overrides,
  };
}

describe('calculateSecurityPosition', () => {
  it('is empty with no executions', () => {
    const position = calculateSecurityPosition([]);

    expect(position.quantity).toBe(0);
    expect(position.averageCost).toBeNull();
    expect(position.historyStartDate).toBeNull();
    // No currency means no amount can be reported: the resolver returns null rather than
    // letting formatFinancialAmount fall back to the local currency and claim ILS 0.
    expect(position.currency).toBeNull();
  });

  it('adds bought units and subtracts sold ones', () => {
    const position = calculateSecurityPosition([
      execution({ nv: '10' }),
      execution({ nv: '4', trade_type: 'מכירה', net_value_trade_currency: '480.00' }),
    ]);

    expect(position.quantity).toBe(6);
  });

  it('averages what was paid per unit bought', () => {
    const position = calculateSecurityPosition([
      execution({ nv: '10', net_value_trade_currency: '-1000.00' }),
      execution({ nv: '10', net_value_trade_currency: '-1400.00' }),
    ]);

    expect(position.averageCost).toBe(120);
    expect(position.totalBought).toBe(2400);
  });

  it('leaves the position untouched for cash-only actions', () => {
    const position = calculateSecurityPosition([
      execution({ nv: '10' }),
      execution({ nv: '0', trade_type: 'דבידנד תשלום', net_value_trade_currency: '22.50' }),
      execution({ nv: '0', trade_type: 'ריבית תשלום', net_value_trade_currency: '5.00' }),
    ]);

    expect(position.quantity).toBe(10);
    expect(position.totalSold).toBe(0);
  });

  it('follows deposit transfers in and out', () => {
    const position = calculateSecurityPosition([
      execution({ nv: '10', trade_type: 'העברה לזכות הפקדון' }),
      execution({ nv: '3', trade_type: 'העברה לחובת הפקדון' }),
      execution({ nv: '2', trade_type: 'הטבה חלוקת מניות' }),
    ]);

    expect(position.quantity).toBe(9);
  });

  it('counts the units a forward split credits as a deposit transfer', () => {
    const position = calculateSecurityPosition([
      execution({ trade_date: '2024-03-04', nv: '100', net_value_trade_currency: '-3000' }),
      execution({
        trade_date: '2024-04-15',
        nv: '0',
        trade_type: 'דבידנד תשלום',
        net_value_trade_currency: '12',
      }),
      // 3-for-1: twice the units held, at no price
      execution({
        trade_date: '2024-08-19',
        nv: '200',
        trade_type: 'העברה לזכות הפקדון',
        net_value_trade_currency: '0',
      }),
    ]);

    expect(position.quantity).toBe(300);
    expect(position.totalBought).toBe(3000);
  });

  it('counts a redemption as leaving the holding, and as proceeds', () => {
    const position = calculateSecurityPosition([
      execution({ nv: '10' }),
      execution({ nv: '10', trade_type: 'פדיון', net_value_trade_currency: '1050.00' }),
    ]);

    expect(position.quantity).toBe(0);
    expect(position.totalSold).toBe(1050);
  });

  it('reports the span the derivation is based on, whatever order rows arrive in', () => {
    const position = calculateSecurityPosition([
      execution({ trade_date: '2024-06-01' }),
      execution({ trade_date: '2023-02-15' }),
      execution({ trade_date: '2024-01-20' }),
    ]);

    expect(position.historyStartDate).toBe('2023-02-15');
    expect(position.lastExecutionDate).toBe('2024-06-01');
  });

  it('carries the currency the executions are quoted in', () => {
    expect(calculateSecurityPosition([execution()]).currency).toBe('דולר ארה"ב');
  });
});

describe('isOpenPosition', () => {
  it('reads an untouched security as closed', () => {
    expect(isOpenPosition(calculateSecurityPosition([]))).toBe(false);
  });

  it('reads a fully sold fractional holding as closed despite the float residue', () => {
    // Fractional units are the norm for ETFs and mutual funds, and summing them does not land
    // back on zero — which is the whole reason the predicate needs an epsilon.
    const position = calculateSecurityPosition([
      execution({ nv: '0.1' }),
      execution({ nv: '0.2' }),
      execution({ nv: '0.3', trade_type: 'מכירה', net_value_trade_currency: '30.00' }),
    ]);

    expect(position.quantity).not.toBe(0);
    expect(isOpenPosition(position)).toBe(false);
  });

  it('reads a holding still visible at four decimals as open', () => {
    expect(isOpenPosition({ quantity: 0.0001 })).toBe(true);
  });

  it('reads a residue below the printed precision as closed', () => {
    expect(isOpenPosition({ quantity: 5e-7 })).toBe(false);
  });

  it('reads a negative holding as open, since it means the history starts mid-life', () => {
    expect(isOpenPosition({ quantity: -5 })).toBe(true);
  });
});

describe('calculatePositionCostBasis', () => {
  const USD_LABEL = 'דולר ארה"ב';
  const EUR_LABEL = 'אירו';
  const MAIN = 111111;
  const OTHER = 222222;

  function row(
    overrides: Partial<CostBasisExecution> & Pick<CostBasisExecution, 'id'>,
  ): CostBasisExecution {
    return {
      trade_date: '2024-01-10',
      trade_type: 'קניה',
      security: '1111111',
      nv: '10',
      trade_currency: USD_LABEL,
      settlement_currency: USD_LABEL,
      net_value_trade_currency: '-1000.00',
      net_value_settlement_currency: '-1000.00',
      net_value_nis: '-3700.00',
      transaction_type: 'קניה',
      trade_price: '100',
      is_cancel_transaction: 'לא',
      payment_type: null,
      trade_gross_value_trade_currency: null,
      bank_number: 12,
      branch_number: 600,
      account_number: MAIN,
      ...overrides,
    };
  }
  const buy = (id: string, date: TimelessDateString, units: number, cost: number) =>
    row({
      id,
      trade_date: date,
      nv: String(units),
      net_value_trade_currency: String(-cost),
      net_value_settlement_currency: String(-cost),
    });
  const sell = (id: string, date: TimelessDateString, units: number, proceeds: number) =>
    row({
      id,
      trade_date: date,
      trade_type: 'מכירה',
      nv: String(units),
      net_value_trade_currency: String(proceeds),
      net_value_settlement_currency: String(proceeds),
    });
  const dividendInKind = (
    id: string,
    date: TimelessDateString,
    units: number,
    gross: number,
    currencyLabel = USD_LABEL,
  ) =>
    row({
      id,
      trade_date: date,
      trade_type: 'הטבה חלוקת מניות',
      transaction_type: 'תשלומים ואירועי חברה',
      payment_type: 'דיבידנד בעין',
      nv: String(units),
      trade_price: '100',
      trade_gross_value_trade_currency: String(gross),
      net_value_trade_currency: '0',
      net_value_settlement_currency: '0',
      trade_currency: currencyLabel,
      settlement_currency: currencyLabel,
    });

  it('adds a dividend in kind at its gross value, which the paid-for figures leave out', () => {
    const history = [buy('b1', '2024-01-10', 10, 1000), dividendInKind('d1', '2024-06-10', 2, 240)];

    const costBasis = calculatePositionCostBasis(history, USD_LABEL);
    const position = calculateSecurityPosition(history);

    expect(costBasis?.currency).toBe(Currency.Usd);
    expect(costBasis?.amount).toBeCloseTo(1240, 6);
    expect(costBasis?.coveredQuantity).toBe(12);
    expect(costBasis?.unknownCostQuantity).toBe(0);
    expect(position.totalBought).toBe(1000);
    expect(position.quantity).toBe(12);
  });

  it('leaves a dividend in kind in another currency without cost, as the FIFO does', () => {
    const costBasis = calculatePositionCostBasis(
      [buy('b1', '2024-01-10', 10, 1000), dividendInKind('d1', '2024-06-10', 2, 240, EUR_LABEL)],
      USD_LABEL,
    );

    expect(costBasis?.amount).toBeCloseTo(1000, 6);
    expect(costBasis?.coveredQuantity).toBe(10);
    expect(costBasis?.unknownCostQuantity).toBe(2);
  });

  it('is null without a known currency or a history', () => {
    expect(calculatePositionCostBasis([buy('b1', '2024-01-10', 10, 1000)], null)).toBeNull();
    expect(calculatePositionCostBasis([], USD_LABEL)).toBeNull();
  });

  it("equals the FIFO's remaining cost over buys, sales and a dividend in kind", () => {
    const history = [
      buy('b1', '2024-01-10', 10, 1000),
      buy('b2', '2024-02-10', 10, 1200),
      sell('s1', '2024-03-10', 12, 1500),
      dividendInKind('d1', '2024-06-10', 3, 390),
      buy('b3', '2024-09-10', 5, 650),
      sell('s2', '2024-11-10', 4, 560),
    ];

    const costBasis = calculatePositionCostBasis(history, USD_LABEL);
    const fifo = calculateFifoHolding(history, '2024-12-31', Currency.Usd);

    // s1 uses b1 and 2 units of b2; s2 the next 4 of b2: left are 4 of b2, d1 and b3
    expect(costBasis?.amount).toBeCloseTo(4 * 120 + 390 + 650, 6);
    expect(costBasis?.amount).toBeCloseTo(fifo.costForeign, 6);
    expect(costBasis?.coveredQuantity).toBe(fifo.coveredUnits);
    expect(costBasis?.coveredQuantity).toBe(calculateSecurityPosition(history).quantity);
  });

  it("narrows to one account's lots, keeping the cost of lots moved in from another", () => {
    const transfer = (id: string, units: number, direction: 'in' | 'out', account: number) =>
      row({
        id,
        trade_date: '2024-05-01',
        trade_type: direction === 'in' ? 'העברה לזכות הפקדון' : 'העברה לחובת הפקדון',
        nv: String(units),
        net_value_trade_currency: '0',
        net_value_settlement_currency: '0',
        account_number: account,
      });
    const history = [
      buy('b1', '2024-01-10', 10, 1000),
      row({ ...buy('b2', '2024-02-10', 5, 700), account_number: OTHER }),
      transfer('t-out', 10, 'out', MAIN),
      transfer('t-in', 10, 'in', OTHER),
      buy('b3', '2024-06-10', 4, 480),
    ];

    const other = calculatePositionCostBasis(
      history,
      USD_LABEL,
      execution => execution.account_number === OTHER,
    );
    const main = calculatePositionCostBasis(
      history,
      USD_LABEL,
      execution => execution.account_number === MAIN,
    );

    expect(other?.amount).toBeCloseTo(1700, 6);
    expect(other?.coveredQuantity).toBe(15);
    expect(main?.amount).toBeCloseTo(480, 6);
    expect(main?.coveredQuantity).toBe(4);
  });
});
