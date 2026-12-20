import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  translateTaxRulingConditionWriteError,
  type TaxRulingConditionRowInput,
} from '../helpers/tax-ruling-condition-input.helper.js';
import type {
  IClearBusinessDevelopmentAreaQuery,
  IDeleteTaxRulingConditionQuery,
  IGetBusinessDevelopmentAreasByOwnerIdsQuery,
  IGetBusinessDevelopmentAreasByOwnerIdsResult,
  IGetTaxRulingConditionsByOwnerIdsQuery,
  IGetTaxRulingConditionsByOwnerIdsResult,
  IInsertTaxRulingConditionQuery,
  IUpdateTaxRulingConditionQuery,
  IUpsertBusinessDevelopmentAreaQuery,
} from '../types.js';

const getTaxRulingConditionsByOwnerIds = sql<IGetTaxRulingConditionsByOwnerIdsQuery>`
  SELECT c.*
  FROM accounter_schema.tax_ruling_conditions c
  WHERE c.owner_id IN $$ownerIds
  ORDER BY c.kind, c.from_year NULLS FIRST, c.id;`;

const insertTaxRulingCondition = sql<IInsertTaxRulingConditionQuery>`
  INSERT INTO accounter_schema.tax_ruling_conditions (
    owner_id,
    regime_id,
    kind,
    direction,
    threshold_percent,
    from_year,
    to_year,
    exclude_area_a
  )
  VALUES (
    $ownerId,
    $regimeId,
    $kind,
    $direction,
    $thresholdPercent,
    $fromYear,
    $toYear,
    $excludeAreaA
  )
  RETURNING *;`;

const updateTaxRulingCondition = sql<IUpdateTaxRulingConditionQuery>`
  UPDATE accounter_schema.tax_ruling_conditions
  SET
    kind = $kind,
    direction = $direction,
    threshold_percent = $thresholdPercent,
    from_year = $fromYear,
    to_year = $toYear,
    exclude_area_a = $excludeAreaA
  WHERE id = $id AND owner_id = $ownerId
  RETURNING *;`;

const deleteTaxRulingCondition = sql<IDeleteTaxRulingConditionQuery>`
  DELETE FROM accounter_schema.tax_ruling_conditions
  WHERE id = $id AND owner_id = $ownerId
  RETURNING id;`;

const getBusinessDevelopmentAreasByOwnerIds = sql<IGetBusinessDevelopmentAreasByOwnerIdsQuery>`
  SELECT a.*
  FROM accounter_schema.business_development_areas a
  WHERE a.owner_id IN $$ownerIds;`;

const upsertBusinessDevelopmentArea = sql<IUpsertBusinessDevelopmentAreaQuery>`
  INSERT INTO accounter_schema.business_development_areas (
    owner_id,
    business_id,
    development_area,
    note,
    set_by_user_id,
    set_by_email,
    set_at
  )
  VALUES ($ownerId, $businessId, $area, $note, $setByUserId, $setByEmail, now())
  ON CONFLICT (owner_id, business_id) DO UPDATE
  SET
    development_area = EXCLUDED.development_area,
    note = EXCLUDED.note,
    set_by_user_id = EXCLUDED.set_by_user_id,
    set_by_email = EXCLUDED.set_by_email,
    set_at = EXCLUDED.set_at
  RETURNING *;`;

const clearBusinessDevelopmentArea = sql<IClearBusinessDevelopmentAreaQuery>`
  DELETE FROM accounter_schema.business_development_areas
  WHERE owner_id = $ownerId AND business_id = $businessId
  RETURNING id;`;

/** The conditions of the tax rulings of the owners' regimes, and the areas set on businesses. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TaxRulingConditionsProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** The owner's conditions, every regime, ordered by kind and first year. Lowercase owner ID. */
  public getConditionsByOwnerIdLoader = new DataLoader(async (ownerIds: readonly string[]) => {
    const rows = await getTaxRulingConditionsByOwnerIds.run({ ownerIds }, this.db);
    return ownerIds.map(ownerId => rows.filter(row => row.owner_id === ownerId));
  });

  /** The development areas set on businesses, by business, for the owner. Lowercase owner ID. */
  public getDevelopmentAreasByOwnerIdLoader = new DataLoader(
    async (ownerIds: readonly string[]) => {
      const rows = await getBusinessDevelopmentAreasByOwnerIds.run({ ownerIds }, this.db);
      return ownerIds.map(
        ownerId =>
          new Map<string, IGetBusinessDevelopmentAreasByOwnerIdsResult>(
            rows.filter(row => row.owner_id === ownerId).map(row => [row.business_id, row]),
          ),
      );
    },
  );

  public async insertCondition(
    ownerId: string,
    regimeId: string,
    row: TaxRulingConditionRowInput,
  ): Promise<IGetTaxRulingConditionsByOwnerIdsResult> {
    try {
      const [inserted] = await insertTaxRulingCondition.run({ ownerId, regimeId, ...row }, this.db);
      return inserted;
    } catch (error) {
      throw translateTaxRulingConditionWriteError(error);
    } finally {
      this.clearCache();
    }
  }

  /** `null` when the owner has no such condition. */
  public async updateCondition(
    ownerId: string,
    id: string,
    row: TaxRulingConditionRowInput,
  ): Promise<IGetTaxRulingConditionsByOwnerIdsResult | null> {
    try {
      const [updated] = await updateTaxRulingCondition.run({ id, ownerId, ...row }, this.db);
      return updated ?? null;
    } catch (error) {
      throw translateTaxRulingConditionWriteError(error);
    } finally {
      this.clearCache();
    }
  }

  /** `false` when the owner has no such condition. */
  public async deleteCondition(ownerId: string, id: string): Promise<boolean> {
    try {
      const deleted = await deleteTaxRulingCondition.run({ id, ownerId }, this.db);
      return deleted.length > 0;
    } finally {
      this.clearCache();
    }
  }

  public async setDevelopmentArea(
    ownerId: string,
    businessId: string,
    area: 'AREA_A' | 'OTHER',
    note: string,
    setBy: { userId: string | null; email: string | null },
  ): Promise<IGetBusinessDevelopmentAreasByOwnerIdsResult> {
    try {
      const [row] = await upsertBusinessDevelopmentArea.run(
        { ownerId, businessId, area, note, setByUserId: setBy.userId, setByEmail: setBy.email },
        this.db,
      );
      return row;
    } finally {
      this.clearCache();
    }
  }

  /** Whether there was an area set on the business. */
  public async clearDevelopmentArea(ownerId: string, businessId: string): Promise<boolean> {
    try {
      const deleted = await clearBusinessDevelopmentArea.run({ ownerId, businessId }, this.db);
      return deleted.length > 0;
    } finally {
      this.clearCache();
    }
  }

  public clearCache() {
    this.getConditionsByOwnerIdLoader.clearAll();
    this.getDevelopmentAreasByOwnerIdLoader.clearAll();
  }
}
