import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessTripAccommodationsExpensesProvider } from '../business-trips-expenses-accommodations.provider.js';
import { BusinessTripCarRentalExpensesProvider } from '../business-trips-expenses-car-rental.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../business-trips-expenses-flights.provider.js';
import { BusinessTripOtherExpensesProvider } from '../business-trips-expenses-other.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../business-trips-expenses-travel-and-subsistence.provider.js';

type Loader = { clear: (key: string) => void };
type ProviderCtor = new (
  db: TenantAwareDBClient,
  adminContextProvider: AdminContextProvider,
) => unknown;

type Config = {
  name: string;
  providerClass: ProviderCtor;
  updateMethod: string;
  insertMethod: string;
  deleteMethod: string;
  byIdLoader: string;
  byTripLoader: string;
};

const configs: Config[] = [
  {
    name: 'accommodations',
    providerClass: BusinessTripAccommodationsExpensesProvider as unknown as ProviderCtor,
    updateMethod: 'updateBusinessTripAccommodationsExpense',
    insertMethod: 'insertBusinessTripAccommodationsExpense',
    deleteMethod: 'deleteBusinessTripAccommodationsExpense',
    byIdLoader: 'getBusinessTripsAccommodationsExpensesByIdLoader',
    byTripLoader: 'getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader',
  },
  {
    name: 'car-rental',
    providerClass: BusinessTripCarRentalExpensesProvider as unknown as ProviderCtor,
    updateMethod: 'updateBusinessTripCarRentalExpense',
    insertMethod: 'insertBusinessTripCarRentalExpense',
    deleteMethod: 'deleteBusinessTripCarRentalExpense',
    byIdLoader: 'getBusinessTripsCarRentalExpensesByIdLoader',
    byTripLoader: 'getBusinessTripsCarRentalExpensesByBusinessTripIdLoader',
  },
  {
    name: 'flights',
    providerClass: BusinessTripFlightsExpensesProvider as unknown as ProviderCtor,
    updateMethod: 'updateBusinessTripFlightsExpense',
    insertMethod: 'insertBusinessTripFlightsExpense',
    deleteMethod: 'deleteBusinessTripFlightsExpense',
    byIdLoader: 'getBusinessTripsFlightsExpensesByIdLoader',
    byTripLoader: 'getBusinessTripsFlightsExpensesByBusinessTripIdLoader',
  },
  {
    name: 'other',
    providerClass: BusinessTripOtherExpensesProvider as unknown as ProviderCtor,
    updateMethod: 'updateBusinessTripOtherExpense',
    insertMethod: 'insertBusinessTripOtherExpense',
    deleteMethod: 'deleteBusinessTripOtherExpense',
    byIdLoader: 'getBusinessTripsOtherExpensesByIdLoader',
    byTripLoader: 'getBusinessTripsOtherExpensesByBusinessTripIdLoader',
  },
  {
    name: 'travel-and-subsistence',
    providerClass:
      BusinessTripTravelAndSubsistenceExpensesProvider as unknown as ProviderCtor,
    updateMethod: 'updateBusinessTripTravelAndSubsistenceExpense',
    insertMethod: 'insertBusinessTripTravelAndSubsistenceExpense',
    deleteMethod: 'deleteBusinessTripTravelAndSubsistenceExpense',
    byIdLoader: 'getBusinessTripsTravelAndSubsistenceExpensesByIdLoader',
    byTripLoader: 'getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader',
  },
];

function makeProvider(config: Config) {
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

  const query = vi.fn(async (text: string) => {
    if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)) {
      await writeGate();
      if (/^\s*INSERT\b/i.test(text)) {
        return { rows: [{ id: 'exp-new', business_trip_id: 'trip-new' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
    return { rows: [{ id: 'exp-1', business_trip_id: 'trip-old' }], rowCount: 1 };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;
  const instance = new config.providerClass(db, adminContextProvider) as Record<string, unknown>;

  return {
    query,
    releaseWrite: () => releaseWrite?.(),
    invoke: (method: string, params: object) =>
      (instance[method] as (params: object) => Promise<unknown>)(params),
    byIdLoader: instance[config.byIdLoader] as Loader,
    byTripLoader: instance[config.byTripLoader] as Loader,
  };
}

async function waitForWrite(query: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => {
    expect(
      query.mock.calls.some(([text]) => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(String(text))),
    ).toBe(true);
  });
}

describe.each(configs)('$name expense provider cache invalidation', config => {
  it.each([
    ['update', config.updateMethod, { businessTripExpenseId: 'exp-1' }, 'exp-1', 'trip-old'],
    ['delete', config.deleteMethod, { businessTripExpenseId: 'exp-1' }, 'exp-1', 'trip-old'],
  ])('%s clears the expense and trip loaders only after the write resolves', async (_name, method, params, expenseId, tripId) => {
    const { invoke, query, releaseWrite, byIdLoader, byTripLoader } = makeProvider(config);
    const byIdClear = vi.spyOn(byIdLoader, 'clear');
    const byTripClear = vi.spyOn(byTripLoader, 'clear');

    const pending = invoke(method, params);
    await waitForWrite(query);
    expect(byIdClear).not.toHaveBeenCalled();
    expect(byTripClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(byIdClear).toHaveBeenCalledWith(expenseId);
    expect(byTripClear).toHaveBeenCalledWith(tripId);
  });

  it('insert clears the returned expense keys only after the write resolves', async () => {
    const { invoke, query, releaseWrite, byIdLoader, byTripLoader } = makeProvider(config);
    const byIdClear = vi.spyOn(byIdLoader, 'clear');
    const byTripClear = vi.spyOn(byTripLoader, 'clear');

    const pending = invoke(config.insertMethod, { id: 'exp-new', ownerId: 'owner-1' });
    await waitForWrite(query);
    expect(byIdClear).not.toHaveBeenCalled();
    expect(byTripClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(byIdClear).toHaveBeenCalledWith('exp-new');
    expect(byTripClear).toHaveBeenCalledWith('trip-new');
  });
});
