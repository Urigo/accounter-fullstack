import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BankDepositChargesProvider } from '../../../bank-deposits/providers/bank-deposit-charges.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { BalanceCancellationProvider } from '../../../ledger/providers/balance-cancellation.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { UnbalancedBusinessesProvider } from '../../../ledger/providers/unbalanced-businesses.provider.js';
import { ChargeTagsProvider } from '../../../tags/providers/charge-tags.provider.js';
import { ChargeSpreadProvider } from '../../providers/charge-spread.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { deleteCharges } from '../delete-charges.helper.js';

/**
 * `deleteCharges` clears the records that only annotate a charge before deleting it — their
 * foreign keys would otherwise block the delete — all in one transaction, one statement per kind
 * of record for all the charges. (Balance cancellations were once missing from that list, so a
 * charge carrying one could not be deleted.) The database side is covered by
 * `delete-charges.integration.test.ts`.
 */

const CHARGE_A = 'cc000000-0000-4000-8000-00000000000a';
const CHARGE_B = 'cc000000-0000-4000-8000-00000000000b';

function buildInjector() {
  const calls: string[] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push(`${name}:${JSON.stringify(args.slice(0, 1))}`);
      return [];
    };

  const client = { query: vi.fn() };
  const transaction = vi.fn(async (fn: (c: unknown) => Promise<unknown>) => {
    calls.push('begin');
    const result = await fn(client);
    calls.push('commit');
    return result;
  });
  const charges = {
    assertCanDeleteCharges: vi.fn(record('auth')),
    deleteChargesByIds: vi.fn(record('charges')),
    invalidateCharge: vi.fn(async () => {}),
  };
  const adminContextRecord = record('adminContext');
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async (...args: unknown[]) => {
      await adminContextRecord(...args);
      return { ownerId: 'owner-1' };
    }),
    lockLedgerLockForWrite: vi.fn(record('adminLock')),
  };

  const providers = new Map<unknown, Record<string, unknown>>([
    [TenantAwareDBClient, { transaction }],
    [AdminContextProvider, adminContextProvider],
    [ChargeTagsProvider, { clearAllChargeTags: vi.fn(record('tags')) }],
    [BusinessTripsProvider, { unlinkChargesFromBusinessTrips: vi.fn(record('businessTrips')) }],
    [LedgerProvider, { deleteLedgerRecordsByChargeIds: vi.fn(record('ledger')) }],
    [ChargeSpreadProvider, { deleteAllChargeSpreadByChargeIds: vi.fn(record('spread')) }],
    [
      UnbalancedBusinessesProvider,
      { deleteChargeUnbalancedBusinessesByChargeIds: vi.fn(record('unbalanced')) },
    ],
    [
      BalanceCancellationProvider,
      { deleteBalanceCancellationsByChargeIds: vi.fn(record('balanceCancellation')) },
    ],
    [
      BankDepositChargesProvider,
      { unlinkChargesFromBankDepositsByChargeIds: vi.fn(record('bankDeposits')) },
    ],
    [ChargesProvider, charges],
  ]);
  const injector = {
    get: (token: unknown) => {
      const provider = providers.get(token);
      if (!provider) {
        throw new Error('unexpected provider requested');
      }
      return provider;
    },
  } as unknown as Injector;

  return { injector, calls, client, transaction, charges, providers };
}

describe('deleteCharges', () => {
  it('clears every kind of annotation once for all the charges, then deletes them', async () => {
    const { injector, calls } = buildInjector();

    await deleteCharges([CHARGE_A, CHARGE_B, CHARGE_A], injector);

    const ids = JSON.stringify([CHARGE_A, CHARGE_B]);
    expect(calls).toEqual([
      `auth:[${ids}]`,
      'adminContext:[]',
      'begin',
      `adminLock:["owner-1"]`,
      `tags:[${ids}]`,
      `businessTrips:[${ids}]`,
      `ledger:[${ids}]`,
      `spread:[{"chargeIds":${ids}}]`,
      `unbalanced:[${ids}]`,
      `balanceCancellation:[${ids}]`,
      `bankDeposits:[${ids}]`,
      `charges:[{"chargeIds":${ids}}]`,
      'commit',
    ]);
  });

  it('runs every write on the transaction client', async () => {
    const { injector, client, providers } = buildInjector();

    await deleteCharges([CHARGE_A], injector);

    for (const [token, provider] of providers) {
      if (token === TenantAwareDBClient || token === AdminContextProvider) {
        continue;
      }
      for (const [name, fn] of Object.entries(provider)) {
        if (name === 'assertCanDeleteCharges' || name === 'invalidateCharge') {
          continue;
        }
        expect((fn as ReturnType<typeof vi.fn>).mock.calls[0]?.at(-1), name).toBe(client);
      }
    }
  });

  it('refuses before any write when the caller may not delete the charges', async () => {
    const { injector, transaction, charges } = buildInjector();
    charges.assertCanDeleteCharges.mockRejectedValue(new Error('Access denied'));

    await expect(deleteCharges([CHARGE_A], injector)).rejects.toThrow(/Access denied/);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('stops at the first failing step, rolls back and drops the cached charges', async () => {
    const { injector, calls, charges, providers } = buildInjector();
    providers.get(ChargeTagsProvider)!.clearAllChargeTags = vi
      .fn()
      .mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(deleteCharges([CHARGE_A, CHARGE_B], injector)).rejects.toThrow(
      /deletion error: Failed to clear tags/,
    );

    expect(charges.deleteChargesByIds).not.toHaveBeenCalled();
    expect(calls).not.toContain('commit');
    expect(charges.invalidateCharge).toHaveBeenCalledWith(CHARGE_A);
    expect(charges.invalidateCharge).toHaveBeenCalledWith(CHARGE_B);
  });

  it('does nothing for an empty list', async () => {
    const { injector, transaction, charges } = buildInjector();

    await deleteCharges([], injector);

    expect(charges.assertCanDeleteCharges).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});
