import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteDepreciationRecordByChargeIdParams,
  IDeleteDepreciationRecordByChargeIdQuery,
  IDeleteDepreciationRecordParams,
  IDeleteDepreciationRecordQuery,
  IGetDepreciationRecordsActivatedByParams,
  IGetDepreciationRecordsActivatedByQuery,
  IGetDepreciationRecordsByChargeIdsQuery,
  IGetDepreciationRecordsByDatesParams,
  IGetDepreciationRecordsByDatesQuery,
  IGetDepreciationRecordsByIdsQuery,
  IGetUsedDepreciationCategoryIdsQuery,
  IInsertDepreciationRecordParams,
  IInsertDepreciationRecordQuery,
  IReplaceDepreciationRecordsChargeIdParams,
  IReplaceDepreciationRecordsChargeIdQuery,
  IUpdateDepreciationRecordParams,
  IUpdateDepreciationRecordQuery,
} from '../types.js';

const getDepreciationRecordsByChargeIds = sql<IGetDepreciationRecordsByChargeIdsQuery>`
  SELECT d.*
  FROM accounter_schema.depreciation d
  WHERE d.charge_id IN $$chargeIds;`;

const getDepreciationRecordsByIds = sql<IGetDepreciationRecordsByIdsQuery>`
  SELECT d.*
  FROM accounter_schema.depreciation d
  WHERE d.id IN $$depreciationRecordIds;`;

const getDepreciationRecordsByDates = sql<IGetDepreciationRecordsByDatesQuery>`
  WITH depreciation AS (SELECT d.*
                      FROM accounter_schema.depreciation d
                      WHERE activation_date <= $toDate
                        AND owner_id = $ownerId)
  -- Disposed cost is in the local currency. A foreign-currency asset without a local override has
  -- its local cost only once converted, so it is kept here unfiltered: the engine is authoritative,
  -- and an asset it finds fully disposed of simply contributes a zero row.
  SELECT d.*
  FROM depreciation d
  WHERE COALESCE(d.local_amount, d.amount) IS NULL
    OR (d.local_amount IS NULL AND d.currency IS NOT NULL AND d.currency <> $localCurrency)
    OR ROUND(COALESCE(d.local_amount, d.amount)) > COALESCE((
      SELECT SUM(ROUND(dd.disposed_cost))
      FROM accounter_schema.depreciation_disposals dd
      WHERE dd.depreciation_id = d.id
        AND dd.disposal_date < $fromDate
    ), 0);`;

const getDepreciationRecordsActivatedBy = sql<IGetDepreciationRecordsActivatedByQuery>`
  SELECT d.*
  FROM accounter_schema.depreciation d
  WHERE d.activation_date <= $date
    AND d.owner_id = $ownerId
  ORDER BY d.activation_date, d.id;`;

const getUsedDepreciationCategoryIds = sql<IGetUsedDepreciationCategoryIdsQuery>`
  SELECT DISTINCT d.category
  FROM accounter_schema.depreciation d
  WHERE d.owner_id = $ownerId;`;

const replaceDepreciationRecordsChargeId = sql<IReplaceDepreciationRecordsChargeIdQuery>`
  UPDATE accounter_schema.depreciation
  SET charge_id = $assertChargeID
  WHERE charge_id = $replaceChargeID
  RETURNING id;`;

const updateDepreciationRecord = sql<IUpdateDepreciationRecordQuery>`
  UPDATE accounter_schema.depreciation
  SET
  charge_id = COALESCE(
    $chargeId,
    charge_id
  ),
  amount = COALESCE(
    $amount,
    amount
  ),
  currency = COALESCE(
    $currency,
    currency
  ),
  activation_date = COALESCE(
    $activationDate,
    activation_date
  ),
  type = COALESCE(
    $type,
    type
  ),
  category = COALESCE(
    $categoryId,
    category
  ),
  local_amount = CASE
    WHEN $clearLocalAmount::boolean THEN NULL
    ELSE COALESCE($localAmount, local_amount)
  END,
  asset_tax_category_id = CASE
    WHEN $clearAssetTaxCategoryId::boolean THEN NULL
    ELSE COALESCE($assetTaxCategoryId, asset_tax_category_id)
  END
  WHERE
    id = $id
  RETURNING *;`;

const insertDepreciationRecord = sql<IInsertDepreciationRecordQuery>`
  INSERT INTO accounter_schema.depreciation (charge_id, amount, local_amount, currency, activation_date, type, category, asset_tax_category_id, owner_id)
  VALUES ($chargeId!, $amount, $localAmount, $currency, $activationDate!, $type, $categoryId!, $assetTaxCategoryId, $ownerId!)
  RETURNING *`;

