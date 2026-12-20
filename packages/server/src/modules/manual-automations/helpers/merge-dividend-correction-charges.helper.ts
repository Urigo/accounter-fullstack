import { formatCurrency } from '../../../shared/helpers/amount.js';
import {
  matchExecutionsToTransactions,
  transactionCashDates,
  type AccountTuple,
  type MatchableExecution,
  type MatchableTransaction,
} from '../../foreign-securities/helpers/match-security-executions.helper.js';
import {
  pairIncomeCorrections,
  type CancellableExecution,
} from '../../foreign-securities/helpers/security-cancellations.helper.js';
import { extractTransactionSecurityKeys } from '../../foreign-securities/helpers/security-key.helper.js';
import {
  getExpectedCommissionCharge,
  type CommissionExecution,
} from '../../ledger/helpers/foreign-securities-ledger.helper.js';
import type { MergeChargePlan } from './merge-charges-by-reference.helper.js';

/** Amounts closer than this are the same amount */
const MIN_AMOUNT = 0.005;

export type CorrectionExecution = MatchableExecution & CancellableExecution & CommissionExecution;

export type CorrectionTransaction = MatchableTransaction & { is_fee: boolean | null };

export type DividendCorrectionGroup<TExecution> = {
  cancellation: TExecution;
  repayment: TExecution;
  /** The cash of both, and the commission movements found for them */
  transactionIds: string[];
};

export type DividendCorrectionMergePlans<TExecution> = {
  groups: DividendCorrectionGroup<TExecution>[];
  plans: MergeChargePlan[];
  /** Why a correction was left as it is */
  skipped: string[];
};

const describeCorrection = (execution: CorrectionExecution) =>
  `the correction of ${execution.security} on ${execution.trade_date}`;

/**
 * Plans one charge for each correction of the tax withheld on a dividend or interest payment.
 *
 * The bank corrects the withholding by cancelling the payment and paying it again, on one posting
 * date (`pairIncomeCorrections`). Each of the two comes with a commission movement: the commission
 * of the cancelled payment refunded, and a new one charged. The accountant keeps the correction
 * where the bank booked it, so the cancellation, the re-payment and both commission movements go
 * into one charge, where the income cancels out and what is left is the change in the tax withheld.
 *
 * - The cash of the cancellation and of the re-payment is found the way the ledger finds it
 *   (`matchExecutionsToTransactions`). A correction whose cash is not both found is left alone.
 * - A commission movement is one the bank keys to the security (`extractTransactionSecurityKeys`),
 *   in the same account, on a day the correction's cash moved, for the commission the execution
 *   reports (`getExpectedCommissionCharge`). Each movement goes to one correction, so two
 *   corrections of different dividends on one day do not mix.
 * - `transactions` should hold every transaction of the charges involved: a charge that also holds
 *   anything else (an older charge where a correction was merged into the original dividend's) is
 *   reported, not merged, and has to be split by hand first.
 *
 * The base charge is the re-payment's.
 */
