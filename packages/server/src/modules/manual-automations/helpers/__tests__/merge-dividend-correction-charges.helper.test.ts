import { describe, expect, it } from 'vitest';
import { SecurityTradeType } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AccountTuple } from '../../../foreign-securities/helpers/match-security-executions.helper.js';
import { tradeTypeToRaw } from '../../../foreign-securities/helpers/security-execution-enums.helper.js';
import {
  buildDividendCorrectionMergePlans,
  type CorrectionExecution,
  type CorrectionTransaction,
} from '../merge-dividend-correction-charges.helper.js';

const USD_LABEL = 'דולר ארה"ב';
const ILS_LABEL = 'שקל חדש';
const POSTING_DAY: TimelessDateString = '2025-03-19';
const ORIGINAL_DAY: TimelessDateString = '2024-11-04';
const ACCOUNT: AccountTuple = { bankNumber: 12, branchNumber: 600, accountNumber: 123_456 };
const ACCOUNT_TUPLES = new Map([
  ['account-usd', ACCOUNT],
  ['account-ils', ACCOUNT],
]);

function execution(
  id: string,
  overrides: Partial<CorrectionExecution> = {},
): CorrectionExecution {
  return {
    id,
    security: '7654321',
    bank_number: ACCOUNT.bankNumber,
    branch_number: ACCOUNT.branchNumber,
    account_number: ACCOUNT.accountNumber,
    trade_date: POSTING_DAY,
    value_date: POSTING_DAY,
    trade_type: tradeTypeToRaw[SecurityTradeType.DividendPayment],
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    trade_gross_value_trade_currency: '1000',
    net_value_trade_currency: '750',
    net_value_settlement_currency: '750',
    net_value_nis: '0',
    is_cancel_transaction: null,
    nv: '0',
    commissions_currency: ILS_LABEL,
    trade_commission_value_nis: '10',
    trade_commission_value_trade_currency: '0',
    ...overrides,
  };
}

/** A $1,000 dividend paid at 30% ($700) is cancelled and paid again at 25% ($750) */
function correction(prefix: string, security = '7654321') {
  return [
    execution(`${prefix}-cancellation`, {
      security,
      net_value_trade_currency: '-700',
      net_value_settlement_currency: '-700',
      trade_commission_value_nis: '-10',
      is_cancel_transaction: 'כן',
    }),
    execution(`${prefix}-repayment`, { security }),
  ];
}

function transaction(
  id: string,
  chargeId: string,
  amount: string,
  overrides: Partial<CorrectionTransaction> = {},
): CorrectionTransaction {
  return {
    id,
    charge_id: chargeId,
    amount,
    currency: 'USD',
    event_date: POSTING_DAY,
    debit_date: POSTING_DAY,
    debit_date_override: null,
    account_id: 'account-usd',
    source_description: 'דיבידנד 0007654321',
    source_reference: '99',
    is_fee: false,
    ...overrides,
  };
}

function commission(id: string, chargeId: string, amount: string, security = '7654321') {
  return transaction(id, chargeId, amount, {
    currency: 'ILS',
    account_id: 'account-ils',
    source_description:
      Number(amount) > 0 ? 'ביטול עמלה ני"ע CANC SEC FEE' : "ניעז עמ' תשלום FSEC PYMNT FEE",
    source_reference: security,
    is_fee: true,
  });
}

