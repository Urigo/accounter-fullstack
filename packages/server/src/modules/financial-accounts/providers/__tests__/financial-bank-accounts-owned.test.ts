import { describe, expect, it } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { FinancialBankAccountsProvider } from '../financial-bank-accounts.provider.js';

const OWNER_A = '00000000-0000-0000-0000-00000000c001';
const OWNER_B = '00000000-0000-0000-0000-00000000c002';
const ACCOUNT_A = '00000000-0000-0000-0000-00000000a001';
const ACCOUNT_B = '00000000-0000-0000-0000-00000000b001';

// Synthetic values only: two businesses in one read scope, each with an account of the same bank,
// branch and number.
const rows = [
  { id: ACCOUNT_A, owner_id: OWNER_A, account_number: '100000', bank_number: 12, branch_number: 615 },
  { id: ACCOUNT_B, owner_id: OWNER_B, account_number: '100000', bank_number: 12, branch_number: 615 },
];

function createProvider() {
  const queries: string[] = [];
  const db = {
    query: async (text: string) => {
      queries.push(text);
      return { rows, rowCount: rows.length };
    },
  } as unknown as TenantAwareDBClient;
  return {
    provider: new FinancialBankAccountsProvider(db, {} as AdminContextProvider),
    queries,
  };
}

describe('FinancialBankAccountsProvider owned bank accounts', () => {
  it('gives every bank account with its owner, reading once per request', async () => {
    const { provider, queries } = createProvider();

    const first = await provider.getAllOwnedBankAccounts();
    const second = await provider.getAllOwnedBankAccounts();

    expect(first.map(account => [account.id, account.owner_id])).toEqual([
      [ACCOUNT_A, OWNER_A],
      [ACCOUNT_B, OWNER_B],
    ]);
    expect(second).toBe(first);
    expect(queries).toHaveLength(1);
  });

  it('serves a single account from the full read without asking again', async () => {
    const { provider, queries } = createProvider();

    await provider.getAllOwnedBankAccounts();
    const account = await provider.getOwnedBankAccountByIdLoader.load(ACCOUNT_B);

    expect(account?.owner_id).toBe(OWNER_B);
    expect(queries).toHaveLength(1);
  });

  it('reads again once an account is invalidated', async () => {
    const { provider, queries } = createProvider();

    await provider.getAllOwnedBankAccounts();
    provider.invalidateById(ACCOUNT_A);
    await provider.getAllOwnedBankAccounts();

    expect(queries).toHaveLength(2);
  });
});
