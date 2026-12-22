import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessTripEmployeePaymentsProvider } from '../business-trips-employee-payments.provider.js';

function makeProvider() {
  const payment = { id: 'pay-1', charge_id: 'charge-old' };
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
    if (text.includes('business_trips_employee_payments')) {
      return { rows: [{ ...payment }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;

  return {
    provider: new BusinessTripEmployeePaymentsProvider(db, adminContextProvider),
    query,
    releaseWrite: () => releaseWrite?.(),
  };
}

async function waitForWrite(query: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => {
    expect(
      query.mock.calls.some(([text]) => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(String(text))),
    ).toBe(true);
  });
}

describe('BusinessTripEmployeePaymentsProvider cache invalidation', () => {
  it.each([
    [
      'updateBusinessTripEmployeePayment',
      (provider: BusinessTripEmployeePaymentsProvider) =>
        provider.updateBusinessTripEmployeePayment({
          businessTripExpenseId: 'pay-1',
          chargeId: 'charge-new',
        } as never),
      ['charge-old', 'charge-new'],
    ],
    [
      'deleteBusinessTripEmployeePayment',
      (provider: BusinessTripEmployeePaymentsProvider) =>
        provider.deleteBusinessTripEmployeePayment({ businessTripExpenseId: 'pay-1' } as never),
      ['charge-old'],
    ],
    [
      'replaceBusinessTripsEmployeePaymentsChargeId',
      (provider: BusinessTripEmployeePaymentsProvider) =>
        provider.replaceBusinessTripsEmployeePaymentsChargeId({
          assertChargeID: 'charge-new',
          replaceChargeID: 'charge-old',
        } as never),
      ['charge-new', 'charge-old'],
    ],
    [
      'insertBusinessTripEmployeePayment',
      (provider: BusinessTripEmployeePaymentsProvider) =>
        provider.insertBusinessTripEmployeePayment({
          businessTripExpenseId: 'pay-new',
          chargeId: 'charge-new',
        } as never),
      ['charge-new'],
    ],
  ])('%s clears payment charge loaders only after the write resolves', async (_name, invoke, expectedIds) => {
    const { provider, query, releaseWrite } = makeProvider();
    const clearSpy = vi.spyOn(
      provider.getBusinessTripEmployeePaymentsByChargeIdLoader,
      'clear',
    );

    const pending = invoke(provider);
    await waitForWrite(query);
    expect(clearSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(clearSpy.mock.calls.map(([id]) => id)).toEqual(expectedIds);
  });
});

