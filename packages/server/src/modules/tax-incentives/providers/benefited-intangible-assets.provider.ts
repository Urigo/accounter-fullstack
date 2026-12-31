import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  translateBenefitedIntangibleAssetWriteError,
  type BenefitedIntangibleAssetRowInput,
} from '../helpers/benefited-intangible-asset-input.helper.js';
import type {
  IDeleteBenefitedIntangibleAssetQuery,
  IGetBenefitedIntangibleAssetsByOwnerIdsQuery,
  IGetBenefitedIntangibleAssetsByOwnerIdsResult,
  IInsertBenefitedIntangibleAssetQuery,
  IUpdateBenefitedIntangibleAssetQuery,
} from '../types.js';

const getBenefitedIntangibleAssetsByOwnerIds = sql<IGetBenefitedIntangibleAssetsByOwnerIdsQuery>`
  SELECT a.*
  FROM accounter_schema.benefited_intangible_assets a
  WHERE a.owner_id IN $$ownerIds
  ORDER BY a.from_year, a.development_start_date, a.id;`;

const insertBenefitedIntangibleAsset = sql<IInsertBenefitedIntangibleAssetQuery>`
  INSERT INTO accounter_schema.benefited_intangible_assets (
    owner_id,
    kind,
    description,
    development_start_date,
    from_year,
    to_year,
    product_group,
    opening_qualifying_rd,
    opening_total_rd,
    opening_as_of_year
  )
  VALUES (
    $ownerId!,
    $kind!,
    $description!,
    $developmentStartDate!,
    $fromYear!,
    $toYear,
    $productGroup,
    $openingQualifyingRd,
    $openingTotalRd,
    $openingAsOfYear
  )
  RETURNING *;`;

/** Replaces every editable column; the row is matched by id within the owner. */
const updateBenefitedIntangibleAsset = sql<IUpdateBenefitedIntangibleAssetQuery>`
  UPDATE accounter_schema.benefited_intangible_assets
  SET
    kind = $kind,
    description = $description,
    development_start_date = $developmentStartDate,
    from_year = $fromYear,
    to_year = $toYear,
    product_group = $productGroup,
    opening_qualifying_rd = $openingQualifyingRd,
    opening_total_rd = $openingTotalRd,
    opening_as_of_year = $openingAsOfYear
  WHERE id = $id AND owner_id = $ownerId
  RETURNING *;`;

const deleteBenefitedIntangibleAsset = sql<IDeleteBenefitedIntangibleAssetQuery>`
  DELETE FROM accounter_schema.benefited_intangible_assets
  WHERE id = $id AND owner_id = $ownerId
  RETURNING id;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BenefitedIntangibleAssetsProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchAssetsByOwnerIds(ownerIds: readonly string[]) {
    const rows = await getBenefitedIntangibleAssetsByOwnerIds.run({ ownerIds }, this.db);
    // rows come ordered by from_year, development_start_date, id: filtering keeps that order per owner
    return filterByKeys(ownerIds, rows, row => row.owner_id);
  }

  /** The owner's assets, ordered by `from_year`, `development_start_date`. The owner ID must be lowercase. */
  public getAssetsByOwnerIdLoader = new DataLoader((ownerIds: readonly string[]) =>
    this.batchAssetsByOwnerIds(ownerIds),
  );

  public async insertAsset(
    ownerId: string,
    row: BenefitedIntangibleAssetRowInput,
  ): Promise<IGetBenefitedIntangibleAssetsByOwnerIdsResult> {
    try {
      const [inserted] = await insertBenefitedIntangibleAsset.run(
        { ownerId, ...assetParams(row) },
        this.db,
      );
      return inserted;
    } catch (error) {
      throw translateBenefitedIntangibleAssetWriteError(error, ownerId);
    } finally {
      this.clearCache();
    }
  }

  /** Updates an asset of the owner; `null` when the owner has no such asset. */
  public async updateAsset(
    ownerId: string,
    id: string,
    row: BenefitedIntangibleAssetRowInput,
  ): Promise<IGetBenefitedIntangibleAssetsByOwnerIdsResult | null> {
    try {
      const [updated] = await updateBenefitedIntangibleAsset.run(
        { id, ownerId, ...assetParams(row) },
        this.db,
      );
      return updated ?? null;
    } catch (error) {
      throw translateBenefitedIntangibleAssetWriteError(error, ownerId);
    } finally {
      this.clearCache();
    }
  }

  /** Deletes an asset of the owner; `false` when the owner has no such asset. */
  public async deleteAsset(ownerId: string, id: string): Promise<boolean> {
    try {
      const deleted = await deleteBenefitedIntangibleAsset.run({ id, ownerId }, this.db);
      return deleted.length > 0;
    } catch (error) {
      throw translateBenefitedIntangibleAssetWriteError(error, ownerId);
    } finally {
      this.clearCache();
    }
  }

  public clearCache() {
    this.getAssetsByOwnerIdLoader.clearAll();
  }
}

function assetParams(row: BenefitedIntangibleAssetRowInput) {
  return {
    kind: row.kind,
    description: row.description,
    developmentStartDate: row.developmentStartDate,
    fromYear: row.fromYear,
    toYear: row.toYear,
    productGroup: row.productGroup,
    openingQualifyingRd: row.openingQualifyingRd,
    openingTotalRd: row.openingTotalRd,
    openingAsOfYear: row.openingAsOfYear,
  };
}
