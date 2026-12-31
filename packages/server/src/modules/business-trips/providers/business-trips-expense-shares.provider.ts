import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteExpenseSharesQuery,
  IGetExpenseSharesByExpenseIdsQuery,
  IInsertExpenseSharesQuery,
} from '../types.js';

const getExpenseSharesByExpenseIds = sql<IGetExpenseSharesByExpenseIdsQuery>`
  SELECT business_trip_expense_id, attendee_business_id, weight
  FROM accounter_schema.business_trips_expense_shares
  WHERE business_trip_expense_id IN $$expenseIds
  ORDER BY business_trip_expense_id, attendee_business_id;`;

const deleteExpenseShares = sql<IDeleteExpenseSharesQuery>`
  DELETE FROM accounter_schema.business_trips_expense_shares
  WHERE business_trip_expense_id = $expenseId!;`;

const insertExpenseShares = sql<IInsertExpenseSharesQuery>`
  INSERT INTO accounter_schema.business_trips_expense_shares (
    business_trip_expense_id, attendee_business_id, weight, owner_id
  )
  VALUES $$shares(expenseId!, attendeeId!, weight!, ownerId!);`;

/** How a trip expense that covers several travellers is split between them, where a person said so */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessTripExpenseSharesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchSharesByExpenseIds(expenseIds: readonly string[]) {
    const shares = await getExpenseSharesByExpenseIds.run({ expenseIds }, this.db);
    return filterByKeys(expenseIds, shares, share => share.business_trip_expense_id);
  }

  public getSharesByExpenseIdLoader = new DataLoader((expenseIds: readonly string[]) =>
    this.batchSharesByExpenseIds(expenseIds),
  );

  /** Replaces the split of an expense. An empty list goes back to the split the expense implies */
  public async setShares(
    expenseId: string,
    shares: readonly { attendeeId: string; weight: number }[],
  ) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    await this.db.transaction(async client => {
      await deleteExpenseShares.run({ expenseId }, client);
      if (shares.length > 0) {
        await insertExpenseShares.run(
          { shares: shares.map(share => ({ ...share, expenseId, ownerId })) },
          client,
        );
      }
    });
    this.getSharesByExpenseIdLoader.clear(expenseId);
  }

  public clearCache() {
    this.getSharesByExpenseIdLoader.clearAll();
  }
}
