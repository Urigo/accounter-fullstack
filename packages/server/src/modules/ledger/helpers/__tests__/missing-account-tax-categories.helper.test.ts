import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import type { IGetFinancialAccountsByOwnerIdsResult } from '../../../financial-accounts/types.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { getMissingFinancialAccountTaxCategories } from '../missing-account-tax-categories.helper.js';
import {
  getFinancialAccountNonTradableTaxCategoryId,
  getFinancialAccountTaxCategoryId,
  LedgerError,
  missingFinancialAccountNonTradableTaxCategoryMessage,
  missingFinancialAccountTaxCategoryMessage,
} from '../utils.helper.js';

// All IDs, names and numbers below are made up.

function account(
  overrides: Partial<IGetFinancialAccountsByOwnerIdsResult> = {},
): IGetFinancialAccountsByOwnerIdsResult {
  return {
    id: 'account-broker',
    account_number: 'U1234567',
    account_name: 'Broker',
    private_business: 'business',
    owner: 'owner',
    type: 'FOREIGN_SECURITIES',
    ...overrides,
  } as IGetFinancialAccountsByOwnerIdsResult;
}

function mockInjector(params: {
  ownerAccounts: IGetFinancialAccountsByOwnerIdsResult[];
  otherAccounts?: IGetFinancialAccountsByOwnerIdsResult[];
  transactionAccountIds?: string[];
}): Injector {
  const all = [...params.ownerAccounts, ...(params.otherAccounts ?? [])];
  const providers = new Map<unknown, unknown>([
    [
      FinancialAccountsProvider,
      {
        getFinancialAccountsByOwnerIdLoader: { load: async () => params.ownerAccounts },
        getFinancialAccountByAccountIDLoader: {
          load: async (id: string) => all.find(candidate => candidate.id === id),
        },
      },
    ],
    [
      TransactionsProvider,
      {
        transactionsByChargeIDLoader: {
          load: async () =>
            (params.transactionAccountIds ?? []).map(accountId => ({ account_id: accountId })),
        },
      },
    ],
    [
      TaxCategoriesProvider,
      { taxCategoryByFinancialAccountIdsAndCurrenciesLoader: { load: async () => undefined } },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

const charge = { id: 'charge', owner_id: 'owner' };

describe('missingFinancialAccountTaxCategoryMessage', () => {
  it('names the account and its number', () => {
    expect(missingFinancialAccountTaxCategoryMessage(account(), Currency.Usd)).toBe(
      'Financial account "Broker" (U1234567) is missing a tax category for USD',
    );
  });

  it('falls back to the number for an unnamed account', () => {
    expect(
      missingFinancialAccountTaxCategoryMessage(account({ account_name: null }), Currency.Eur),
    ).toBe('Financial account "U1234567" is missing a tax category for EUR');
  });
});

describe('getFinancialAccountTaxCategoryId', () => {
  it('reports the missing tax category by the account name, not its ID', async () => {
    const injector = mockInjector({ ownerAccounts: [account()] });

    const result = getFinancialAccountTaxCategoryId(injector, {
      account_id: 'account-broker',
      currency: Currency.Usd,
    });

    await expect(result).rejects.toBeInstanceOf(LedgerError);
    await expect(result).rejects.toThrow(
      'Financial account "Broker" (U1234567) is missing a tax category for USD',
    );
  });
});

describe('getFinancialAccountNonTradableTaxCategoryId', () => {
  it('reports the missing non-tradable tax category by the account name', async () => {
    const injector = mockInjector({ ownerAccounts: [account()] });

    const result = getFinancialAccountNonTradableTaxCategoryId(injector, {
      account_id: 'account-broker',
      currency: Currency.Usd,
    });

    await expect(result).rejects.toBeInstanceOf(LedgerError);
    await expect(result).rejects.toThrow(
      'Financial account "Broker" (U1234567) is missing a Long-Term Investments tax category for USD',
    );
  });
});

describe('getMissingFinancialAccountTaxCategories', () => {
  it('finds the account and currency behind a reported error', async () => {
    const broker = account();
    const injector = mockInjector({ ownerAccounts: [broker, account({ id: 'other', account_number: 'U7654321' })] });

    const missing = await getMissingFinancialAccountTaxCategories(injector, charge, [
      'Business "Acme" is unbalanced',
      missingFinancialAccountTaxCategoryMessage(broker, Currency.Usd),
    ]);

    expect(missing).toEqual([
      { account: broker, currency: Currency.Usd, ownerId: 'owner', nonTradable: false },
    ]);
  });

  it("matches a transaction's account owned by another business", async () => {
    const foreign = account({ id: 'account-foreign', account_name: 'Foreign', owner: 'other' });
    const injector = mockInjector({
      ownerAccounts: [],
      otherAccounts: [foreign],
      transactionAccountIds: ['account-foreign'],
    });

    const missing = await getMissingFinancialAccountTaxCategories(injector, charge, [
      missingFinancialAccountTaxCategoryMessage(foreign, Currency.Gbp),
    ]);

    expect(missing).toEqual([
      { account: foreign, currency: Currency.Gbp, ownerId: 'other', nonTradable: false },
    ]);
  });

  it('tells a missing non-tradable tax category from a missing tax category', async () => {
    const broker = account();
    const injector = mockInjector({ ownerAccounts: [broker] });

    const missing = await getMissingFinancialAccountTaxCategories(injector, charge, [
      missingFinancialAccountNonTradableTaxCategoryMessage(broker, Currency.Usd),
    ]);

    expect(missing).toEqual([
      { account: broker, currency: Currency.Usd, ownerId: 'owner', nonTradable: true },
    ]);
  });

  it('reports nothing the ledger did not report', async () => {
    const injector = mockInjector({ ownerAccounts: [account()] });

    expect(
      await getMissingFinancialAccountTaxCategories(injector, charge, [
        'Business "Acme" is unbalanced',
      ]),
    ).toEqual([]);
    expect(await getMissingFinancialAccountTaxCategories(injector, charge, [])).toEqual([]);
  });
});
