import { describe, expect, it } from 'vitest';
import type { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import type { FinancialBankAccountsProvider } from '../../../financial-accounts/providers/financial-bank-accounts.provider.js';
import { ForeignSecuritiesProvider } from '../foreign-securities.provider.js';

const MAIN = '00000000-0000-0000-0000-00000000a001';
const SECOND = '00000000-0000-0000-0000-00000000a002';
const CARD = '00000000-0000-0000-0000-00000000a003';
const NON_NUMERIC = '00000000-0000-0000-0000-00000000a004';

const accounts = [
  { id: MAIN, account_number: '100000' },
  { id: SECOND, account_number: '200000' },
  // A card has no financial_bank_accounts row, so it can never stand for an execution's account.
  { id: CARD, account_number: '1234' },
  { id: NON_NUMERIC, account_number: 'IL-100000' },
];

const bankAccounts = [
  { id: MAIN, bank_number: 12, branch_number: 615 },
  { id: SECOND, bank_number: 12, branch_number: 615 },
  { id: NON_NUMERIC, bank_number: 12, branch_number: 615 },
];

function createProvider() {
  const financialAccountsProvider = {
    getAllFinancialAccounts: () => Promise.resolve(accounts),
    getFinancialAccountByAccountIDLoader: {
      load: (id: string) => Promise.resolve(accounts.find(account => account.id === id)),
    },
  } as unknown as FinancialAccountsProvider;
  const financialBankAccountsProvider = {
    getAllFinancialBankAccounts: () => Promise.resolve(bankAccounts),
    getFinancialBankAccountByIdLoader: {
      load: (id: string) => Promise.resolve(bankAccounts.find(account => account.id === id)),
    },
  } as unknown as FinancialBankAccountsProvider;

  return new ForeignSecuritiesProvider(
    {} as never,
    {} as never,
    financialAccountsProvider,
    financialBankAccountsProvider,
    {} as never,
  );
}

describe('ForeignSecuritiesProvider account resolution', () => {
  it('maps each bank account triple back to its financial account', async () => {
    const byTuple = await createProvider().getFinancialAccountIdsByTuple();

    expect(Object.fromEntries(byTuple)).toEqual({
      '12-615-100000': MAIN,
      '12-615-200000': SECOND,
    });
  });

  it('round-trips with the forward lookup the account filter uses', async () => {
    const provider = createProvider();
    const tuples = await provider.getAccountTuples([MAIN, SECOND, CARD, NON_NUMERIC]);
    const byTuple = await provider.getFinancialAccountIdsByTuple();

    expect([...tuples.keys()].sort()).toEqual([MAIN, SECOND]);
    for (const [accountId, tuple] of tuples) {
      expect(
        byTuple.get(`${tuple.bankNumber}-${tuple.branchNumber}-${tuple.accountNumber}`),
      ).toBe(accountId);
    }
  });
});
