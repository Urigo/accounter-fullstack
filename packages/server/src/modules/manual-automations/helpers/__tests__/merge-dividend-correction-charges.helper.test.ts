import { describe, expect, it } from 'vitest';
import { SecurityTradeType } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AccountTuple } from '../../../foreign-securities/helpers/match-security-executions.helper.js';
import { tradeTypeToRaw } from '../../../foreign-securities/helpers/security-execution-enums.helper.js';
import {
  buildDividendCorrectionPlans,
  type CorrectionExecution,
  type CorrectionTransaction,
} from '../merge-dividend-correction-charges.helper.js';

/*
 * A correction of the tax withheld on a dividend, as the bank books it. All values are made up.
 *
 * A $1,000 dividend paid on ORIGINAL_DAY at 30% ($700) is cancelled and paid again at 25% ($750),
 * both posted on POSTING_DAY. The bank keeps the original's trade and value dates on both; only
 * the settlement date is the posting day. Their cash is debited on the original day and posted on
 * the posting day. The commission of the cancelled payment comes back (a refund row the bank does
 * not flag as a fee) and is charged again, both posted on the posting day.
 */

const USD_LABEL = 'דולר ארה"ב';
const ILS_LABEL = 'שקל חדש';
const SECURITY = '7654321';
const POSTING_DAY: TimelessDateString = '2025-03-19';
const ORIGINAL_DAY: TimelessDateString = '2024-11-04';
const ACCOUNT: AccountTuple = { bankNumber: 12, branchNumber: 600, accountNumber: 123_456 };
const ACCOUNT_TUPLES = new Map([
  ['account-usd', ACCOUNT],
  ['account-ils', ACCOUNT],
]);

