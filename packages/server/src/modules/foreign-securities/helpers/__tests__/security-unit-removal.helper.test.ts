import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  calculateFifoCostBasis,
  calculateFifoHolding,
  classifyUnitRemoval,
  type CostBasisExecution,
} from '../security-cost-basis.helper.js';

/*
 * What a transfer out of units did — the question a cash-less removal's charge depends on. All
 * values are made up.
 */

const USD_LABEL = 'דולר ארה"ב';
const ACCOUNT = 111111;
const OTHER_ACCOUNT = 222222;
const TRANSFER_OUT = 'העברה לחובת הפקדון';
const TRANSFER_IN = 'העברה לזכות הפקדון';
const CORPORATE_ACTIONS = 'תשלומים ואירועי חברה';
const EXPIRATION = 'פקיעה';

function execution(overrides: Partial<CostBasisExecution> & Pick<CostBasisExecution, 'id'>) {
  return {
    trade_date: '2024-01-10',
    trade_type: 'קניה',
    security: '1111111',
    nv: '200',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    net_value_trade_currency: '-200000',
    net_value_settlement_currency: '-200000',
    net_value_nis: '-740000',
    transaction_type: 'קניה',
    trade_price: '1000',
    is_cancel_transaction: 'לא',
    payment_type: null,
    trade_gross_value_trade_currency: null,
    bank_number: 12,
    branch_number: 600,
    account_number: ACCOUNT,
    ...overrides,
  } satisfies CostBasisExecution;
}

const buy = execution({ id: 'b1' });

/** The bank cancels a fraction of a unit with no cash: net value 0, a price and a gross value */
const expiration = (overrides: Partial<CostBasisExecution> = {}) =>
  execution({
    id: 'x1',
    trade_date: '2025-06-02',
    trade_type: TRANSFER_OUT,
    transaction_type: CORPORATE_ACTIONS,
    payment_type: EXPIRATION,
    nv: '0.5',
    trade_price: '1100',
    trade_gross_value_trade_currency: '550',
    net_value_trade_currency: '0',
    net_value_settlement_currency: '0',
    net_value_nis: '0',
    ...overrides,
  });

const LATER: TimelessDateString = '2025-07-01';

describe('classifyUnitRemoval', () => {
  it('takes an unpaired expiration for units that left the owner', () => {
    const removal = expiration();
    expect(classifyUnitRemoval([buy, removal], removal, LATER)).toBe('LEFT_OWNER');
  });

  it('waits while a transfer in to another account may still take the units in', () => {
    const removal = expiration();
    expect(classifyUnitRemoval([buy, removal], removal, '2025-06-12')).toBe(
      'AWAITING_TRANSFER_IN',
    );
    expect(classifyUnitRemoval([buy, removal], removal, '2025-06-13')).toBe('LEFT_OWNER');
  });

  it('finds the removal in the history even when the caller did not pass it in', () => {
    expect(classifyUnitRemoval([buy], expiration(), LATER)).toBe('LEFT_OWNER');
  });

  it('takes a transfer out that another account took in for a move between accounts', () => {
    const removal = expiration({ transaction_type: 'העברות', payment_type: null });
    const arrival = execution({
      id: 'in1',
      trade_date: '2025-06-04',
      trade_type: TRANSFER_IN,
      transaction_type: 'העברות',
      nv: '0.5',
      account_number: OTHER_ACCOUNT,
      net_value_trade_currency: '0',
      net_value_settlement_currency: '0',
    });
    expect(classifyUnitRemoval([buy, removal, arrival], removal, LATER)).toBe(
      'MOVED_BETWEEN_ACCOUNTS',
    );
  });

  it('takes a reverse split for a restatement of the holding', () => {
    // 200 units become 100: a debit of 100 at price 0 under a consolidation
    const removal = expiration({
      payment_type: 'איחוד מניות',
      nv: '100',
      trade_price: '0',
      trade_gross_value_trade_currency: '0',
    });
    expect(classifyUnitRemoval([buy, removal], removal, LATER)).toBe('UNIT_RESTATEMENT');
  });

  it('takes a cancellation, and the execution it cancels, for cancelled', () => {
    const removal = expiration();
    const cancellation = expiration({
      id: 'x2',
      trade_date: '2025-06-03',
      // a transfer is cancelled under its own trade type
      is_cancel_transaction: 'כן',
    });
    expect(classifyUnitRemoval([buy, removal, cancellation], removal, LATER)).toBe('CANCELLED');
    expect(classifyUnitRemoval([buy, removal, cancellation], cancellation, LATER)).toBe(
      'CANCELLED',
    );
  });

  it('is null for an execution that takes no units out by a transfer', () => {
    expect(classifyUnitRemoval([buy], buy, LATER)).toBeNull();
  });
});

describe('a cash-less removal in the cost basis', () => {
  it('is costed first in, first out', () => {
    const removal = expiration();
    const result = calculateFifoCostBasis([buy, removal], removal, Currency.Usd);
    expect(result.redeemedUnits).toBe(0.5);
    expect(result.costForeign).toBeCloseTo(500);
    expect(result.lots).toEqual([
      { executionId: 'b1', tradeDate: '2024-01-10', units: 0.5, costForeign: 500 },
    ]);
  });

  it('leaves later disposals the lots it did not take', () => {
    const removal = expiration();
    const sale = execution({
      id: 's1',
      trade_date: '2025-09-01',
      trade_type: 'מכירה',
      transaction_type: 'מכירה',
      nv: '199.5',
      net_value_trade_currency: '220000',
      net_value_settlement_currency: '220000',
    });
    const result = calculateFifoCostBasis([buy, removal, sale], sale, Currency.Usd);
    expect(result.redeemedUnits).toBe(199.5);
    expect(result.missingUnits).toBe(0);
    expect(result.costForeign).toBeCloseTo(199_500);

    const holding = calculateFifoHolding([buy, removal], '2025-12-31', Currency.Usd);
    expect(holding.units).toBeCloseTo(199.5);
    expect(holding.costForeign).toBeCloseTo(199_500);
  });
});
