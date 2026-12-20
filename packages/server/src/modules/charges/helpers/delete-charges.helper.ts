import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BankDepositChargesProvider } from '../../bank-deposits/providers/bank-deposit-charges.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { BalanceCancellationProvider } from '../../ledger/providers/balance-cancellation.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { UnbalancedBusinessesProvider } from '../../ledger/providers/unbalanced-businesses.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import { ChargeSpreadProvider } from '../providers/charge-spread.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';

/** Runs one step of the deletion, turning a failure into an error that names the step. */
async function step(message: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (e) {
    console.error(`${message}: ${e}`);
    if (e instanceof GraphQLError) {
      throw e;
    }
    throw new Error(message, { cause: e });
  }
}

/**
 * Deletes the given charges together with the records that only annotate them (tags, business
 * trip links, ledger records, spread, unbalanced businesses, balance cancellations, bank deposit
 * links), whose foreign keys would otherwise block the delete.
 *
 * All of it runs in one transaction: if any step fails — including the final delete, for example
 * because a row elsewhere still references a charge — the whole deletion rolls back and every
 * charge is left exactly as it was. Called inside a caller's own `transaction()` scope (as
 * `mergeChargesExecutor` does), it becomes a savepoint of that scope.
 */
export async function deleteCharges(chargeIds: string[], injector: Injector): Promise<void> {
  const ids = [...new Set(chargeIds.filter(Boolean))];
  if (ids.length === 0) {
    return;
  }
  const chargesProvider = injector.get(ChargesProvider);
  const idsLabel = `[${ids.join(', ')}]`;

  // Before the scope opens: refuse a caller who may not delete these charges before anything is
  // written, and load the admin context the steps read, so that no statement inside the scope
  // waits on a read that started outside it.
  await chargesProvider.assertCanDeleteCharges(ids);
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  try {
    // One statement per kind of record, for all the charges at once. They share one connection,
    // so they run one after the other: a failure stops the remaining steps instead of leaving them
    // in flight against a transaction about to roll back.
    await injector.get(TenantAwareDBClient).transaction(async (client: PoolClient) => {
      // Lock the admin row before any ledger row, the same order a ledger write and a ledger lock
      // use, so a concurrent lock cannot deadlock with, or race past, this deletion.
      await injector.get(AdminContextProvider).lockLedgerLockForWrite(ownerId, client);
      await step(`Failed to clear tags`, () =>
        injector.get(ChargeTagsProvider).clearAllChargeTags(ids, client),
      );
      await step(`Failed to clear business trips`, () =>
        injector.get(BusinessTripsProvider).unlinkChargesFromBusinessTrips(ids, client),
      );
      await step(`Failed to clear ledger records`, () =>
        injector.get(LedgerProvider).deleteLedgerRecordsByChargeIds(ids, client),
      );
      await step(`Failed to clear spread info`, () =>
        injector
          .get(ChargeSpreadProvider)
          .deleteAllChargeSpreadByChargeIds({ chargeIds: ids }, client),
      );
      await step(`Failed to clear unbalanced businesses`, () =>
        injector
          .get(UnbalancedBusinessesProvider)
          .deleteChargeUnbalancedBusinessesByChargeIds(ids, client),
      );
      await step(`Failed to clear balance cancellations`, () =>
        injector
          .get(BalanceCancellationProvider)
          .deleteBalanceCancellationsByChargeIds(ids, client),
      );
      await step(`Failed to clear assigned bank deposits`, () =>
        injector
          .get(BankDepositChargesProvider)
          .unlinkChargesFromBankDepositsByChargeIds(ids, client),
      );

      try {
        await chargesProvider.deleteChargesByIds({ chargeIds: ids }, client);
      } catch (e) {
        if (e instanceof GraphQLError) {
          throw e;
        }
        console.error(`Failed to delete charge IDs=${idsLabel}`, e);
        throw new GraphQLError(`Failed to delete charge IDs=${idsLabel}`, {
          originalError: e as Error,
        });
      }
    });
  } catch (e) {
    // The charges are still there: drop whatever this request cached about them while the
    // rolled-back transaction was open.
    for (const id of ids) {
      await chargesProvider.invalidateCharge(id);
    }
    if (e instanceof GraphQLError) {
      throw e;
    }
    throw new GraphQLError(`Charge IDs=${idsLabel} deletion error: ${(e as Error)?.message}`, {
      originalError: e as Error,
    });
  }
}
