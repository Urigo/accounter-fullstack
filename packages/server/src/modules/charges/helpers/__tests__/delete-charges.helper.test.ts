import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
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
 * foreign keys would otherwise block the delete. Balance cancellations were missing from that list,
 * so a charge carrying one could not be deleted.
 */

const CHARGE_A = 'cc000000-0000-4000-8000-00000000000a';
const CHARGE_B = 'cc000000-0000-4000-8000-00000000000b';

function buildInjector() {
  const calls: string[] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push(`${name}:${JSON.stringify(args)}`);
      return [];
    };

  const deleteBalanceCancellation = vi.fn(record('balanceCancellation'));
  const deleteChargesByIds = vi.fn(record('charges'));
  const client = { query: vi.fn() };
  const transaction = vi.fn(async (fn: (c: unknown) => Promise<unknown>) => {
    calls.push('begin');
    const result = await fn(client);
    calls.push('commit');
    return result;
  });

  const instances = new Map<unknown, unknown>();
  const create = (token: unknown) => {
      switch (token) {
        case TenantAwareDBClient:
          return { transaction };
        case BankDepositChargesProvider:
          return { unlinkChargesFromBankDepositsByChargeIds: record('bankDeposits') };
        case ChargeTagsProvider:
          return { clearAllChargeTags: record('tags') };
        case BusinessTripsProvider:
          return { updateChargeBusinessTrip: record('businessTrip') };
        case LedgerProvider:
          return { deleteLedgerRecordsByChargeIds: record('ledger') };
        case ChargeSpreadProvider:
          return { deleteAllChargeSpreadByChargeIds: record('spread') };
        case UnbalancedBusinessesProvider:
          return { deleteChargeUnbalancedBusinessesByChargeId: record('unbalanced') };
        case BalanceCancellationProvider:
          return { deleteBalanceCancellationsByChargeIds: deleteBalanceCancellation };
        case ChargesProvider:
          return { deleteChargesByIds };
        default:
          throw new Error('unexpected provider requested');
      }
  };
  const injector = {
    get: (token: unknown) => {
      if (!instances.has(token)) {
        instances.set(token, create(token));
      }
      return instances.get(token);
    },
  } as unknown as Injector;

  return { injector, calls, client, transaction, deleteBalanceCancellation, deleteChargesByIds };
}

describe('deleteCharges', () => {
  it('clears balance cancellations of every charge before deleting the charges', async () => {
    const { injector, calls, deleteBalanceCancellation, deleteChargesByIds } = buildInjector();

    await deleteCharges([CHARGE_A, CHARGE_B], injector);

    expect(deleteBalanceCancellation).toHaveBeenCalledWith([CHARGE_A], expect.anything());
    expect(deleteBalanceCancellation).toHaveBeenCalledWith([CHARGE_B], expect.anything());
    expect(deleteChargesByIds).toHaveBeenCalledWith(
      { chargeIds: [CHARGE_A, CHARGE_B] },
      expect.anything(),
    );
    expect(calls.at(-2)).toMatch(/^charges:/);
  });

  it('runs every clearing step and the delete inside one transaction, on its client', async () => {
    const { injector, calls, client, transaction, deleteChargesByIds } = buildInjector();

    await deleteCharges([CHARGE_A], injector);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(calls[0]).toBe('begin');
    expect(calls.at(-1)).toBe('commit');
    expect(deleteChargesByIds.mock.calls[0]?.at(-1)).toBe(client);
  });

  it('stops at the first failing step and lets the transaction roll back', async () => {
    const { injector, calls, deleteChargesByIds } = buildInjector();
    const tags = injector.get(ChargeTagsProvider) as { clearAllChargeTags: unknown };
    tags.clearAllChargeTags = vi.fn().mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(deleteCharges([CHARGE_A], injector)).rejects.toThrow(/deletion error/);

    expect(deleteChargesByIds).not.toHaveBeenCalled();
    expect(calls).not.toContain('commit');
  });

  it('does nothing for an empty list', async () => {
    const { injector, transaction } = buildInjector();

    await deleteCharges([], injector);

    expect(transaction).not.toHaveBeenCalled();
  });
});
