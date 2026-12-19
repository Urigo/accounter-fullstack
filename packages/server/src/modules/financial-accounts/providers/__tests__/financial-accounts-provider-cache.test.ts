import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { FinancialAccountsProvider } from '../financial-accounts.provider.js';
import { FinancialAccountsTaxCategoriesProvider } from '../financial-accounts-tax-categories.provider.js';
import { FinancialBankAccountsProvider } from '../financial-bank-accounts.provider.js';

function makeDb() {
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });
  const query = vi.fn(async (text: string) => {
    if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)) {
      await writeGate();
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
  return {
    db: { query } as unknown as TenantAwareDBClient,
    query,
    releaseWrite: () => releaseWrite?.(),
  };
}

function makeAdminContextProvider() {
  return {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;
}

async function waitForWrite(query: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => {
    expect(
      query.mock.calls.some(([text]) => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(String(text))),
    ).toBe(true);
  });
}

describe('financial-accounts providers cache invalidation', () => {
  it('deleteFinancialAccount invalidates only after the delete resolves', async () => {
    const { db, query, releaseWrite } = makeDb();
    const provider = new FinancialAccountsProvider(db, makeAdminContextProvider());
    const spy = vi.spyOn(provider, 'invalidateById');

    const pending = provider.deleteFinancialAccount({
      financialAccountId: 'account-1',
    } as never);
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledWith('account-1');
  });

  it('insertFinancialAccounts clears the cache only after the insert resolves', async () => {
    const { db, query, releaseWrite } = makeDb();
    const provider = new FinancialAccountsProvider(db, makeAdminContextProvider());
    const spy = vi.spyOn(provider, 'clearCache');

    const pending = provider.insertFinancialAccounts({
      bankAccounts: [{ accountNumber: '123', ownerId: 'owner-1' }],
    } as never);
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('deleteBankAccount invalidates only after the delete resolves', async () => {
    const { db, query, releaseWrite } = makeDb();
    const provider = new FinancialBankAccountsProvider(db, makeAdminContextProvider());
    const spy = vi.spyOn(provider, 'invalidateById');

    const pending = provider.deleteBankAccount({ bankAccountId: 'bank-1' } as never);
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledWith('bank-1');
  });

  it('insertBankAccounts clears the cache only after the insert resolves', async () => {
    const { db, query, releaseWrite } = makeDb();
    const provider = new FinancialBankAccountsProvider(db, makeAdminContextProvider());
    const spy = vi.spyOn(provider, 'clearCache');

    const pending = provider.insertBankAccounts({
      bankAccounts: [{ accountNumber: '123', ownerId: 'owner-1' }],
    } as never);
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'updateFinancialAccountTaxCategory',
      (provider: FinancialAccountsTaxCategoriesProvider) =>
        provider.updateFinancialAccountTaxCategory({
          financialAccountId: 'account-1',
          currency: 'ILS',
          taxCategoryId: 'tax-1',
        } as never),
    ],
    [
      'deleteFinancialAccountTaxCategories',
      (provider: FinancialAccountsTaxCategoriesProvider) =>
        provider.deleteFinancialAccountTaxCategories({
          financialAccountId: 'account-1',
          currencies: ['ILS'],
        } as never),
    ],
    [
      'insertFinancialAccountTaxCategories',
      (provider: FinancialAccountsTaxCategoriesProvider) =>
        provider.insertFinancialAccountTaxCategories({
          financialAccountsTaxCategories: [
            {
              financialAccountId: 'account-1',
              currency: 'ILS',
              taxCategoryId: 'tax-1',
              ownerId: 'owner-1',
            },
          ],
        } as never),
    ],
  ])('%s invalidates the account tax-category loader only after the write resolves', async (_name, invoke) => {
    const { db, query, releaseWrite } = makeDb();
    const provider = new FinancialAccountsTaxCategoriesProvider(db, makeAdminContextProvider());
    const spy = vi.spyOn(provider, 'invalidateByAccountId');

    const pending = invoke(provider);
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledWith('account-1');
  });
});
