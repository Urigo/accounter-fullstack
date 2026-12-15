import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BankDepositChargesProvider } from '../../bank-deposits/providers/bank-deposit-charges.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { BalanceCancellationProvider } from '../../ledger/providers/balance-cancellation.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { UnbalancedBusinessesProvider } from '../../ledger/providers/unbalanced-businesses.provider.js';
import { ChargeTagsProvider } from '../../tags/providers/charge-tags.provider.js';
import { ChargeSpreadProvider } from '../providers/charge-spread.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';

/** Runs one clearing step, turning a failure into an error that names what failed. */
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
 * Clears the records that only annotate a charge (they would otherwise block its delete through
 * their foreign keys). Every write runs on the caller's transaction `client`.
 */
async function clearChargeDependencies(chargeId: string, injector: Injector, client: PoolClient) {
  try {
    await step(`Failed to clear tags for charge ID="${chargeId}"`, () =>
      injector.get(ChargeTagsProvider).clearAllChargeTags({ chargeId }, client),
    );
    await step(`Failed to clear business trip for charge ID="${chargeId}"`, () =>
      injector.get(BusinessTripsProvider).updateChargeBusinessTrip(chargeId, null, client),
    );
    await step(`Failed to clear ledger records for charge ID="${chargeId}"`, () =>
      injector.get(LedgerProvider).deleteLedgerRecordsByChargeIds([chargeId], client),
    );
    await step(`Failed to clear spread info for charge ID="${chargeId}"`, () =>
      injector
        .get(ChargeSpreadProvider)
        .deleteAllChargeSpreadByChargeIds({ chargeIds: [chargeId] }, client),
    );
    await step(`Failed to clear unbalanced businesses for charge ID="${chargeId}"`, () =>
      injector
        .get(UnbalancedBusinessesProvider)
        .deleteChargeUnbalancedBusinessesByChargeId({ chargeId }, client),
    );
    await step(`Failed to clear balance cancellations for charge ID="${chargeId}"`, () =>
      injector
        .get(BalanceCancellationProvider)
        .deleteBalanceCancellationsByChargeIds([chargeId], client),
    );
  } catch (e) {
    if (e instanceof GraphQLError) {
      throw e;
    }
    throw new GraphQLError(`Charge ID="${chargeId}" deletion error: ${e}`, {
      originalError: e as Error,
    });
  }
}

/**
 * Deletes the given charges together with the records that only annotate them (tags, business
 * trip link, ledger records, spread, unbalanced businesses, balance cancellations, bank deposit
 * links).
 *
 * All of it runs in one transaction: if any step fails — including the final delete, for example
 * because a row elsewhere still references a charge — the whole deletion rolls back and every
 * charge is left exactly as it was. Called inside a caller's own `transaction()` scope (as
 * `mergeChargesExecutor` does), it becomes a savepoint of that scope.
 */
export async function deleteCharges(chargeIds: string[], injector: Injector): Promise<void> {
  if (chargeIds.length === 0) {
    return;
  }

  await injector.get(TenantAwareDBClient).transaction(async client => {
    // The statements share one connection, so they run one after the other: a failure stops the
    // remaining steps instead of leaving them in flight against a transaction about to roll back.
    for (const chargeId of chargeIds) {
      await clearChargeDependencies(chargeId, injector, client);
    }

    await step(
      `Failed to clear assigned bank deposits for charge IDs="${chargeIds.join(', ')}"`,
      () =>
        injector
          .get(BankDepositChargesProvider)
          .unlinkChargesFromBankDepositsByChargeIds(chargeIds, client),
    );

    try {
      await injector.get(ChargesProvider).deleteChargesByIds({ chargeIds }, client);
    } catch (e) {
      if (e instanceof GraphQLError) {
        throw e;
      }
      console.error(`Failed to delete charge IDs="${chargeIds}"`, e);
      throw new GraphQLError(`Failed to delete charge IDs=[${chargeIds}]`);
    }
  });
}
