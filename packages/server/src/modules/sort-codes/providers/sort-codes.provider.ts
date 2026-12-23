import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import {
  LockedPeriodClassificationError,
  lockedPeriodClassificationMessage,
} from '../../../shared/errors.js';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { standardSortCodeTaxTreatment } from '../helpers/tax-treatment.helper.js';
import type {
  IGetAllSortCodesQuery,
  IGetAllSortCodesResult,
  IGetSortCodeForUpdateQuery,
  IGetSortCodesByIdsQuery,
  IGetSortCodesByOwnerIdsQuery,
  IGetSortCodeUseUpToDateQuery,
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
  WHERE sc.key = ANY($sortCodesIds!::INTEGER[]);`;

const getSortCodesByOwnerIds = sql<IGetSortCodesByOwnerIdsQuery>`
  SELECT sc.*
  FROM accounter_schema.sort_codes sc
  WHERE sc.owner_id IN $$ownerIds;`;

const insertSortCode = sql<IInsertSortCodeQuery>`
    INSERT INTO accounter_schema.sort_codes (name, key, default_irs_code, owner_id, tax_treatment)
    VALUES ($name!, $key!, $defaultIrsCode, $ownerId!, $taxTreatment)
    RETURNING *;
  `;

const insertSortCodes = sql<IInsertSortCodesQuery>`
    INSERT INTO accounter_schema.sort_codes (name, key, default_irs_code, owner_id, tax_treatment)
    VALUES $$sortCodes(name!, key!, defaultIrsCode, ownerId!, taxTreatment)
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

const getSortCodeForUpdate = sql<IGetSortCodeForUpdateQuery>`
  SELECT sc.*
  FROM accounter_schema.sort_codes sc
  WHERE sc.key = $key! AND sc.owner_id = $ownerId!
  FOR UPDATE;`;

// The day before the earliest ledger record of the owner that is dated on or before the date (by
// either of its dates, as the ledger lock counts them) and posts to a business or tax category of
// this sort code. Null when there is no such record. It is the latest date the ledger lock can
// be moved back to for none of these records to be locked. With onlyInheritingIrsCode, only
// entities that have no IRS code of their own count.
const getSortCodeUseUpToDate = sql<IGetSortCodeUseUpToDateQuery>`
  SELECT (MIN(LEAST(lr.invoice_date, lr.value_date)) - 1)::date AS reopen_to
  FROM accounter_schema.financial_entities fe
  INNER JOIN accounter_schema.ledger_records lr
    ON lr.owner_id = $ownerId!
    AND (lr.invoice_date <= $date! OR lr.value_date <= $date!)
    AND (
      lr.debit_entity1 = fe.id
      OR lr.debit_entity2 = fe.id
      OR lr.credit_entity1 = fe.id
      OR lr.credit_entity2 = fe.id
    )
  WHERE fe.owner_id = $ownerId!
    AND fe.sort_code = $key!
    AND (NOT $onlyInheritingIrsCode!::boolean OR fe.irs_code IS NULL);`;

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
    private auditLogsProvider: AuditLogsProvider,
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
  public async addSortCode(params: OptionalOwnerId<IInsertSortCodeParams>) {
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

  /**
   * Updates a sort code of the request's owner. Returns the updated row, or nothing when the owner
   * has no sort code with this key.
   *
   * The reports of every year are computed from the sort code's current tax treatment and default
   * IRS code, so a change to either is refused (`LockedPeriodClassificationError`) when a ledger
   * record on or before the owner's ledger lock date uses the sort code, and is written to the
   * audit log when it goes through. The check, the update and the log entry share one transaction
   * that holds the admin-context row lock, so the ledger lock cannot move in between.
   */
  public async updateSortCode(
    params: IUpdateSortCodeParams,
    { userId }: { userId?: string | null } = {},
  ) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const values = reassureOwnerIdExists(params, ownerId);
    try {
      return await this.db.transaction(async client => {
        // Taken before the sort code row, whenever the update may change the classification. A
        // change of an entity's sort code holds this lock while its UPDATE takes a key-share lock
        // on the sort code row (the foreign key), so the other order here could deadlock with it.
        const asksForClassificationChange =
          values.key != null && (values.setTaxTreatment === true || values.defaultIrsCode != null);
        const ledgerLock = asksForClassificationChange
          ? await this.adminContextProvider.getLedgerLockForUpdate(client)
          : null;
        const [current] =
          values.key == null
            ? []
            : await getSortCodeForUpdate.run({ key: values.key, ownerId: values.ownerId }, client);
        if (!current) {
          return [];
        }

        const newTaxTreatment = values.setTaxTreatment
          ? (values.taxTreatment ?? null)
          : current.tax_treatment;
        // a null default IRS code keeps the stored one
        const newDefaultIrsCode = values.defaultIrsCode ?? current.default_irs_code;
        const taxTreatmentChanges = newTaxTreatment !== current.tax_treatment;
        const defaultIrsCodeChanges = newDefaultIrsCode !== current.default_irs_code;

        if (ledgerLock && (taxTreatmentChanges || defaultIrsCodeChanges)) {
          const [{ reopen_to: reopenTo }] = await getSortCodeUseUpToDate.run(
            {
              key: current.key,
              ownerId: current.owner_id,
              date: ledgerLock,
              // the default IRS code only reaches entities with no IRS code of their own
              onlyInheritingIrsCode: !taxTreatmentChanges,
            },
            client,
          );
          if (reopenTo) {
            throw new LockedPeriodClassificationError(
              lockedPeriodClassificationMessage({
                subject: `Sort code ${current.key} (${current.name})`,
                what: taxTreatmentChanges ? 'tax treatment' : 'default IRS code',
                ledgerLock,
                reopenTo,
              }),
              { sortCode: current.key, ledgerLock, reopenTo },
            );
          }
        }

        const updated = await updateSortCode.run(values, client);

        if (taxTreatmentChanges || defaultIrsCodeChanges) {
          await this.auditLogsProvider.log(
            {
              ownerId: current.owner_id,
              userId: userId ?? undefined,
              action: 'SORT_CODE_CLASSIFICATION_CHANGED',
              entity: 'SortCode',
              entityId: `${current.owner_id}|${current.key}`,
              details: {
                sortCode: current.key,
                ...(taxTreatmentChanges
                  ? { taxTreatment: { from: current.tax_treatment, to: newTaxTreatment } }
                  : {}),
                ...(defaultIrsCodeChanges
                  ? { defaultIrsCode: { from: current.default_irs_code, to: newDefaultIrsCode } }
                  : {}),
              },
            },
            client,
          );
        }
        return updated;
      });
    } finally {
      this.clearCache();
    }
  }

  public clearCache() {
    this.getSortCodesByIdLoader.clearAll();
    this.allSortCodesCache = null;
  }
}
