import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessTripAttendeesProvider } from '../business-trips-attendees.provider.js';
import type { BusinessTripsProvider } from '../business-trips.provider.js';

function makeProvider() {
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
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;

  return {
    provider: new BusinessTripAttendeesProvider(
      db,
      adminContextProvider,
      {} as unknown as BusinessTripsProvider,
    ),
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

describe('BusinessTripAttendeesProvider cache invalidation', () => {
  it.each([
    [
      'addBusinessTripAttendees',
      (provider: BusinessTripAttendeesProvider) =>
        provider.addBusinessTripAttendees({
          businessTripId: 'trip-1',
          attendees: [],
          ownerId: 'owner-1',
        } as never),
    ],
    [
      'updateBusinessTripAttendee',
      (provider: BusinessTripAttendeesProvider) =>
        provider.updateBusinessTripAttendee({
          businessTripId: 'trip-1',
          businessTripExpenseId: 'att-1',
        } as never),
    ],
    [
      'removeBusinessTripAttendees',
      (provider: BusinessTripAttendeesProvider) =>
        provider.removeBusinessTripAttendees({
          businessTripId: 'trip-1',
          businessTripExpenseIds: ['att-1'],
        } as never),
    ],
  ])('%s clears the trip attendees loader only after the write resolves', async (_name, invoke) => {
    const { provider, query, releaseWrite } = makeProvider();
    const clearSpy = vi.spyOn(
      provider.getBusinessTripsAttendeesByBusinessTripIdLoader,
      'clear',
    );

    const pending = invoke(provider);
    await waitForWrite(query);
    expect(clearSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(clearSpy).toHaveBeenCalledWith('trip-1');
  });
});

