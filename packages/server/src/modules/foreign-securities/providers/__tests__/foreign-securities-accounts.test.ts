import { describe, expect, it } from 'vitest';
import type { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import type { FinancialBankAccountsProvider } from '../../../financial-accounts/providers/financial-bank-accounts.provider.js';
import { ownedAccountKey } from '../../helpers/security-account.helper.js';
import { ForeignSecuritiesProvider } from '../foreign-securities.provider.js';

const MAIN = '00000000-0000-0000-0000-00000000a001';
const SECOND = '00000000-0000-0000-0000-00000000a002';
const CARD = '00000000-0000-0000-0000-00000000a003';
const NON_NUMERIC = '00000000-0000-0000-0000-00000000a004';
/** Another owner's account with the very same bank, branch and number as MAIN. */
const OTHER_OWNER_MAIN = '00000000-0000-0000-0000-00000000b001';

const OWNER = '00000000-0000-0000-0000-00000000c001';
const OTHER_OWNER = '00000000-0000-0000-0000-00000000c002';

// Synthetic values only — never lifted from a real bank capture.
const accounts = [
  { id: MAIN, account_number: '100000', owner_id: OWNER },
  { id: SECOND, account_number: '200000', owner_id: OWNER },
  // A card has no financial_bank_accounts row, so it can never stand for an execution's account.
  { id: CARD, account_number: '1234', owner_id: OWNER },
  { id: NON_NUMERIC, account_number: 'IL-100000', owner_id: OWNER },
];

const bankAccounts = [
  { id: MAIN, bank_number: 12, branch_number: 615 },
  { id: SECOND, bank_number: 12, branch_number: 615 },
  { id: NON_NUMERIC, bank_number: 12, branch_number: 615 },
];

function createProvider(
  extraAccounts: typeof accounts = [],
  extraBankAccounts: typeof bankAccounts = [],
) {
  const allAccounts = [...accounts, ...extraAccounts];
  const allBankAccounts = [...bankAccounts, ...extraBankAccounts];
  const financialAccountsProvider = {
    getAllFinancialAccounts: () => Promise.resolve(allAccounts),
    getFinancialAccountByAccountIDLoader: {
      load: (id: string) => Promise.resolve(allAccounts.find(account => account.id === id)),
    },
  } as unknown as FinancialAccountsProvider;
  const financialBankAccountsProvider = {
    getAllFinancialBankAccounts: () => Promise.resolve(allBankAccounts),
    getFinancialBankAccountByIdLoader: {
      load: (id: string) => Promise.resolve(allBankAccounts.find(account => account.id === id)),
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
  it("maps each owner's bank account triple back to its financial account", async () => {
    const byOwnedTuple = await createProvider().getFinancialAccountIdsByOwnedTuple();

    expect(Object.fromEntries(byOwnedTuple)).toEqual({
      [`${OWNER}:12-615-100000`]: MAIN,
      [`${OWNER}:12-615-200000`]: SECOND,
    });
  });

  it("keeps two owners' accounts with the same bank, branch and number apart", async () => {
    const byOwnedTuple = await createProvider(
      [{ id: OTHER_OWNER_MAIN, account_number: '100000', owner_id: OTHER_OWNER }],
      [{ id: OTHER_OWNER_MAIN, bank_number: 12, branch_number: 615 }],
    ).getFinancialAccountIdsByOwnedTuple();
    const tuple = { bankNumber: 12, branchNumber: 615, accountNumber: 100_000 };

    expect(byOwnedTuple.get(ownedAccountKey(OWNER, tuple))).toBe(MAIN);
    expect(byOwnedTuple.get(ownedAccountKey(OTHER_OWNER, tuple))).toBe(OTHER_OWNER_MAIN);
  });

  it('round-trips with the forward lookup the account filter uses', async () => {
    const provider = createProvider();
    const tuples = await provider.getAccountTuples([MAIN, SECOND, CARD, NON_NUMERIC]);
    const byOwnedTuple = await provider.getFinancialAccountIdsByOwnedTuple();

    expect([...tuples.keys()].sort()).toEqual([MAIN, SECOND]);
    for (const [accountId, tuple] of tuples) {
      expect(byOwnedTuple.get(ownedAccountKey(OWNER, tuple))).toBe(accountId);
    }
  });
});
