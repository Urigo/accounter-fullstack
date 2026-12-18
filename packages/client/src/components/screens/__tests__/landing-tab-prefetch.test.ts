import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserInfo } from '../../../providers/user-provider.js';
import { prefetchBusinessLandingTab } from '../businesses/business.js';
import { prefetchTaxCategoryLandingTab } from '../tax-categories/tax-category.js';

const { shared, entityPrefetchesMock, transactionsMock, documentsMock } = vi.hoisted(() => {
  const shared = {
    charges: vi.fn(() => Promise.resolve('charges')),
    ledger: vi.fn(() => Promise.resolve('ledger')),
    balance: vi.fn(() => Promise.resolve('balance')),
  };
  return {
    shared,
    entityPrefetchesMock: vi.fn((..._args: unknown[]) => shared),
    transactionsMock: vi.fn((_id: string) => Promise.resolve('transactions')),
    documentsMock: vi.fn((_id: string) => Promise.resolve('documents')),
  };
});

vi.mock('../../financial-entity/use-entity-tab-prefetches.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../financial-entity/use-entity-tab-prefetches.js')>()),
  entityTabPrefetches: entityPrefetchesMock,
}));
vi.mock('../../business/transactions-section.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../business/transactions-section.js')>()),
  prefetchTransactionsSection: transactionsMock,
}));
vi.mock('../../business/documents-section.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../business/documents-section.js')>()),
  prefetchDocumentsSection: documentsMock,
}));

const CONTEXT = { activeReadScope: ['owner-1'], adminBusinessId: 'owner-1' } as UserInfo['context'];
const params = (query: string) => new URLSearchParams(query);

describe('prefetchBusinessLandingTab', () => {
  beforeEach(() => vi.clearAllMocks());

  // The same prefetches as pointing at the tab, so the tab finds its data in the store.
  it.each(['charges', 'ledger', 'balance'] as const)(
    'fetches the %s tab through the shared entity prefetches, over all years',
    async tab => {
      const searchParams = params(`tab=${tab}&year=2025`);

      await expect(prefetchBusinessLandingTab('business-1', searchParams, CONTEXT)).resolves.toBe(
        tab,
      );

      expect(entityPrefetchesMock).toHaveBeenCalledWith('business-1', 'all', searchParams, CONTEXT);
      expect(shared[tab]).toHaveBeenCalledOnce();
    },
  );

  it('fetches the transactions and documents tabs for the business', async () => {
    await prefetchBusinessLandingTab('business-1', params('tab=transactions'), CONTEXT);
    await prefetchBusinessLandingTab('business-1', params('tab=documents'), CONTEXT);

    expect(transactionsMock).toHaveBeenCalledExactlyOnceWith('business-1');
    expect(documentsMock).toHaveBeenCalledExactlyOnceWith('business-1');
  });

  // The default tab reads the page query; the others depend on roles the page query reads.
  it.each(['', 'tab=contact', 'tab=security', 'tab=admin-config', 'tab=unknown'])(
    'fetches nothing for "%s"',
    query => {
      expect(prefetchBusinessLandingTab('business-1', params(query), CONTEXT)).toBeNull();
      expect(Object.values(shared).some(fn => fn.mock.calls.length)).toBe(false);
      expect(transactionsMock).not.toHaveBeenCalled();
      expect(documentsMock).not.toHaveBeenCalled();
    },
  );
});

describe('prefetchTaxCategoryLandingTab', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['charges', 'ledger', 'balance'] as const)(
    'fetches the %s tab through the shared entity prefetches, defaulting to this year',
    async tab => {
      const searchParams = params(`tab=${tab}`);

      await prefetchTaxCategoryLandingTab('tax-category-1', searchParams, CONTEXT);

      expect(entityPrefetchesMock).toHaveBeenCalledWith(
        'tax-category-1',
        new Date().getFullYear(),
        searchParams,
        CONTEXT,
      );
      expect(shared[tab]).toHaveBeenCalledOnce();
    },
  );

  it.each(['', 'tab=details', 'tab=businesses'])('fetches nothing for "%s"', query => {
    expect(prefetchTaxCategoryLandingTab('tax-category-1', params(query), CONTEXT)).toBeNull();
  });
});
