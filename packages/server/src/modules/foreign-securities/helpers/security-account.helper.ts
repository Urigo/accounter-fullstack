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

/**
 * Keys an account by tenant too: a bank/branch/account triple only identifies an account within
 * one owner, and a read scope that spans several businesses can hold the same triple under each.
 */
export const ownedAccountKey = (ownerId: string, tuple: AccountTuple): string =>
  `${ownerId}:${accountTupleKey(tuple)}`;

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

/** The account an execution was traded in, keyed by `ownedAccountKey` under the given owner */
export const ownedExecutionAccountKey = (ownerId: string, execution: AccountedExecution): string =>
  ownedAccountKey(ownerId, {
    bankNumber: execution.bank_number,
    branchNumber: execution.branch_number,
    accountNumber: execution.account_number,
  });
