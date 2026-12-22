import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessTripExpensesProvider } from '../business-trips-expenses.provider.js';

function makeProvider() {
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
    return {
      rows: [{ id: 'exp-1', business_trip_id: 'trip-old' }],
      rowCount: 1,
    };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;
  const extensionProvider = () => ({
    invalidateById: vi.fn(),
    invalidateByBusinessTripId: vi.fn(),
  });
  const flight = extensionProvider();
  const accommodations = extensionProvider();
  const travel = extensionProvider();
  const other = extensionProvider();
  const carRental = extensionProvider();

  const provider = new BusinessTripExpensesProvider(
    db,
    adminContextProvider,
    {} as never,
    flight as never,
    accommodations as never,
    travel as never,
    other as never,
    carRental as never,
    {} as never,
  );
  return { provider, query, releaseWrite: () => releaseWrite?.(), flight };
}

async function waitForWrite(query: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => {
    expect(
      query.mock.calls.some(([text]) => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(String(text))),
    ).toBe(true);
  });
}

describe('BusinessTripExpensesProvider cache invalidation', () => {
  it.each([
    [
      'updateBusinessTripExpense',
      (provider: BusinessTripExpensesProvider) =>
        provider.updateBusinessTripExpense({ businessTripExpenseId: 'exp-1' } as never),
      'exp-1',
      'trip-old',
    ],
    [
      'deleteBusinessTripExpense',
      (provider: BusinessTripExpensesProvider) =>
        provider.deleteBusinessTripExpense({ businessTripExpenseId: 'exp-1' } as never),
      'exp-1',
      'trip-old',
    ],
    [
      'insertBusinessTripExpense',
      (provider: BusinessTripExpensesProvider) =>
        provider.insertBusinessTripExpense({ businessTripId: 'trip-new' } as never),
      'exp-new',
      'trip-new',
    ],
  ])('%s clears the expense and extension caches only after the write resolves', async (_name, invoke, expenseId, tripId) => {
    const { provider, query, releaseWrite, flight } = makeProvider();
    const byIdClear = vi.spyOn(provider.getBusinessTripsExpensesByIdLoader, 'clear');
    const byTripClear = vi.spyOn(provider.getBusinessTripsExpensesByBusinessTripIdLoader, 'clear');

    const pending = invoke(provider);
    await waitForWrite(query);
    expect(byIdClear).not.toHaveBeenCalled();
    expect(byTripClear).not.toHaveBeenCalled();
    expect(flight.invalidateById).not.toHaveBeenCalled();
    expect(flight.invalidateByBusinessTripId).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(byTripClear).toHaveBeenCalledWith(tripId);
    expect(byIdClear).toHaveBeenCalledWith(expenseId);
    expect(flight.invalidateByBusinessTripId).toHaveBeenCalledWith(tripId);
    expect(flight.invalidateById).toHaveBeenCalledWith(expenseId);
  });
});
