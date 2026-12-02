import type { AccountTuple } from './match-security-executions.helper.js';

/** The account columns every execution row carries, stamped from the account it was scraped for */
export type AccountedExecution = {
  bank_number: number;
  branch_number: number;
  account_number: number;
};

/** One key per bank/branch/account triple, the same shape the cost-basis helper keys lots by */
export const accountTupleKey = (tuple: AccountTuple): string =>
  `${tuple.bankNumber}-${tuple.branchNumber}-${tuple.accountNumber}`;

export const executionAccountKey = (execution: AccountedExecution): string =>
  accountTupleKey({
    bankNumber: execution.bank_number,
    branchNumber: execution.branch_number,
    accountNumber: execution.account_number,
  });

/**
 * The executions of one account, order preserved — `calculateSecurityPosition` reads its currency
 * off the first one, so the slice must stay chronological.
 */
export function filterExecutionsByAccount<T extends AccountedExecution>(
  executions: readonly T[],
  account: AccountTuple,
): T[] {
  const key = accountTupleKey(account);
  return executions.filter(execution => executionAccountKey(execution) === key);
}

/** The distinct account keys the executions were traded in */
export function distinctExecutionAccountKeys(
  executions: Iterable<AccountedExecution>,
): Set<string> {
  const keys = new Set<string>();
  for (const execution of executions) {
    keys.add(executionAccountKey(execution));
  }
  return keys;
}