function execution(id: string, overrides: Partial<CorrectionExecution> = {}): CorrectionExecution {
  return {
    id,
    security: SECURITY,
    bank_number: ACCOUNT.bankNumber,
    branch_number: ACCOUNT.branchNumber,
    account_number: ACCOUNT.accountNumber,
    trade_date: ORIGINAL_DAY,
    value_date: ORIGINAL_DAY,
    settlement_date: POSTING_DAY,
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

/** The original payment: its id sorts before its correction's */
const original = (prefix: string, security = SECURITY) =>
  execution(`${prefix}-0-original`, {
    security,
    settlement_date: ORIGINAL_DAY,
    net_value_trade_currency: '700',
    net_value_settlement_currency: '700',
  });

function correction(prefix: string, security = SECURITY) {
  return [
    execution(`${prefix}-1-cancellation`, {
      security,
      net_value_trade_currency: '-700',
      net_value_settlement_currency: '-700',
      trade_commission_value_nis: '-10',
      is_cancel_transaction: 'כן',
    }),
    execution(`${prefix}-2-repayment`, { security }),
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
    debit_date: ORIGINAL_DAY,
    debit_date_override: null,
    account_id: 'account-usd',
    source_description: `דיבידנד 000${SECURITY}`,
    source_reference: '99',
    is_fee: false,
    ...overrides,
  };
}

/** A commission movement: a refund when positive (not flagged as a fee), a charge when negative */
function commission(
  id: string,
  chargeId: string,
  amount: string,
  overrides: Partial<CorrectionTransaction> = {},
) {
  const refund = Number(amount) > 0;
  return transaction(id, chargeId, amount, {
    currency: 'ILS',
    account_id: 'account-ils',
    debit_date: POSTING_DAY,
    source_description: refund ? 'ביטול עמלה ני"ע CANC SEC FEE' : "ניעז עמ' תשלום FSEC PYMNT FEE",
    source_reference: SECURITY,
    is_fee: !refund,
    ...overrides,
  });
}

const originalCash = (chargeId: string) =>
  transaction('tx-0-original', chargeId, '700', { event_date: ORIGINAL_DAY });
const originalCommission = (chargeId: string) =>
  commission('tx-0-original-commission', chargeId, '-10', {
    event_date: ORIGINAL_DAY,
    debit_date: ORIGINAL_DAY,
  });

describe('buildDividendCorrectionPlans', () => {
  it('merges the separate charges of a correction into the re-payment, and flags the refund as a fee', () => {
    const { plans, groups, skipped } = buildDividendCorrectionPlans(
      correction('a'),
      [
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
        commission('tx-refund', 'charge-commissions', '10'),
        commission('tx-commission', 'charge-commissions', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(skipped).toEqual([]);
    expect(groups.map(group => group.transactionIds)).toEqual([
      ['tx-cancellation', 'tx-repayment', 'tx-refund', 'tx-commission'],
    ]);
    expect(plans).toEqual([
      {
        reference: `${SECURITY} ${POSTING_DAY}`,
        baseChargeId: 'charge-repayment',
        chargeIdsToMerge: ['charge-cancellation', 'charge-commissions'],
        transactionIdsToMove: [],
        splitChargeIds: [],
        transactionIdsToFlagAsFee: ['tx-refund'],
      },
    ]);
  });

  it('never takes the original payment, which shares the trade date, for the re-payment', () => {
    const { groups } = buildDividendCorrectionPlans(
      [original('a'), ...correction('a')],
      [
        originalCash('charge-original'),
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(groups.map(group => [group.cancellation.id, group.repayment.id])).toEqual([
      ['a-1-cancellation', 'a-2-repayment'],
    ]);
  });

  it('moves a correction out of the charge of the original payment it was merged into', () => {
    const { plans, skipped } = buildDividendCorrectionPlans(
      [original('a'), ...correction('a')],
      [
        originalCash('charge-original'),
        originalCommission('charge-original'),
        transaction('tx-cancellation', 'charge-original', '-700'),
        transaction('tx-repayment', 'charge-original', '750'),
        commission('tx-refund', 'charge-commissions', '10'),
        commission('tx-commission', 'charge-commissions', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(skipped).toEqual([]);
    expect(plans).toEqual([
      {
        reference: `${SECURITY} ${POSTING_DAY}`,
        // no charge holds only the correction's cash: a new one is opened
        baseChargeId: null,
        chargeIdsToMerge: ['charge-commissions'],
        // the original's cash and commission stay where they are
        transactionIdsToMove: ['tx-cancellation', 'tx-repayment'],
        splitChargeIds: ['charge-original'],
        transactionIdsToFlagAsFee: ['tx-refund'],
      },
    ]);
  });

  it("keeps the re-payment's charge when only the cancellation was merged into the original's", () => {
    const { plans } = buildDividendCorrectionPlans(
      [original('a'), ...correction('a')],
      [
        originalCash('charge-original'),
        transaction('tx-cancellation', 'charge-original', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
        commission('tx-refund', 'charge-commissions', '10'),
        commission('tx-commission', 'charge-commissions', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(plans).toEqual([
      expect.objectContaining({
        baseChargeId: 'charge-repayment',
        chargeIdsToMerge: ['charge-commissions'],
        transactionIdsToMove: ['tx-cancellation'],
        splitChargeIds: ['charge-original'],
      }),
    ]);
  });

  it("does not take the original payment's commission, debited on its own day", () => {
    const { groups } = buildDividendCorrectionPlans(
      [original('a'), ...correction('a')],
      [
        originalCash('charge-original'),
        originalCommission('charge-original'),
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
        commission('tx-refund', 'charge-commissions', '10'),
        commission('tx-commission', 'charge-commissions', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(groups[0]?.commissionIds).toEqual(['tx-refund', 'tx-commission']);
  });

  it('does not mix the corrections of two securities posted on the same day', () => {
    const other = '1111111';
    const { plans, skipped } = buildDividendCorrectionPlans(
      [...correction('a'), ...correction('b', other)],
      [
        transaction('tx-a-cancellation', 'charge-a-cancellation', '-700'),
        transaction('tx-a-repayment', 'charge-a-repayment', '750'),
        commission('tx-a-refund', 'charge-a-commissions', '10'),
        commission('tx-a-commission', 'charge-a-commissions', '-10'),
        transaction('tx-b-cancellation', 'charge-b-cancellation', '-700', {
          source_description: `דיבידנד 000${other}`,
        }),
        transaction('tx-b-repayment', 'charge-b-repayment', '750', {
          source_description: `דיבידנד 000${other}`,
        }),
        commission('tx-b-refund', 'charge-b-commissions', '10', { source_reference: other }),
        commission('tx-b-commission', 'charge-b-commissions', '-10', { source_reference: other }),
      ],
      ACCOUNT_TUPLES,
    );

    expect(skipped).toEqual([]);
    expect(plans.map(plan => [plan.reference, plan.baseChargeId, plan.chargeIdsToMerge])).toEqual([
      [
        `${SECURITY} ${POSTING_DAY}`,
        'charge-a-repayment',
        ['charge-a-cancellation', 'charge-a-commissions'],
      ],
      [`${other} ${POSTING_DAY}`, 'charge-b-repayment', ['charge-b-cancellation', 'charge-b-commissions']],
    ]);
  });

  it('takes the commission pair of each correction of one security by its amount', () => {
    // two corrections of the same security, of payments with different commissions
    const second = correction('b').map(e =>
      execution(e.id, {
        ...e,
        trade_date: '2025-02-03',
        value_date: '2025-02-03',
        trade_gross_value_trade_currency: '2000',
        net_value_trade_currency: Number(e.net_value_trade_currency) < 0 ? '-1400' : '1500',
        net_value_settlement_currency: Number(e.net_value_trade_currency) < 0 ? '-1400' : '1500',
        trade_commission_value_nis: Number(e.trade_commission_value_nis) < 0 ? '-12' : '12',
      }),
    );
    const { groups } = buildDividendCorrectionPlans(
      [...correction('a'), ...second],
      [
        transaction('tx-a-cancellation', 'charge-a-cancellation', '-700'),
        transaction('tx-a-repayment', 'charge-a-repayment', '750'),
        transaction('tx-b-cancellation', 'charge-b-cancellation', '-1400', {
          debit_date: '2025-02-03',
        }),
        transaction('tx-b-repayment', 'charge-b-repayment', '1500', { debit_date: '2025-02-03' }),
        commission('tx-1-refund', 'charge-commissions-1', '12'),
        commission('tx-1-commission', 'charge-commissions-1', '-12'),
        commission('tx-2-refund', 'charge-commissions-2', '10'),
        commission('tx-2-commission', 'charge-commissions-2', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(groups.map(group => [group.cancellation.id, group.commissionIds])).toEqual([
      ['a-1-cancellation', ['tx-2-refund', 'tx-2-commission']],
      ['b-1-cancellation', ['tx-1-refund', 'tx-1-commission']],
    ]);
  });

  it('only flags the refund of a correction already in one charge, and then plans nothing', () => {
    const together = [
      transaction('tx-cancellation', 'charge-1', '-700'),
      transaction('tx-repayment', 'charge-1', '750'),
      commission('tx-refund', 'charge-1', '10'),
      commission('tx-commission', 'charge-1', '-10'),
    ];

    const first = buildDividendCorrectionPlans(correction('a'), together, ACCOUNT_TUPLES);
    expect(first.plans).toEqual([
      {
        reference: `${SECURITY} ${POSTING_DAY}`,
        baseChargeId: 'charge-1',
        chargeIdsToMerge: [],
        transactionIdsToMove: [],
        splitChargeIds: [],
        transactionIdsToFlagAsFee: ['tx-refund'],
      },
    ]);

    const flagged = together.map(t => ({ ...t, is_fee: t.id === 'tx-refund' ? true : t.is_fee }));
    const second = buildDividendCorrectionPlans(correction('a'), flagged, ACCOUNT_TUPLES);
    expect(second.groups).toHaveLength(1);
    expect(second.plans).toEqual([]);
    expect(second.skipped).toEqual([]);
  });

  it('puts the cash together when the commission movements are not there yet', () => {
    const { plans, skipped } = buildDividendCorrectionPlans(
      correction('a'),
      [
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(skipped).toEqual([]);
    expect(plans).toEqual([
      expect.objectContaining({
        baseChargeId: 'charge-repayment',
        chargeIdsToMerge: ['charge-cancellation'],
        transactionIdsToFlagAsFee: [],
      }),
    ]);
  });

  it('reports a correction with only one of its two commission movements', () => {
    const { plans, skipped } = buildDividendCorrectionPlans(
      correction('a'),
      [
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        transaction('tx-repayment', 'charge-repayment', '750'),
        commission('tx-commission', 'charge-commissions', '-10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      `Left the correction of ${SECURITY} posted on ${POSTING_DAY} as it is: found the new commission but not the refunded commission`,
    ]);
  });

  it('reports, and does not touch, a correction whose charge holds something else', () => {
    const { plans, skipped } = buildDividendCorrectionPlans(
      correction('a'),
      [
        transaction('tx-cancellation', 'charge-mixed', '-700'),
        transaction('tx-unrelated', 'charge-mixed', '-50', {
          source_description: 'some other payment',
          source_reference: '42',
        }),
        transaction('tx-repayment', 'charge-repayment', '750'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      `Left the correction of ${SECURITY} posted on ${POSTING_DAY} as it is: its charges also hold transactions of something else (tx-unrelated). Move those out of them first`,
    ]);
  });

  it('leaves alone a cancellation with no re-payment beside it', () => {
    const [cancellation] = correction('a');
    const { plans, groups } = buildDividendCorrectionPlans(
      [original('a'), cancellation!],
      [
        originalCash('charge-original'),
        transaction('tx-cancellation', 'charge-cancellation', '-700'),
        commission('tx-refund', 'charge-commissions', '10'),
      ],
      ACCOUNT_TUPLES,
    );

    expect(groups).toEqual([]);
    expect(plans).toEqual([]);
  });

  it('reports a correction whose cash is not found', () => {
    const { plans, skipped } = buildDividendCorrectionPlans(
      correction('a'),
      [transaction('tx-cancellation', 'charge-cancellation', '-700')],
      ACCOUNT_TUPLES,
    );

    expect(plans).toEqual([]);
    expect(skipped).toEqual([
      `Left the correction of ${SECURITY} posted on ${POSTING_DAY} as it is: the re-payment has no matching bank transaction`,
    ]);
  });
});
