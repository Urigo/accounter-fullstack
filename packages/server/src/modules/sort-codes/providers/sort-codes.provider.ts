import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { standardSortCodeTaxTreatment } from '../helpers/tax-treatment.helper.js';
import type {
  IGetAllSortCodesQuery,
  IGetAllSortCodesResult,
  IGetSortCodesByIdsQuery,
  IGetSortCodesByOwnerIdsQuery,
  IInsertSortCodeParams,
  IInsertSortCodeQuery,
  IInsertSortCodesParams,
  IInsertSortCodesQuery,
  IUpdateSortCodeParams,
  IUpdateSortCodeQuery,
} from '../types.js';

const getAllSortCodes = sql<IGetAllSortCodesQuery>`
  SELECT *
  FROM accounter_schema.sort_codes`;

const getSortCodesByIds = sql<IGetSortCodesByIdsQuery>`
  SELECT sc.*
  FROM accounter_schema.sort_codes sc
  WHERE ($isSortCodesIds = 0 OR sc.key IN $$sortCodesIds);`;

const getSortCodesByOwnerIds = sql<IGetSortCodesByOwnerIdsQuery>`
  SELECT sc.*
  FROM accounter_schema.sort_codes sc
  WHERE sc.owner_id IN $$ownerIds;`;

const insertSortCode = sql<IInsertSortCodeQuery>`
    INSERT INTO accounter_schema.sort_codes (name, key, default_irs_code, owner_id, tax_treatment)
    VALUES ($name, $key, $defaultIrsCode, $ownerId, $taxTreatment)
    RETURNING *;
  `;

const insertSortCodes = sql<IInsertSortCodesQuery>`
    INSERT INTO accounter_schema.sort_codes (name, key, default_irs_code, owner_id, tax_treatment)
    VALUES $$sortCodes(name, key, defaultIrsCode, ownerId, taxTreatment)
    ON CONFLICT (key, owner_id) DO NOTHING
    RETURNING *;
  `;

const updateSortCode = sql<IUpdateSortCodeQuery>`
    UPDATE accounter_schema.sort_codes
    SET name = COALESCE(
      $name,
      name
    ),
    default_irs_code = COALESCE(
      $defaultIrsCode,
      default_irs_code
    ),
    tax_treatment = CASE
      WHEN $setTaxTreatment::boolean THEN $taxTreatment::accounter_schema.sort_code_tax_treatment
      ELSE tax_treatment
    END
    WHERE key = $key AND owner_id = $ownerId
    RETURNING *;
  `;

type TaxTreatment = IInsertSortCodeParams['taxTreatment'];

type NewSortCode = Omit<IInsertSortCodesParams['sortCodes'][number], 'taxTreatment'> & {
  taxTreatment?: TaxTreatment;
};

/** The tax treatment given, or, when it is undefined, the standard one of the key (null included). */
function taxTreatmentOrStandard(
  key: number | null | void | undefined,
  taxTreatment: TaxTreatment | undefined,
): TaxTreatment {
  if (taxTreatment !== undefined) {
    return taxTreatment;
  }
  return key == null ? null : standardSortCodeTaxTreatment(key);
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SortCodesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private allSortCodesCache: Promise<IGetAllSortCodesResult[]> | null = null;
  public getAllSortCodes() {
    if (this.allSortCodesCache) {
      return this.allSortCodesCache;
    }
    this.allSortCodesCache = getAllSortCodes.run(undefined, this.db).then(data => {
      data.map(sortCode => {
        this.getSortCodesByIdLoader.prime(
          { key: sortCode.key, ownerId: sortCode.owner_id },
          sortCode,
        );
      });
      return data;
    });
    return this.allSortCodesCache;
  }

  private async batchSortCodesByOwnerIds(ownerIds: readonly string[]) {
    const sortCodes = await getSortCodesByOwnerIds.run(
      {
        ownerIds,
      },
      this.db,
    );
    return filterByKeys(ownerIds, sortCodes, record => record.owner_id);
  }

  public getSortCodesByOwnerIdLoader = new DataLoader((ownerIds: readonly string[]) =>
    this.batchSortCodesByOwnerIds(ownerIds),
  );

  private async batchSortCodesByIds(keys: readonly { key: number; ownerId: string }[]) {
    const sortCodes = await getSortCodesByIds.run(
      {
        isSortCodesIds: keys.length > 0 ? 1 : 0,
        sortCodesIds: keys.map(k => k.key),
      },
      this.db,
    );
    return keys.map(k =>
      sortCodes.find(record => record.key === k.key && record.owner_id === k.ownerId),
    );
  }

  public getSortCodesByIdLoader = new DataLoader(
    (keys: readonly { key: number; ownerId: string }[]) => this.batchSortCodesByIds(keys),
  );

  /**
   * Adds a sort code. Without a tax treatment (`taxTreatment` undefined) it gets the one of its key
   * in the standard chart, if any; an explicit null adds it without one.
   */
  public async addSortCode(params: IInsertSortCodeParams) {
    this.clearCache();
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    return insertSortCode.run(
      reassureOwnerIdExists(
        { ...params, taxTreatment: taxTreatmentOrStandard(params.key, params.taxTreatment) },
        ownerId,
      ),
      this.db,
    );
  }

  /**
   * Adds sort codes, skipping keys the owner already has. A sort code without a tax treatment
   * (`taxTreatment` undefined) gets the one of its key in the standard chart, if any.
   */
  public async addSortCodes(params: { sortCodes: NewSortCode[] }, client?: PoolClient) {
    this.clearCache();
    const hasMissingOwnerId = params.sortCodes.some(sortCode => !sortCode.ownerId);
    const ownerId = hasMissingOwnerId
      ? (await this.adminContextProvider.getVerifiedAdminContext()).ownerId
      : '';
    const sortCodes: IInsertSortCodesParams['sortCodes'] = params.sortCodes.map(sortCode =>
      reassureOwnerIdExists(
        { ...sortCode, taxTreatment: taxTreatmentOrStandard(sortCode.key, sortCode.taxTreatment) },
        ownerId,
      ),
    );
    return insertSortCodes.run({ sortCodes }, client ?? this.db);
  }

  public async updateSortCode(params: IUpdateSortCodeParams) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await updateSortCode.run(reassureOwnerIdExists(params, ownerId), this.db);
    this.clearCache();
    return result;
  }

  public clearCache() {
    this.getSortCodesByIdLoader.clearAll();
    this.allSortCodesCache = null;
  }
}
