import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessTripsProvider } from '../business-trips.provider.js';

type TripRow = { id: string; name?: string };
type LinkRow = { charge_id: string; business_trip_id: string };

function makeProvider(state: {
  trips: TripRow[];
  links: LinkRow[];
  applyWrite?: (text: string, params: unknown[], state: { links: LinkRow[] }) => void;
}) {
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

  const query = vi.fn(async (text: string, params: unknown[] = []) => {
    if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)) {
      await writeGate();
      state.applyWrite?.(text, params, state);
      return { rows: [], rowCount: 1 };
    }
    if (text.includes('btc.charge_id')) {
      const rows = state.links.map(link => ({
        ...link,
        ...state.trips.find(trip => trip.id === link.business_trip_id),
      }));
      return { rows, rowCount: rows.length };
    }
    if (/SELECT charge_id, business_trip_id/.test(text)) {
      const rows = state.links.map(link => ({ ...link }));
      return { rows, rowCount: rows.length };
    }
    if (text.includes('business_trips')) {
      const rows = state.trips.map(trip => ({ ...trip }));
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: 0 };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;

  return {
    provider: new BusinessTripsProvider(db, adminContextProvider),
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

describe('BusinessTripsProvider cache invalidation', () => {
  it('does not keep the old trip cached after updateChargeBusinessTrip moves a charge', async () => {
    const state = {
      trips: [{ id: 'trip-old' }, { id: 'trip-new' }],
      links: [{ charge_id: 'charge-1', business_trip_id: 'trip-old' }],
      applyWrite: (_text: string, params: unknown[], current: { links: LinkRow[] }) => {
        current.links[0]!.business_trip_id = String(params[1]);
      },
    };
    const { provider, query, releaseWrite } = makeProvider(state);
    const loader = provider.getBusinessTripsByChargeIdLoader;
    await expect(loader.load('charge-1')).resolves.toEqual(
      expect.objectContaining({ id: 'trip-old' }),
    );

    const pending = provider.updateChargeBusinessTrip('charge-1', 'trip-new');
    await waitForWrite(query);
    await expect(loader.load('charge-1')).resolves.toEqual(
      expect.objectContaining({ id: 'trip-old' }),
    );

    releaseWrite();
    await pending;

    await expect(loader.load('charge-1')).resolves.toEqual(
      expect.objectContaining({ id: 'trip-new' }),
    );
  });

  it('unlinkChargesFromBusinessTrips clears the charge loader after the delete resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider({
      trips: [{ id: 'trip-1' }],
      links: [{ charge_id: 'charge-1', business_trip_id: 'trip-1' }],
    });
    const clearSpy = vi.spyOn(provider.getBusinessTripsByChargeIdLoader, 'clear');

    const pending = provider.unlinkChargesFromBusinessTrips(['charge-1', 'charge-2']);
    await waitForWrite(query);
    expect(clearSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(clearSpy.mock.calls.map(([id]) => id)).toEqual(['charge-1', 'charge-2']);
  });

  it.each([
    [
      'updateBusinessTrip',
      (provider: BusinessTripsProvider) =>
        provider.updateBusinessTrip({ businessTripId: 'trip-1', name: 'Renamed' } as never),
    ],
    [
      'updateAccountantApproval',
      (provider: BusinessTripsProvider) =>
        provider.updateAccountantApproval({
          businessTripId: 'trip-1',
          accountantStatus: 'APPROVED',
        } as never),
    ],
  ])('%s clears the trip and charge loaders only after the write resolves', async (_name, invoke) => {
    const { provider, query, releaseWrite } = makeProvider({
      trips: [{ id: 'trip-1' }],
      links: [{ charge_id: 'charge-1', business_trip_id: 'trip-1' }],
    });
    const tripClear = vi.spyOn(provider.getBusinessTripsByIdLoader, 'clear');
    const chargeClear = vi.spyOn(provider.getBusinessTripsByChargeIdLoader, 'clear');

    const pending = invoke(provider);
    await waitForWrite(query);
    expect(tripClear).not.toHaveBeenCalled();
    expect(chargeClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(tripClear).toHaveBeenCalledWith('trip-1');
    expect(chargeClear).toHaveBeenCalledWith('charge-1');
  });
});
