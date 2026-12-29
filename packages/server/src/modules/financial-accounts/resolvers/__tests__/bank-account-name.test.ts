import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import type {
  IGetFinancialAccountsByOwnerIdsResult,
  IGetFinancialBankAccountsByIdsResult,
} from '../../types.js';
import { financialBankAccountsResolvers } from '../financial-bank-accounts.resolver.js';

/** The name of an account, given what is stored of it and of its bank details. */
async function nameOf(
  account: { account_name: string | null; account_number: string },
  details?: { bank_number: number },
): Promise<unknown> {
  const injector = {
    get: () => ({
      getFinancialBankAccountByIdLoader: {
        load: async () => details as IGetFinancialBankAccountsByIdsResult | undefined,
      },
    }),
  } as unknown as Injector;
  const resolve = financialBankAccountsResolvers.BankFinancialAccount?.name as unknown as (
    account: IGetFinancialAccountsByOwnerIdsResult,
    args: object,
    context: { injector: Injector },
  ) => Promise<unknown>;
  return resolve(
    { id: 'account', type: 'BANK_ACCOUNT', ...account } as IGetFinancialAccountsByOwnerIdsResult,
    {},
    { injector },
  );
}

describe('the name of a bank account', () => {
  it('is the one it was given', async () => {
    const named = { account_name: 'Savings', account_number: '123456' };
    expect(await nameOf(named, { bank_number: 12 })).toBe('Savings');
    expect(await nameOf(named)).toBe('Savings');
  });

  it('is its bank and number when it was given none', async () => {
    const nameless = { account_name: null, account_number: '123456' };
    expect(await nameOf(nameless, { bank_number: 12 })).toBe('12-123456');
  });

  it('is its number alone when its bank details are missing', async () => {
    expect(await nameOf({ account_name: null, account_number: '123456' })).toBe('123456');
  });
});
