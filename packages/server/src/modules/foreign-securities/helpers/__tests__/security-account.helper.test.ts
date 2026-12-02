import { describe, expect, it } from 'vitest';
import {
  accountTupleKey,
  distinctExecutionAccountKeys,
  executionAccountKey,
  filterExecutionsByAccount,
} from '../security-account.helper.js';

const execution = (id: string, branch: number, account: number) => ({
  id,
  bank_number: 12,
  branch_number: branch,
  account_number: account,
});

describe('account keys', () => {
  it('keys a tuple and an execution of the same account alike', () => {
    expect(executionAccountKey(execution('a', 615, 100_000))).toBe(
      accountTupleKey({ bankNumber: 12, branchNumber: 615, accountNumber: 100_000 }),
    );
  });

  it('tells apart the same account number at another branch', () => {
    expect(executionAccountKey(execution('a', 615, 100_000))).not.toBe(
      executionAccountKey(execution('b', 616, 100_000)),
    );
  });
});

describe('filterExecutionsByAccount', () => {
  it("keeps one account's executions, in order", () => {
    const executions = [
      execution('first', 615, 100_000),
      execution('other', 615, 200_000),
      execution('second', 615, 100_000),
    ];

    const filtered = filterExecutionsByAccount(executions, {
      bankNumber: 12,
      branchNumber: 615,
      accountNumber: 100_000,
    });

    expect(filtered.map(row => row.id)).toEqual(['first', 'second']);
  });

  it('is empty for an account nothing was traded in', () => {
    expect(
      filterExecutionsByAccount([execution('a', 615, 100_000)], {
        bankNumber: 10,
        branchNumber: 615,
        accountNumber: 100_000,
      }),
    ).toEqual([]);
  });
});

describe('distinctExecutionAccountKeys', () => {
  it('lists each account once', () => {
    const keys = distinctExecutionAccountKeys([
      execution('a', 615, 100_000),
      execution('b', 615, 100_000),
      execution('c', 615, 200_000),
    ]);

    expect([...keys].sort()).toEqual(['12-615-100000', '12-615-200000']);
  });
});
