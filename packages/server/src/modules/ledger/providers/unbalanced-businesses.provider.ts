import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteChargeUnbalancedBusinessesByBusinessIdQuery,
  IDeleteChargeUnbalancedBusinessesByChargeIdsQuery,
  IDeleteChargeUnbalancedBusinessesParams,
  IDeleteChargeUnbalancedBusinessesQuery,
  IGetChargeUnbalancedBusinessesByChargeIdsQuery,
  IInsertChargeUnbalancedBusinessesParams,
  IInsertChargeUnbalancedBusinessesQuery,
  IUpdateChargeUnbalancedBusinessParams,
  IUpdateChargeUnbalancedBusinessQuery,
} from '../types.js';

const getChargeUnbalancedBusinessesByChargeIds = sql<IGetChargeUnbalancedBusinessesByChargeIdsQuery>`
    SELECT * FROM accounter_schema.charge_unbalanced_ledger_businesses
    WHERE charge_id IN $$chargeIds;`;

const insertChargeUnbalancedBusinesses = sql<IInsertChargeUnbalancedBusinessesQuery>`
  INSERT INTO accounter_schema.charge_unbalanced_ledger_businesses (charge_id, business_id, remark, owner_id)
  VALUES $$unbalancedBusinesses(chargeId, businessId, remark, ownerId)
  ON CONFLICT DO NOTHING
  RETURNING *;
`;

const deleteChargeUnbalancedBusinesses = sql<IDeleteChargeUnbalancedBusinessesQuery>`
    DELETE FROM accounter_schema.charge_unbalanced_ledger_businesses
    WHERE charge_id = $chargeId
        AND business_id IN $$businessIds;`;

const deleteChargeUnbalancedBusinessesByBusinessId = sql<IDeleteChargeUnbalancedBusinessesByBusinessIdQuery>`
    DELETE FROM accounter_schema.charge_unbalanced_ledger_businesses
    WHERE business_id = $businessId;`;

const deleteChargeUnbalancedBusinessesByChargeIds = sql<IDeleteChargeUnbalancedBusinessesByChargeIdsQuery>`
    DELETE FROM accounter_schema.charge_unbalanced_ledger_businesses
    WHERE charge_id IN $$chargeIds;`;

const updateChargeUnbalancedBusiness = sql<IUpdateChargeUnbalancedBusinessQuery>`
  UPDATE accounter_schema.charge_unbalanced_ledger_businesses
  SET remark = $remark
  WHERE charge_id = $chargeId
    AND business_id = $businessId
  RETURNING *;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class UnbalancedBusinessesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchChargeUnbalancedBusinessesByChargeIds(chargeIds: readonly string[]) {
    const ids = new Set(chargeIds);
    const unbalancedBusinesses = await getChargeUnbalancedBusinessesByChargeIds.run(
      {
        chargeIds: Array.from(ids),
      },
      this.db,
    );
    return chargeIds.map(id =>
      unbalancedBusinesses.filter(unbalancedBusiness => unbalancedBusiness.charge_id === id),
    );
  }

  public getChargeUnbalancedBusinessesByChargeIds = new DataLoader((keys: readonly string[]) =>
    this.batchChargeUnbalancedBusinessesByChargeIds(keys),
  );

  public async insertChargeUnbalancedBusinesses(params: IInsertChargeUnbalancedBusinessesParams) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertChargeUnbalancedBusinesses.run(
      {
        unbalancedBusinesses: params.unbalancedBusinesses.map(business => ({
          ...business,
          ownerId: business.ownerId || ownerId,
        })),
      },
      this.db,
    );
    for (const { chargeId } of params.unbalancedBusinesses) {
      if (chargeId) this.invalidateByChargeId(chargeId);
    }
    return result;
  }

  public async deleteChargeUnbalancedBusinesses(params: IDeleteChargeUnbalancedBusinessesParams) {
    const result = await deleteChargeUnbalancedBusinesses.run(params, this.db);
    if (params.chargeId) {
      this.invalidateByChargeId(params.chargeId);
    }
    return result;
  }

  /** Removes the unbalanced businesses of the given charges. */
  public async deleteChargeUnbalancedBusinessesByChargeIds(
    chargeIds: readonly string[],
    client?: PoolClient,
  ) {
    if (chargeIds.length === 0) {
      return;
    }
    await deleteChargeUnbalancedBusinessesByChargeIds.run({ chargeIds }, client ?? this.db);
    chargeIds.map(chargeId => this.invalidateByChargeId(chargeId));
  }

  public async deleteChargeUnbalancedBusinessesByBusinessId(businessId: string) {
    const result = await deleteChargeUnbalancedBusinessesByBusinessId.run({ businessId }, this.db);
    this.clearCache();
    return result;
  }

  public async updateChargeUnbalancedBusiness(params: IUpdateChargeUnbalancedBusinessParams) {
    const result = await updateChargeUnbalancedBusiness.run(params, this.db);
    if (params.chargeId) {
      this.invalidateByChargeId(params.chargeId);
    }
    return result;
  }

  public async invalidateByChargeId(chargeId: string) {
    this.getChargeUnbalancedBusinessesByChargeIds.clear(chargeId);
  }

  public clearCache() {
    this.getChargeUnbalancedBusinessesByChargeIds.clearAll();
  }
}