export function buildDividendCorrectionMergePlans<TExecution extends CorrectionExecution>(
  executions: readonly TExecution[],
  transactions: readonly CorrectionTransaction[],
  accountTuples: ReadonlyMap<string, AccountTuple>,
): DividendCorrectionMergePlans<TExecution> {
  const pairs = pairIncomeCorrections(executions);
  if (pairs.length === 0) {
    return { groups: [], plans: [], skipped: [] };
  }

  const mainTransactions = transactions.filter(transaction => !transaction.is_fee);
  const cashByExecutionId = matchExecutionsToTransactions(
    mainTransactions,
    executions,
    accountTuples,
  );
  const cashIds = new Set([...cashByExecutionId.values()].map(transaction => transaction.id));
  const takenCommissionIds = new Set<string>();

  const groups: DividendCorrectionGroup<TExecution>[] = [];
  const skipped: string[] = [];

  for (const { cancellation, repayment } of pairs) {
    const cancellationCash = cashByExecutionId.get(cancellation.id);
    const repaymentCash = cashByExecutionId.get(repayment.id);
    if (!cancellationCash || !repaymentCash) {
      skipped.push(
        `Left ${describeCorrection(cancellation)} as it is: the ${cancellationCash ? 're-payment' : 'cancellation'} has no matching bank transaction`,
      );
      continue;
    }

    const cashDates = new Set([
      ...transactionCashDates(cancellationCash),
      ...transactionCashDates(repaymentCash),
    ]);
    const commissionIds: string[] = [];
    for (const execution of [cancellation, repayment]) {
      const expected = getExpectedCommissionCharge(execution);
      if (!expected) {
        continue;
      }
      const account = accountTuples.get(
        (execution === cancellation ? cancellationCash : repaymentCash).account_id,
      );
      const fee = transactions
        .filter(
          transaction =>
            !cashIds.has(transaction.id) &&
            !takenCommissionIds.has(transaction.id) &&
            formatCurrency(transaction.currency, true) === expected.currency &&
            Math.abs(Number(transaction.amount) - expected.amount) < MIN_AMOUNT &&
            sameAccount(accountTuples.get(transaction.account_id), account) &&
            extractTransactionSecurityKeys(transaction).includes(execution.security) &&
            transactionCashDates(transaction).some(date => cashDates.has(date)),
        )
        // a row flagged as a fee first, then by id, so the pick does not depend on row order
        .sort((a, b) => Number(!!b.is_fee) - Number(!!a.is_fee) || a.id.localeCompare(b.id))[0];
      if (fee) {
        takenCommissionIds.add(fee.id);
        commissionIds.push(fee.id);
      }
    }

    groups.push({
      cancellation,
      repayment,
      transactionIds: [cancellationCash.id, repaymentCash.id, ...commissionIds],
    });
  }

  const transactionById = new Map(transactions.map(transaction => [transaction.id, transaction]));
  const chargeIdsOf = (group: DividendCorrectionGroup<TExecution>) => [
    ...new Set(group.transactionIds.map(id => transactionById.get(id)!.charge_id)),
  ];

  // a charge that two corrections reach would mix them
  const groupsByChargeId = new Map<string, number>();
  for (const group of groups) {
    for (const chargeId of chargeIdsOf(group)) {
      groupsByChargeId.set(chargeId, (groupsByChargeId.get(chargeId) ?? 0) + 1);
    }
  }

  const plans: MergeChargePlan[] = [];
  for (const group of groups) {
    const chargeIds = chargeIdsOf(group);
    const description = describeCorrection(group.cancellation);
    if (chargeIds.some(chargeId => groupsByChargeId.get(chargeId)! > 1)) {
      skipped.push(
        `Left ${description} as it is: one of its charges also holds another correction`,
      );
      continue;
    }
    const inGroup = new Set(group.transactionIds);
    const strangers = transactions.filter(
      transaction => chargeIds.includes(transaction.charge_id) && !inGroup.has(transaction.id),
    );
    if (strangers.length > 0) {
      skipped.push(
        `Left ${description} as it is: its charges also hold other transactions (${strangers.map(transaction => transaction.id).join(', ')}). Split those out of them first`,
      );
      continue;
    }
    if (chargeIds.length <= 1) {
      continue;
    }
    const baseChargeId = transactionById.get(group.transactionIds[1]!)!.charge_id;
    plans.push({
      reference: `${group.cancellation.security} ${group.cancellation.trade_date}`,
      baseChargeId,
      chargeIdsToMerge: chargeIds.filter(chargeId => chargeId !== baseChargeId).sort(),
    });
  }

  return { groups, plans, skipped };
}

function sameAccount(a: AccountTuple | undefined, b: AccountTuple | undefined): boolean {
  return (
    !!a &&
    !!b &&
    a.bankNumber === b.bankNumber &&
    a.branchNumber === b.branchNumber &&
    a.accountNumber === b.accountNumber
  );
}