const deleteDepreciationRecord = sql<IDeleteDepreciationRecordQuery>`
  DELETE FROM accounter_schema.depreciation
  WHERE id = $depreciationRecordId
  RETURNING id;
`;

const deleteDepreciationRecordByChargeId = sql<IDeleteDepreciationRecordByChargeIdQuery>`
  DELETE FROM accounter_schema.depreciation
  WHERE charge_id = $chargeId
  RETURNING id;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class DepreciationProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchDepreciationRecordsByIds(depreciationRecordIds: readonly string[]) {
    const records = await getDepreciationRecordsByIds.run(
      {
        depreciationRecordIds,
      },
      this.db,
    );
    return findByKeys(depreciationRecordIds, records, record => record.id);
  }

  public getDepreciationRecordByIdLoader = new DataLoader((ids: readonly string[]) =>
    this.batchDepreciationRecordsByIds(ids),
  );

  private async batchDepreciationRecordsByChargeIds(chargeIds: readonly string[]) {
    const records = await getDepreciationRecordsByChargeIds.run(
      {
        chargeIds,
      },
      this.db,
    );
    records.map(record => {
      this.getDepreciationRecordByIdLoader.prime(record.id, record);
    });
    return filterByKeys(chargeIds, records, record => record.charge_id);
  }

  public getDepreciationRecordsByChargeIdLoader = new DataLoader((ids: readonly string[]) =>
    this.batchDepreciationRecordsByChargeIds(ids),
  );

  /**
   * Assets of `ownerId` on the books during the period: activated by `toDate` and not fully
   * disposed of before `fromDate`. Fully depreciated assets that are still owned are included, and so are records in a
   * category that is not depreciated (0%). The disposed cost is compared in the owner's local
   * currency, whichever business is the session's active one.
   */
  public async getDepreciationRecordsByDates(
    params: Omit<IGetDepreciationRecordsByDatesParams, 'localCurrency' | 'ownerId'> & {
      ownerId: string;
    },
  ) {
    const { defaultLocalCurrency } =
      (await this.adminContextProvider.adminContextByOwnerIdLoader.load(params.ownerId)) ??
      (await this.adminContextProvider.getVerifiedAdminContext());
    const records = await getDepreciationRecordsByDates.run(
      { ...params, localCurrency: defaultLocalCurrency },
      this.db,
    );
    for (const record of records) {
      this.getDepreciationRecordByIdLoader.prime(record.id, record);
    }
    return records;
  }

  /**
   * Every asset of the business being written to, activated on or before `date`, including fully
   * depreciated and disposed ones, and those in a category that is not depreciated (0%)
   */
  public async getDepreciationRecordsActivatedBy(
    params: Omit<IGetDepreciationRecordsActivatedByParams, 'ownerId'>,
  ) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const records = await getDepreciationRecordsActivatedBy.run({ ...params, ownerId }, this.db);
    for (const record of records) {
      this.getDepreciationRecordByIdLoader.prime(record.id, record);
    }
    return records;
  }

  private usedCategoryIds: Promise<Set<string>> | undefined;

  /**
   * The categories the business being written to has an asset in. Read once per operation, so a
   * list of categories asks once however long it is.
   */
  public getUsedCategoryIds(): Promise<Set<string>> {
    this.usedCategoryIds ??= this.adminContextProvider
      .getVerifiedAdminContext()
      .then(({ ownerId }) => getUsedDepreciationCategoryIds.run({ ownerId }, this.db))
      .then(rows => new Set(rows.map(row => row.category)));
    return this.usedCategoryIds;
  }

  public updateDepreciationRecord(params: IUpdateDepreciationRecordParams) {
    this.clearCache();
    return updateDepreciationRecord.run(params, this.db);
  }

  public async insertDepreciationRecord(params: OptionalOwnerId<IInsertDepreciationRecordParams>) {
    this.clearCache();
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    return insertDepreciationRecord.run(reassureOwnerIdExists(params, ownerId), this.db);
  }

  public replaceDepreciationRecordsChargeId(
    params: IReplaceDepreciationRecordsChargeIdParams,
    client?: PoolClient,
  ) {
    this.clearCache();
    return replaceDepreciationRecordsChargeId.run(params, client ?? this.db);
  }

  public deleteDepreciationRecord(params: IDeleteDepreciationRecordParams) {
    this.clearCache();
    return deleteDepreciationRecord.run(params, this.db);
  }

  public deleteDepreciationRecordByChargeId(params: IDeleteDepreciationRecordByChargeIdParams) {
    this.clearCache();
    return deleteDepreciationRecordByChargeId.run(params, this.db);
  }

  public clearCache() {
    this.usedCategoryIds = undefined;
    this.getDepreciationRecordByIdLoader.clearAll();
    this.getDepreciationRecordsByChargeIdLoader.clearAll();
  }
}
