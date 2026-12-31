import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetCompanyCostsByExpenseIdsQuery,
  IUpsertCompanyCostParams,
  IUpsertCompanyCostQuery,
} from '../types.js';

const getCompanyCostsByExpenseIds = sql<IGetCompanyCostsByExpenseIdsQuery>`
  SELECT *
  FROM accounter_schema.business_trips_company_costs
  WHERE id IN $$expenseIds!;`;

const upsertCompanyCost = sql<IUpsertCompanyCostQuery>`
  INSERT INTO accounter_schema.business_trips_company_costs (
    id,
    owner_id,
    date,
    amount,
    currency,
    supplier,
    reference
  )
  VALUES ($expenseId!, $ownerId!, $date!, $amount!, $currency!, $supplier, $reference)
  ON CONFLICT (id) DO UPDATE
  SET
    date = EXCLUDED.date,
    amount = EXCLUDED.amount,
    currency = EXCLUDED.currency,
    supplier = EXCLUDED.supplier,
    reference = EXCLUDED.reference
  RETURNING *;`;

/** What the company paid for a trip where its books are kept, outside Accounter */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessTripCompanyCostsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  public getCompanyCostByExpenseIdLoader = new DataLoader(async (expenseIds: readonly string[]) => {
    const costs = await getCompanyCostsByExpenseIds.run({ expenseIds }, this.db);
    return findByKeys(expenseIds, costs, cost => cost.id);
  });

  /** Sets the cost of a trip expense. `amount` is positive for money the company spent */
  public async setCompanyCost(
    params: OptionalOwnerId<IUpsertCompanyCostParams>,
    client?: PoolClient,
  ) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const [cost] = await upsertCompanyCost.run(
      reassureOwnerIdExists(params, ownerId),
      client ?? this.db,
    );
    if (params.expenseId) {
      this.getCompanyCostByExpenseIdLoader.clear(params.expenseId);
    }
    return cost;
  }
}
