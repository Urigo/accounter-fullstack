import type { IGetTransactionsByChargeIdsResult } from '../../transactions/types.js';

export { identifyInterestTransactionIds } from '../../bank-deposits/helpers/bank-deposit-interest.helper.js';

/**
 * Splits a bank-deposit charge's transactions into the principal movement (the largest one, the
 * same rule as the deposit timeline) and the rest, which are booked as interest. Returns undefined
 * for a charge with no transactions.
 */
export function splitBankDepositTransactions(
  transactions: readonly IGetTransactionsByChargeIdsResult[],
):
  | {
      mainTransaction: IGetTransactionsByChargeIdsResult;
      interestTransactions: IGetTransactionsByChargeIdsResult[];
    }
  | undefined {
  if (!transactions.length) {
    return undefined;
  }
  const [mainTransaction, interestTransactions] = transactions.reduce(
    (
      [mainTransaction, interestTransactions]: [
        IGetTransactionsByChargeIdsResult,
        IGetTransactionsByChargeIdsResult[],
      ],
      current,
    ) => {
      if (mainTransaction.id === current.id) {
        return [mainTransaction, interestTransactions];
      }
      return Math.abs(Number(current.amount)) > Math.abs(Number(mainTransaction.amount))
        ? [current, [mainTransaction, ...interestTransactions]]
        : [mainTransaction, [current, ...interestTransactions]];
    },
    [transactions[0]!, []],
  );
  return { mainTransaction, interestTransactions };
}
