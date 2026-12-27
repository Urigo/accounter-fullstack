import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { AdminContextProvider } from '../../providers/admin-context.provider.js';
import { adminContextResolvers } from '../admin-context.resolvers.js';

/*
 * `updateAdminContext` and the retained earnings account: it has to be a balance sheet account, and
 * once a ledger lock is set a chosen account is not replaced, because the reports of every year,
 * the locked ones included, open the earlier years' result on it. All ids are made up.
 */

const OWNER_ID = 'owner-business';
const EQUITY_ID = '0190a1b2-0000-7000-8000-000000000011';
const OTHER_EQUITY_ID = '0190a1b2-0000-7000-8000-000000000012';
const REVENUE_ID = '0190a1b2-0000-7000-8000-000000000013';

const SORT_CODES: Record<string, number> = {
  [EQUITY_ID]: 760,
  [OTHER_EQUITY_ID]: 761,
  [REVENUE_ID]: 800,
};

function makeInjector(current: { retainedEarnings: string | null; ledgerLock?: string }) {
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({
      ownerId: OWNER_ID,
      ledgerLock: current.ledgerLock,
      general: { taxCategories: { retainedEarningsTaxCategoryId: current.retainedEarnings } },
    })),
    updateAdminContext: vi.fn(async () => ({ ownerId: OWNER_ID })),
  };
  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, adminContextProvider],
    [
      FinancialEntitiesProvider,
      {
        getFinancialEntityByIdLoader: {
          load: async (id: string) => ({ id, sort_code: SORT_CODES[id] ?? null }),
        },
      },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, adminContextProvider };
}

const setRetainedEarnings = (injector: Injector, retainedEarningsTaxCategoryId: string) =>
  (
    adminContextResolvers.Mutation!.updateAdminContext as unknown as (
      parent: unknown,
      args: { context: { ownerId: string; retainedEarningsTaxCategoryId: string } },
      context: { injector: Injector },
    ) => Promise<unknown>
  )({}, { context: { ownerId: OWNER_ID, retainedEarningsTaxCategoryId } }, { injector });

describe('updateAdminContext: the retained earnings account', () => {
  it('saves a balance sheet tax category', async () => {
    const { injector, adminContextProvider } = makeInjector({ retainedEarnings: null });
    await setRetainedEarnings(injector, EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalledWith(
      expect.objectContaining({ retainedEarningsTaxCategoryId: EQUITY_ID }),
    );
  });

  it('refuses a profit and loss tax category', async () => {
    const { injector, adminContextProvider } = makeInjector({ retainedEarnings: null });
    await expect(setRetainedEarnings(injector, REVENUE_ID)).rejects.toThrow(
      /must be a balance sheet tax category/,
    );
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('sets it for the first time under a ledger lock', async () => {
    const { injector, adminContextProvider } = makeInjector({
      retainedEarnings: null,
      ledgerLock: '2024-12-31',
    });
    await setRetainedEarnings(injector, EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });

  it('replaces it while there is no ledger lock', async () => {
    const { injector, adminContextProvider } = makeInjector({ retainedEarnings: EQUITY_ID });
    await setRetainedEarnings(injector, OTHER_EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });

  it('refuses to replace it under a ledger lock', async () => {
    const { injector, adminContextProvider } = makeInjector({
      retainedEarnings: EQUITY_ID,
      ledgerLock: '2024-12-31',
    });
    await expect(setRetainedEarnings(injector, OTHER_EQUITY_ID)).rejects.toThrow(
      /cannot be replaced while a ledger lock is set/,
    );
    expect(adminContextProvider.updateAdminContext).not.toHaveBeenCalled();
  });

  it('accepts the same account again under a ledger lock', async () => {
    const { injector, adminContextProvider } = makeInjector({
      retainedEarnings: EQUITY_ID,
      ledgerLock: '2024-12-31',
    });
    await setRetainedEarnings(injector, EQUITY_ID);
    expect(adminContextProvider.updateAdminContext).toHaveBeenCalled();
  });
});