describe('buildDividendCorrectionMergePlans', () => {
  it('puts the cancellation, the re-payment and both commission movements into one charge', () => {
    const { plans, groups, skipped } = buildDividendCorrectionMergePlans(
      correction('a'),
      [
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
        commission('tx-refund', 'charge-refund', '10'),
        commission('tx-commission', 'charge-commission', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(skipped).toEqual([]);
    expect(groups.map(group => group.transactionIds)).toEqual([
      ['tx-cancellation', 'tx-repayment', 'tx-refund', 'tx-commission'],
    ]);
    expect(plans).toEqual([
      {
        reference: `7654321 ${POSTING_DAY}`,
        baseChargeId: 'charge-repayment',
        chargeIdsToMerge: ['charge-cancellation', 'charge-commission', 'charge-refund'],
      },
    ]);
  });

  it('does not mix the corrections of two dividends on the same date', () => {
    const { plans, skipped } = buildDividendCorrectionMergePlans(
      [...correction('a'), ...correction('b', '1111111')],
      [
        transaction('tx-a-cancellation', 'charge-a-cancellation', '-700'),
        transaction('tx-a-repayment', 'charge-a-repayment', '750'),
        commission('tx-a-refund', 'charge-a-refund', '10'),
        commission('tx-a-commission', 'charge-a-commission', '-10'),
        transaction('tx-b-cancellation', 'charge-b-cancellation', '-700', {
          source_description: 'דיבידנד 0001111111',
        }),
        transaction('tx-b-repayment', 'charge-b-repayment', '750', {
          source_description: 'דיבידנד 0001111111',
        }),
        commission('tx-b-refund', 'charge-b-refund', '10', '1111111'),
        commission('tx-b-commission', 'charge-b-commission', '-10', '1111111'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(skipped).toEqual([]);
    expect(plans).toEqual([
      {
        reference: `7654321 ${POSTING_DAY}`,
        baseChargeId: 'charge-a-repayment',
        chargeIdsToMerge: ['charge-a-cancellation', 'charge-a-commission', 'charge-a-refund'],
      },
      {
        reference: `1111111 ${POSTING_DAY}`,
        baseChargeId: 'charge-b-repayment',
        chargeIdsToMerge: ['charge-b-cancellation', 'charge-b-commission', 'charge-b-refund'],
      },
    ]);
  });

  it('plans nothing for a correction already in one charge', () => {
    const { plans, skipped, groups } = buildDividendCorrectionMergePlans(
      correction('a'),
      [
        transaction('tx-cancellation', 'charge-1', '-700'),
        transaction('tx-repayment', 'charge-1', '750'),
        commission('tx-refund', 'charge-1', '10'),
        commission('tx-commission', 'charge-1', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(groups).toHaveLength(1);
    expect(plans).toEqual([]);
    expect(skipped).toEqual([]);
  });

  it('leaves alone a cancellation with no re-payment beside it', () => {
    const [cancellation] = correction('a');
    const { plans, groups } = buildDividendCorrectionMergePlans(
      [cancellation!],
      [
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        commission('tx-refund', 'charge-refund', '10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(groups).toEqual([]);
    expect(plans).toEqual([]);
  });

  it('does not take a later payment of another gross as the re-payment', () => {
    const [cancellation] = correction('a');
    const other = execution('other-dividend', { trade_gross_value_trade_currency: '1200' });
    const { groups } = buildDividendCorrectionMergePlans(
      [cancellation!, other],
      [
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        transaction('tx-other', 'charge-other', '750'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(groups).toEqual([]);
  });

  it('reports, and does not merge, a correction whose charge holds the original dividend', () => {
    const original = execution('a-original', {
      trade_date: ORIGINAL_DAY,
      value_date: ORIGINAL_DAY,
      net_value_trade_currency: '700',
      net_value_settlement_currency: '700',
    });
    const { plans, skipped } = buildDividendCorrectionMergePlans(
      [original, ...correction('a')],
      [
        transaction('tx-original', 'charge-original', '700', {
          event_date: ORIGINAL_DAY,
          debit_date: ORIGINAL_DAY,
        }),
        transaction('tx-cancellation', 'charge-original', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
        commission('tx-refund', 'charge-original', '10'),
        commission('tx-commission', 'charge-repayment', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      `Left the correction of 7654321 on ${POSTING_DAY} as it is: its charges also hold other transactions (tx-original). Split those out of them first`,
    ]);
  });

  it('reports a correction whose cash is not found', () => {
    const { plans, skipped } = buildDividendCorrectionMergePlans(
      correction('a'),
      [transaction('tx-cancellation', 'charge-cancellation', '-700')],
      ACCOUNT_TUPLES,
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      `Left the correction of 7654321 on ${POSTING_DAY} as it is: the re-payment has no matching bank transaction`,
    ]);
  });
});
