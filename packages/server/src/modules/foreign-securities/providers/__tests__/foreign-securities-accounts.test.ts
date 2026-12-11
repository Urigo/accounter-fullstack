import { describe, expect, it } from 'vitest';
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

type OwnedBankAccount = {
  id: string;
  owner_id: string;
  account_number: string;
  bank_number: number;
  branch_number: number;
};

// Synthetic values only — never lifted from a real bank capture. A card has no
// financial_bank_accounts row, so it is not an owned bank account at all.
const ownedBankAccounts: OwnedBankAccount[] = [
  { id: MAIN, owner_id: OWNER, account_number: '100000', bank_number: 12, branch_number: 615 },
  { id: SECOND, owner_id: OWNER, account_number: '200000', bank_number: 12, branch_number: 615 },
  {
    id: NON_NUMERIC,
    owner_id: OWNER,
    account_number: 'IL-100000',
    bank_number: 12,
    branch_number: 615,
  },
];

function createProvider(extraAccounts: OwnedBankAccount[] = []) {
  const accounts = [...ownedBankAccounts, ...extraAccounts];
  const financialBankAccountsProvider = {
    getAllOwnedBankAccounts: () => Promise.resolve(accounts),
    getOwnedBankAccountByIdLoader: {
      loadMany: (ids: readonly string[]) =>
        Promise.resolve(ids.map(id => accounts.find(account => account.id === id))),
    },
  } as unknown as FinancialBankAccountsProvider;

  return new ForeignSecuritiesProvider(
    {} as never,
    {} as never,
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
    const byOwnedTuple = await createProvider([
      {
        id: OTHER_OWNER_MAIN,
        owner_id: OTHER_OWNER,
        account_number: '100000',
        bank_number: 12,
        branch_number: 615,
      },
    ]).getFinancialAccountIdsByOwnedTuple();
    const tuple = { bankNumber: 12, branchNumber: 615, accountNumber: 100_000 };

    expect(byOwnedTuple.get(ownedAccountKey(OWNER, tuple))).toBe(MAIN);
    expect(byOwnedTuple.get(ownedAccountKey(OTHER_OWNER, tuple))).toBe(OTHER_OWNER_MAIN);
  });

  it('gives each account its owner along with its triple', async () => {
    const tuples = await createProvider([
      {
        id: OTHER_OWNER_MAIN,
        owner_id: OTHER_OWNER,
        account_number: '100000',
        bank_number: 12,
        branch_number: 615,
      },
    ]).getAccountTuples([MAIN, OTHER_OWNER_MAIN]);

    expect(tuples.get(MAIN)).toEqual({
      ownerId: OWNER,
      bankNumber: 12,
      branchNumber: 615,
      accountNumber: 100_000,
    });
    expect(tuples.get(OTHER_OWNER_MAIN)?.ownerId).toBe(OTHER_OWNER);
  });

  it('round-trips with the forward lookup the account filter uses', async () => {
    const provider = createProvider();
    const tuples = await provider.getAccountTuples([MAIN, SECOND, CARD, NON_NUMERIC]);
    const byOwnedTuple = await provider.getFinancialAccountIdsByOwnedTuple();

    expect([...tuples.keys()].sort()).toEqual([MAIN, SECOND]);
    for (const [accountId, tuple] of tuples) {
      expect(byOwnedTuple.get(ownedAccountKey(tuple.ownerId, tuple))).toBe(accountId);
    }
  });
});
