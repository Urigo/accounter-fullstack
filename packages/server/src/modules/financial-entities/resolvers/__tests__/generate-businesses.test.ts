import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { BusinessesProvider } from '../../providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { businessesResolvers } from '../businesses.resolver.js';

/**
 * `batchGenerateBusinessesOutOfTransactions` first gives transactions to the business their
 * description already belongs to, then creates a business for each description nobody owns. The
 * first step has to be waited for: a failure nobody handles shuts the server down.
 */

const OWNER_ID = 'aa000000-0000-4000-8000-000000000001';
const KNOWN_BUSINESS_ID = 'aa000000-0000-4000-8000-000000000002';

describe('batchGenerateBusinessesOutOfTransactions', () => {
  const updateTransactions = vi.fn();
  const insertEntity = vi.fn();
  const insertBusiness = vi.fn();
  const loadMany = vi.fn();
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID, locality: 'ISR' }) },
    ],
    [
      TransactionsProvider,
      {
        getTransactionsByFilters: async () => [
          { id: 't1', source_description: 'known shop', business_id: null },
          { id: 't2', source_description: 'known shop', business_id: null },
          { id: 't3', source_description: 'new shop', business_id: null },
        ],
        updateTransactions,
      },
    ],
    [
      BusinessesProvider,
      {
        getAllBusinesses: async () => [
          { id: KNOWN_BUSINESS_ID, suggestion_data: { phrases: ['known shop'] } },
        ],
        insertBusinessLoader: { load: insertBusiness },
        getBusinessByIdLoader: { loadMany },
      },
    ],
    [FinancialEntitiesProvider, { insertFinancialEntitiesLoader: { load: insertEntity } }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;

  function generate(): Promise<unknown> {
    const resolver = businessesResolvers.Mutation
      ?.batchGenerateBusinessesOutOfTransactions as unknown;
    const resolve =
      typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
    return (
      resolve as (
        parent: unknown,
        args: unknown,
        context: unknown,
        info: unknown,
      ) => Promise<unknown>
    )({}, {}, { injector }, {});
  }

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    updateTransactions.mockReset().mockResolvedValue([]);
    insertEntity.mockReset().mockResolvedValue({ id: 'new-business', owner_id: OWNER_ID });
    insertBusiness.mockReset().mockResolvedValue({ id: 'new-business' });
    loadMany.mockReset().mockResolvedValue([{ id: 'new-business' }]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('assigns known descriptions and creates a business for the others', async () => {
    await expect(generate()).resolves.toEqual([{ id: 'new-business' }]);

    expect(updateTransactions.mock.calls).toEqual([
      [{ businessId: KNOWN_BUSINESS_ID, transactionIds: ['t1', 't2'] }],
    ]);
    expect(insertEntity).toHaveBeenCalledOnce();
    expect(insertEntity).toHaveBeenCalledWith(expect.objectContaining({ name: 'new shop' }));
  });

  it('fails, and creates no business, when assigning the transactions fails', async () => {
    updateTransactions.mockRejectedValue(new Error('update refused'));

    await expect(generate()).rejects.toThrow('update refused');
    expect(insertEntity).not.toHaveBeenCalled();
  });
});
