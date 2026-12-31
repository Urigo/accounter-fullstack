import { formatCurrency } from '../../../shared/helpers/amount.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  matchExecutionsToTransactions,
  type AccountTuple,
  type MatchableExecution,
  type MatchableTransaction,
} from '../../foreign-securities/helpers/match-security-executions.helper.js';
import {
  pairIncomeCorrections,
  postingDate,
  type CancellableExecution,
} from '../../foreign-securities/helpers/security-cancellations.helper.js';
import { extractTransactionSecurityKeys } from '../../foreign-securities/helpers/security-key.helper.js';
import {
  getExpectedCommissionCharge,
  type CommissionExecution,
} from '../../ledger/helpers/foreign-securities-ledger.helper.js';

/** Amounts closer than this are the same amount */
const MIN_AMOUNT = 0.005;

export type CorrectionExecution = MatchableExecution & CancellableExecution & CommissionExecution;

export type CorrectionTransaction = MatchableTransaction & { is_fee: boolean | null };

/** The movements of one correction: its cash and, when found, its two commission movements */
export type DividendCorrectionGroup<TExecution> = {
  cancellation: TExecution;
  repayment: TExecution;
  /** The day the bank posted the correction */
  postingDate: TimelessDateString;
  /** The cash of the cancellation and of the re-payment, then the commission movements */
  transactionIds: string[];
  /** The commission movements: the refund of the cancelled commission, and the new one */
  commissionIds: string[];
};

/** What to do to put one correction into one charge */
export type DividendCorrectionPlan = {
  /** The security and the posting date, to name the correction */
  reference: string;
  /** The charge that holds the correction afterwards; null when a new one is to be opened */
  baseChargeId: string | null;
  /** Charges that hold nothing but movements of the correction: merged into the base charge */
  chargeIdsToMerge: string[];
  /**
   * Movements of the correction in a charge that also holds other movements of the security (the
   * original payment, when the correction was once merged into its charge): moved to the base
   * charge, and the charge keeps the rest
   */
  transactionIdsToMove: string[];
  /** The charges those movements are moved out of */
  splitChargeIds: string[];
  /** Commission movements not flagged as fees yet (the bank's refund rows usually are not) */
  transactionIdsToFlagAsFee: string[];
};

export type DividendCorrectionPlans<TExecution> = {
  groups: DividendCorrectionGroup<TExecution>[];
  /** Only corrections with something left to do */
  plans: DividendCorrectionPlan[];
  /** Why a correction was left as it is */
  skipped: string[];
};

const describeCorrection = (execution: CorrectionExecution) =>
  `the correction of ${execution.security} posted on ${postingDate(execution)}`;

/**
 * Plans one charge for each correction of the tax withheld on a dividend or interest payment.
 *
 * The bank corrects the withholding by cancelling the payment and paying it again, both posted on
 * one day and both under the original payment's trade date (`pairIncomeCorrections`). Each comes
 * with a commission movement in the commission currency: the commission of the cancelled payment
 * refunded (a positive amount), and the same commission charged on the re-payment. The accountant
 * keeps the correction on the posting date, with the cancellation, the re-payment and both
 * commission movements in one charge, where the income cancels out and what is left is the change
 * in the tax withheld.
 *
 * - The cash of the cancellation and of the re-payment is found the way the ledger finds it
 *   (`matchExecutionsToTransactions`). A correction whose cash is not both found is left alone.
 * - A commission movement is one the bank keys to the security (`extractTransactionSecurityKeys`),
 *   in the same account, moved on the posting day, for the commission the execution reports
 *   (`getExpectedCommissionCharge`): the refund for the cancellation, the charge for the
 *   re-payment. The bank books both in one place, so a refund and a charge that share a charge are
 *   taken together first. When neither is found the cash is still put together (the commissions
 *   then net to zero against what the bank reports); when only one is, the correction is reported.
 * - `transactions` should hold every transaction of the charges involved. A charge holding only
 *   movements of the correction is merged. A charge that also holds other movements of the same
 *   security, or of other corrections, keeps those: the correction's movements are moved out of it
 *   (that is how an older charge where the correction was merged into the original payment's is
 *   split). A charge that holds anything else is reported, not touched.
 *
 * The base charge is the re-payment's cash charge, else the cancellation's, when it holds only
 * movements of the correction; otherwise a new charge is to be opened.
 */
