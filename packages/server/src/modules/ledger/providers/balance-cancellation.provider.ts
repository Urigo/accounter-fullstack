import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// eslint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteBalanceCancellationByBusinessIdQuery,
  IDeleteBalanceCancellationByChargeIdsQuery,
  IGetBalanceCancellationByChargesIdsQuery,
} from '../types.js';

const getBalanceCancellationByChargesIds = sql<IGetBalanceCancellationByChargesIdsQuery>`
    SELECT *
    FROM accounter_schema.charge_balance_cancellation
    WHERE charge_id IN $$chargeIds;`;

const deleteBalanceCancellationByBusinessId = sql<IDeleteBalanceCancellationByBusinessIdQuery>`
    DELETE FROM accounter_schema.charge_balance_cancellation
    WHERE business_id = $businessId;`;

const deleteBalanceCancellationByChargeIds = sql<IDeleteBalanceCancellationByChargeIdsQuery>`
    DELETE FROM accounter_schema.charge_balance_cancellation
    WHERE charge_id IN $$chargeIds;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BalanceCancellationProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchBalanceCancellationByChargesIds(ids: readonly string[]) {
    const ballanceCancellations = await getBalanceCancellationByChargesIds.run(
      {
        chargeIds: ids,
      },
      this.db,
    );
    return filterByKeys(ids, ballanceCancellations, record => record.charge_id);
  }

  public getBalanceCancellationByChargesIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchBalanceCancellationByChargesIds(keys),
  );

  public deleteBalanceCancellationByBusinessId(businessId: string) {
    return deleteBalanceCancellationByBusinessId.run({ businessId }, this.db);
  }

  /**
   * Deletes the balance cancellations of the given charges. A plain method rather than a
   * DataLoader, so that it can run inside a caller's `transaction()` scope on its `client`.
   */
  public async deleteBalanceCancellationsByChargeIds(
    chargeIds: readonly string[],
    client?: PoolClient,
  ) {
    if (chargeIds.length === 0) {
      return;
    }
    chargeIds.map(id => this.getBalanceCancellationByChargesIdLoader.clear(id));
    await deleteBalanceCancellationByChargeIds.run({ chargeIds }, client ?? this.db);
  }

  public clearCache() {
    this.getBalanceCancellationByChargesIdLoader.clearAll();
  }
}