export function buildDividendCorrectionPlans<TExecution extends CorrectionExecution>(
  executions: readonly TExecution[],
  transactions: readonly CorrectionTransaction[],
  accountTuples: ReadonlyMap<string, AccountTuple>,
): DividendCorrectionPlans<TExecution> {
  const pairs = pairIncomeCorrections(executions);
  if (pairs.length === 0) {
    return { groups: [], plans: [], skipped: [] };
  }

  const cashByExecutionId = matchExecutionsToTransactions(
    transactions.filter(transaction => !transaction.is_fee),
    executions,
    accountTuples,
  );
  const cashIds = new Set([...cashByExecutionId.values()].map(transaction => transaction.id));
  const takenCommissionIds = new Set<string>();

  const groups: DividendCorrectionGroup<TExecution>[] = [];
  const skipped: string[] = [];

  for (const { cancellation, repayment } of pairs) {
    const description = describeCorrection(cancellation);
    const cancellationCash = cashByExecutionId.get(cancellation.id);
    const repaymentCash = cashByExecutionId.get(repayment.id);
    if (!cancellationCash || !repaymentCash) {
      skipped.push(
        `Left ${description} as it is: the ${cancellationCash ? 're-payment' : 'cancellation'} has no matching bank transaction`,
      );
      continue;
    }

    // The cash of a correction is debited on the original payment's day and posted on the
    // correction's, so only the posting day (and the cash's own event day) is looked at: the
    // commission of the original payment, debited on its day, is not taken
    const commissionDays = new Set(
      [postingDate(cancellation), cancellationCash.event_date, repaymentCash.event_date].filter(
        (date): date is TimelessDateString => date != null,
      ),
    );
    const candidatesFor = (execution: TExecution, cash: CorrectionTransaction) => {
      const expected = getExpectedCommissionCharge(execution);
      if (!expected) {
        return null;
      }
      const account = accountTuples.get(cash.account_id);
      return transactions
        .filter(
          transaction =>
            !cashIds.has(transaction.id) &&
            !takenCommissionIds.has(transaction.id) &&
            formatCurrency(transaction.currency, true) === expected.currency &&
            Math.abs(Number(transaction.amount) - expected.amount) < MIN_AMOUNT &&
            sameAccount(accountTuples.get(transaction.account_id), account) &&
            extractTransactionSecurityKeys(transaction).includes(execution.security) &&
            [
              transaction.event_date,
              transaction.debit_date_override ?? transaction.debit_date,
            ].some(date => date != null && commissionDays.has(date)),
        )
        .sort((a, b) => a.id.localeCompare(b.id));
    };
    const refunds = candidatesFor(cancellation, cancellationCash);
    const charges = candidatesFor(repayment, repaymentCash);

    const commissionIds: string[] = [];
    if (refunds && charges) {
      const together = refunds.flatMap(refund =>
        charges
          .filter(charge => charge.charge_id === refund.charge_id)
          .map(charge => [refund, charge] as const),
      );
      const [refund, charge] = together[0] ?? [refunds[0], charges[0]];
      if (!!refund !== !!charge) {
        skipped.push(
          `Left ${description} as it is: found the ${refund ? 'refunded commission' : 'new commission'} but not the ${refund ? 'new commission' : 'refunded commission'}`,
        );
        continue;
      }
      if (refund && charge) {
        commissionIds.push(refund.id, charge.id);
      }
    } else {
      // one of the two reports no commission: take what the other reports, if it is there
      const found = (refunds ?? charges)?.[0];
      if (found) {
        commissionIds.push(found.id);
      }
    }
    for (const id of commissionIds) {
      takenCommissionIds.add(id);
    }

    groups.push({
      cancellation,
      repayment,
      postingDate: postingDate(cancellation),
      transactionIds: [cancellationCash.id, repaymentCash.id, ...commissionIds],
      commissionIds,
    });
  }

  const transactionById = new Map(transactions.map(transaction => [transaction.id, transaction]));
  const transactionsByChargeId = new Map<string, CorrectionTransaction[]>();
  for (const transaction of transactions) {
    const list = transactionsByChargeId.get(transaction.charge_id) ?? [];
    list.push(transaction);
    transactionsByChargeId.set(transaction.charge_id, list);
  }
  const groupedIds = new Set(groups.flatMap(group => group.transactionIds));

  const plans: DividendCorrectionPlan[] = [];
  for (const group of groups) {
    const description = describeCorrection(group.cancellation);
    const security = group.cancellation.security;
    const inGroup = new Set(group.transactionIds);
    const chargeIds = [
      ...new Set(group.transactionIds.map(id => transactionById.get(id)!.charge_id)),
    ];

    const wholeChargeIds: string[] = [];
    const splitChargeIds: string[] = [];
    const strangers: string[] = [];
    for (const chargeId of chargeIds) {
      const others = (transactionsByChargeId.get(chargeId) ?? []).filter(
        transaction => !inGroup.has(transaction.id),
      );
      if (others.length === 0) {
        wholeChargeIds.push(chargeId);
        continue;
      }
      splitChargeIds.push(chargeId);
      strangers.push(
        ...others
          .filter(
            transaction =>
              !groupedIds.has(transaction.id) &&
              !extractTransactionSecurityKeys(transaction).includes(security),
          )
          .map(transaction => transaction.id),
      );
    }
    if (strangers.length > 0) {
      skipped.push(
        `Left ${description} as it is: its charges also hold transactions of something else (${strangers.join(', ')}). Move those out of them first`,
      );
      continue;
    }

    const cashChargeIds = group.transactionIds
      .slice(0, 2)
      .reverse()
      .map(id => transactionById.get(id)!.charge_id);
    const baseChargeId = cashChargeIds.find(chargeId => wholeChargeIds.includes(chargeId)) ?? null;
    const plan: DividendCorrectionPlan = {
      reference: `${security} ${group.postingDate}`,
      baseChargeId,
      chargeIdsToMerge: wholeChargeIds.filter(chargeId => chargeId !== baseChargeId).sort(),
      transactionIdsToMove: group.transactionIds.filter(id =>
        splitChargeIds.includes(transactionById.get(id)!.charge_id),
      ),
      splitChargeIds: splitChargeIds.sort(),
      transactionIdsToFlagAsFee: group.commissionIds.filter(id => !transactionById.get(id)!.is_fee),
    };
    if (
      plan.chargeIdsToMerge.length > 0 ||
      plan.transactionIdsToMove.length > 0 ||
      plan.transactionIdsToFlagAsFee.length > 0
    ) {
      plans.push(plan);
    }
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
