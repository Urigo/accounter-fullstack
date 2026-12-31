import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type { Currency } from '../../../shared/enums.js';
import {
  LockedPeriodClassificationError,
  lockedPeriodClassificationMessage,
} from '../../../shared/errors.js';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import {
  assertClassificationFromYear,
  planFieldChange,
} from '../helpers/classification-history.helper.js';
import type {
  IDeleteBusinessTaxCategoryParams,
  IDeleteBusinessTaxCategoryQuery,
  IDeleteTaxCategoryQuery,
  IGetAllTaxCategoriesQuery,
  IGetAllTaxCategoriesResult,
  IGetBusinessMatchesByTaxCategoryIdsQuery,
  IGetRevaluedTaxCategoriesByOwnerIdsQuery,
  IGetTaxCategoriesUsedInYearQuery,
  IGetTaxCategoryByBusinessIDsQuery,
  IGetTaxCategoryByFinancialAccountIdsAndCurrenciesQuery,
  IGetTaxCategoryByFinancialAccountIdsAndCurrenciesResult,
  IGetTaxCategoryByFinancialAccountIdsQuery,
  IGetTaxCategoryByFinancialAccountOwnerIdsQuery,
  IGetTaxCategoryByIDsQuery,
  IGetTaxCategoryBySortCodesQuery,
  IGetTaxCategoryForUpdateQuery,
  IInsertBusinessTaxCategoryParams,
  IInsertBusinessTaxCategoryQuery,
  IInsertTaxCategoryParams,
  IInsertTaxCategoryQuery,
  IReplaceTaxCategoriesQuery,
  IUpdateBusinessTaxCategoryParams,
  IUpdateBusinessTaxCategoryQuery,
  IUpdateTaxCategoryParams,
  IUpdateTaxCategoryQuery,
} from '../types.js';
import { ClassificationHistoryProvider } from './classification-history.provider.js';
import { LockedPeriodUseProvider } from './locked-period-use.provider.js';

/**
 * An account's tax category in a currency, with the non-tradable (לא סחיר) one a securities account
 * keeps next to it
 */
type AccountCurrencyTaxCategory = IGetAllTaxCategoriesResult &
  Pick<IGetTaxCategoryByFinancialAccountIdsAndCurrenciesResult, 'non_tradable_tax_category_id'>;

const getTaxCategoryByBusinessIDs = sql<IGetTaxCategoryByBusinessIDsQuery>`
SELECT fe.id, fe.name, fe.sort_code, fe.type, fe.created_at, fe.updated_at, fe.irs_code, fe.is_active, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end, tcm.business_id, tcm.owner_id
FROM accounter_schema.tax_categories tc
LEFT JOIN accounter_schema.financial_entities fe
  ON fe.id = tc.id
LEFT JOIN accounter_schema.business_tax_category_match tcm
  ON tcm.tax_category_id = tc.id
WHERE tcm.business_id IN $$BusinessIds;`;

const getTaxCategoryBySortCodes = sql<IGetTaxCategoryBySortCodesQuery>`
SELECT fe.id, fe.name, fe.sort_code, fe.type, fe.created_at, fe.updated_at, fe.irs_code, fe.is_active, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end, fe.owner_id
FROM accounter_schema.tax_categories tc
LEFT JOIN accounter_schema.financial_entities fe
  ON fe.id = tc.id
WHERE fe.sort_code IN $$sortCodes;`;

const getTaxCategoryByFinancialAccountIdsAndCurrencies = sql<IGetTaxCategoryByFinancialAccountIdsAndCurrenciesQuery>`
SELECT fe.id, fe.name, fe.sort_code, fe.type, fe.created_at, fe.updated_at, fe.owner_id, fe.irs_code, fe.is_active, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end, fatc.financial_account_id, fatc.currency, fatc.non_tradable_tax_category_id
FROM accounter_schema.financial_accounts_tax_categories fatc
LEFT JOIN accounter_schema.tax_categories tc
  ON fatc.tax_category_id = tc.id
LEFT JOIN accounter_schema.financial_entities fe
  ON fatc.tax_category_id = fe.id
WHERE fatc.currency IN $$Currencies
AND fatc.financial_account_id IN $$FinancialAccountIds;`;

// Every tax category of the owners' accounts: a securities account's non-tradable ones as well
const getTaxCategoryByFinancialAccountOwnerIds = sql<IGetTaxCategoryByFinancialAccountOwnerIdsQuery>`
SELECT fe.id, fe.name, fe.sort_code, fe.type, fe.created_at, fe.updated_at, fe.owner_id, fe.irs_code, fe.is_active, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end, fatc.financial_account_id, fatc.currency, fa.owner as "financial_account_owner_id"
FROM accounter_schema.financial_accounts_tax_categories fatc
CROSS JOIN LATERAL (
  SELECT fatc.tax_category_id AS id
  UNION ALL
  SELECT fatc.non_tradable_tax_category_id WHERE fatc.non_tradable_tax_category_id IS NOT NULL
) account_tc
LEFT JOIN accounter_schema.tax_categories tc
  ON account_tc.id = tc.id
LEFT JOIN accounter_schema.financial_entities fe
  ON account_tc.id = fe.id
LEFT JOIN accounter_schema.financial_accounts fa
  ON fa.id = fatc.financial_account_id
WHERE fa.owner IN $$ownerIds;`;

const getTaxCategoryByFinancialAccountIds = sql<IGetTaxCategoryByFinancialAccountIdsQuery>`
SELECT fe.id, fe.name, fe.sort_code, fe.type, fe.created_at, fe.updated_at, fe.owner_id, fe.irs_code, fe.is_active, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end, fatc.financial_account_id, fatc.currency, fatc.non_tradable_tax_category_id
FROM accounter_schema.financial_accounts_tax_categories fatc
LEFT JOIN accounter_schema.tax_categories tc
  ON fatc.tax_category_id = tc.id
LEFT JOIN accounter_schema.financial_entities fe
  ON fatc.tax_category_id = fe.id
WHERE fatc.financial_account_id IN $$financialAccountIds;`;

const getTaxCategoryByIDs = sql<IGetTaxCategoryByIDsQuery>`
SELECT fe.*, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end
FROM accounter_schema.tax_categories tc
LEFT JOIN accounter_schema.financial_entities fe
  ON fe.id = tc.id
WHERE tc.id IN $$Ids;`;

const getAllTaxCategories = sql<IGetAllTaxCategoriesQuery>`
SELECT fe.*, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end
FROM accounter_schema.tax_categories tc
LEFT JOIN accounter_schema.financial_entities fe
  ON fe.id = tc.id;`;

// The tax categories that are a debit or credit entity of a ledger record whose invoice date falls
// in the calendar year, the date the yearly reports go by. RLS scopes the ledger records.
const getTaxCategoriesUsedInYear = sql<IGetTaxCategoriesUsedInYearQuery>`
SELECT fe.*, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end
FROM accounter_schema.tax_categories tc
LEFT JOIN accounter_schema.financial_entities fe
  ON fe.id = tc.id
WHERE tc.id IN (
  SELECT entity.id
  FROM accounter_schema.ledger_records lr
  CROSS JOIN LATERAL (
    VALUES (lr.debit_entity1), (lr.debit_entity2), (lr.credit_entity1), (lr.credit_entity2)
  ) AS entity(id)
  WHERE lr.invoice_date >= make_date($year::INTEGER, 1, 1)
    AND lr.invoice_date < make_date($year::INTEGER + 1, 1, 1)
);`;

// The tax categories the year-end exchange revaluation also revalues, beside the account ones
const getRevaluedTaxCategoriesByOwnerIds = sql<IGetRevaluedTaxCategoriesByOwnerIdsQuery>`
SELECT fe.*, tc.hashavshevet_name, tc.tax_excluded, tc.revalue_at_year_end
FROM accounter_schema.tax_categories tc
INNER JOIN accounter_schema.financial_entities fe
  ON fe.id = tc.id
WHERE tc.revalue_at_year_end IS TRUE
AND fe.owner_id IN $$ownerIds;`;

const getBusinessMatchesByTaxCategoryIds = sql<IGetBusinessMatchesByTaxCategoryIdsQuery>`
SELECT tcm.tax_category_id, tcm.business_id
FROM accounter_schema.business_tax_category_match tcm
INNER JOIN accounter_schema.financial_entities fe
  ON fe.id = tcm.business_id
WHERE tcm.tax_category_id IN $$taxCategoryIds
ORDER BY fe.name;`;

const updateTaxCategory = sql<IUpdateTaxCategoryQuery>`
UPDATE accounter_schema.tax_categories
SET
hashavshevet_name = COALESCE(
  $hashavshevetName,
  hashavshevet_name
),
tax_excluded = COALESCE(
  $taxExcluded,
  tax_excluded
),
revalue_at_year_end = COALESCE(
  $revalueAtYearEnd,
  revalue_at_year_end
)
WHERE id = $taxCategoryId
RETURNING *;
`;

// The tax category row, locked for the update, with the tax treatment of its sort code
const getTaxCategoryForUpdate = sql<IGetTaxCategoryForUpdateQuery>`
SELECT tc.id, tc.tax_excluded, fe.name, fe.sort_code, fe.owner_id, sc.tax_treatment
FROM accounter_schema.tax_categories tc
INNER JOIN accounter_schema.financial_entities fe
  ON fe.id = tc.id
LEFT JOIN accounter_schema.sort_codes sc
  ON sc.key = fe.sort_code
  AND sc.owner_id = fe.owner_id
WHERE tc.id = $taxCategoryId!
FOR UPDATE OF tc;`;

const updateBusinessTaxCategory = sql<IUpdateBusinessTaxCategoryQuery>`
UPDATE accounter_schema.business_tax_category_match
SET
tax_category_id = COALESCE(
  $taxCategoryId,
  tax_category_id
)
WHERE
  owner_id = $ownerId
  AND business_id = $businessId
RETURNING *;
`;

const insertTaxCategory = sql<IInsertTaxCategoryQuery>`
  INSERT INTO accounter_schema.tax_categories (id, hashavshevet_name, tax_excluded, revalue_at_year_end, owner_id)
  VALUES ($id, $hashavshevetName, $taxExcluded, COALESCE($revalueAtYearEnd, FALSE), $ownerId!)
  RETURNING *;`;

const insertBusinessTaxCategory = sql<IInsertBusinessTaxCategoryQuery>`
  INSERT INTO accounter_schema.business_tax_category_match (business_id, owner_id, tax_category_id)
  VALUES ($businessId!, $ownerId!, $taxCategoryId!)
  RETURNING *;`;

const deleteBusinessTaxCategory = sql<IDeleteBusinessTaxCategoryQuery>`
  DELETE FROM accounter_schema.business_tax_category_match
  WHERE
    business_id = $businessId
    AND owner_id = $ownerId
  RETURNING *;`;

const deleteTaxCategory = sql<IDeleteTaxCategoryQuery>`
  DELETE FROM accounter_schema.tax_categories
  WHERE
    id = $taxCategoryId
  RETURNING *;`;

const replaceTaxCategories = sql<IReplaceTaxCategoriesQuery>`
    WITH accounts AS (
      UPDATE accounter_schema.financial_accounts_tax_categories
      SET tax_category_id = $targetTaxCategoryId
      WHERE tax_category_id = $taxCategoryIdToReplace
      RETURNING financial_account_id
    ),
    non_tradable_accounts AS (
      UPDATE accounter_schema.financial_accounts_tax_categories
      SET non_tradable_tax_category_id = $targetTaxCategoryId
      WHERE non_tradable_tax_category_id = $taxCategoryIdToReplace
      RETURNING financial_account_id
    ),
    business_match AS (
      UPDATE accounter_schema.business_tax_category_match
      SET tax_category_id = $targetTaxCategoryId
      WHERE tax_category_id = $taxCategoryIdToReplace
      RETURNING business_id
    ),
    depreciation_category_accounts AS (
      UPDATE accounter_schema.depreciation_category_accounts
      SET accumulated_depreciation_tax_category_id = $targetTaxCategoryId
      WHERE accumulated_depreciation_tax_category_id = $taxCategoryIdToReplace
      RETURNING category_id
    )
    UPDATE accounter_schema.charges
      SET tax_category_id = $targetTaxCategoryId
      WHERE tax_category_id = $taxCategoryIdToReplace
    RETURNING id;
  `;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TaxCategoriesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private auditLogsProvider: AuditLogsProvider,
    private lockedPeriodUseProvider: LockedPeriodUseProvider,
    private classificationHistoryProvider: ClassificationHistoryProvider,
  ) {}

  private async batchTaxCategoryByBusinessIDs(
    businessIds: readonly string[],
  ): Promise<(IGetAllTaxCategoriesResult | undefined)[]> {
    const taxCategories = await getTaxCategoryByBusinessIDs.run(
      {
        BusinessIds: Array.from(new Set(businessIds)),
      },
      this.db,
    );
    // TODO: temporary type casting, should be fixed later
    return findByKeys(businessIds, taxCategories, tc => tc.business_id) as unknown as (
      IGetAllTaxCategoriesResult | undefined
    )[];
  }

  public taxCategoryByBusinessIDsLoader = new DataLoader((businessIds: readonly string[]) =>
    this.batchTaxCategoryByBusinessIDs(businessIds),
  );

  private async batchTaxCategoryByIDs(
    ids: readonly string[],
  ): Promise<(IGetAllTaxCategoriesResult | undefined)[]> {
    const taxCategories = await getTaxCategoryByIDs.run(
      {
        Ids: ids,
      },
      this.db,
    );
    return findByKeys(ids, taxCategories, tc => tc.id);
  }

  public taxCategoryByIdLoader = new DataLoader((ids: readonly string[]) =>
    this.batchTaxCategoryByIDs(ids),
  );

  private async batchTaxCategoriesBySortCodes(
    sortCodes: readonly number[],
  ): Promise<IGetAllTaxCategoriesResult[][]> {
    const taxCategories = await getTaxCategoryBySortCodes.run(
      {
        sortCodes: [...sortCodes],
      },
      this.db,
    );
    return filterByKeys(sortCodes, taxCategories, tc => tc.sort_code);
  }

  public taxCategoriesBySortCodeLoader = new DataLoader((sortCodes: readonly number[]) =>
    this.batchTaxCategoriesBySortCodes(sortCodes),
  );

  private async batchTaxCategoryByFinancialAccountIdsAndCurrencies(
    entries: readonly { financialAccountId: string; currency: Currency }[],
  ): Promise<(AccountCurrencyTaxCategory | undefined)[]> {
    const taxCategories = await getTaxCategoryByFinancialAccountIdsAndCurrencies.run(
      {
        FinancialAccountIds: Array.from(new Set(entries.map(e => e.financialAccountId))),
        Currencies: Array.from(new Set(entries.map(e => e.currency))),
      },
      this.db,
    );
    return entries.map(
      ({ financialAccountId, currency }) =>
        taxCategories.find(
          tc => tc.financial_account_id === financialAccountId && tc.currency === currency,
        ) as unknown as AccountCurrencyTaxCategory | undefined, // TODO: temporary type casting, should be fixed later
    );
  }

  public taxCategoryByFinancialAccountIdsAndCurrenciesLoader = new DataLoader(
    (keys: readonly { financialAccountId: string; currency: Currency }[]) =>
      this.batchTaxCategoryByFinancialAccountIdsAndCurrencies(keys),
    {
      cacheKeyFn: key => `${key.financialAccountId}-${key.currency}`,
    },
  );

  private async batchTaxCategoryByFinancialAccountOwnerIds(ownerIds: readonly string[]) {
    const taxCategories = await getTaxCategoryByFinancialAccountOwnerIds.run(
      {
        ownerIds,
      },
      this.db,
    );
    return filterByKeys(ownerIds, taxCategories, tc => tc.financial_account_owner_id);
  }

  public taxCategoryByFinancialAccountOwnerIdsLoader = new DataLoader((keys: readonly string[]) =>
    this.batchTaxCategoryByFinancialAccountOwnerIds(keys),
  );

  private async batchTaxCategoryByFinancialAccountIds(financialAccountIds: readonly string[]) {
    const taxCategories = await getTaxCategoryByFinancialAccountIds.run(
      {
        financialAccountIds,
      },
      this.db,
    );
    return filterByKeys(financialAccountIds, taxCategories, tc => tc.financial_account_id);
  }

  public taxCategoryByFinancialAccountIdsLoader = new DataLoader((keys: readonly string[]) =>
    this.batchTaxCategoryByFinancialAccountIds(keys),
  );

  private async batchBusinessIdsByTaxCategoryIds(taxCategoryIds: readonly string[]) {
    const matches = await getBusinessMatchesByTaxCategoryIds.run({ taxCategoryIds }, this.db);
    // The query orders by business name, so each bucket comes out sorted.
    return filterByKeys(taxCategoryIds, matches, match => match.tax_category_id).map(
      categoryMatches => categoryMatches.map(match => match.business_id),
    );
  }

  /** Reverse of `taxCategoryByBusinessIDsLoader`: the businesses this tax category is the default for. */
  public businessIdsByTaxCategoryIdLoader = new DataLoader((taxCategoryIds: readonly string[]) =>
    this.batchBusinessIdsByTaxCategoryIds(taxCategoryIds),
  );

  private async batchRevaluedTaxCategoriesByOwnerIds(ownerIds: readonly string[]) {
    const taxCategories = await getRevaluedTaxCategoriesByOwnerIds.run({ ownerIds }, this.db);
    return filterByKeys(ownerIds, taxCategories, tc => tc.owner_id);
  }

  /**
   * The tax categories of an owner whose foreign-currency balance the year-end exchange revaluation
   * revalues (`revalue_at_year_end`), beside the tax categories of its financial accounts
   */
  public revaluedTaxCategoriesByOwnerIdLoader = new DataLoader((ownerIds: readonly string[]) =>
    this.batchRevaluedTaxCategoriesByOwnerIds(ownerIds),
  );

  public getAllTaxCategories() {
    return getAllTaxCategories.run(undefined, this.db);
  }

  /** The tax categories in a ledger record whose invoice date falls in `year` */
  public getTaxCategoriesUsedInYear(year: number): Promise<IGetAllTaxCategoriesResult[]> {
    return getTaxCategoriesUsedInYear.run({ year }, this.db);
  }

  /**
   * Updates the tax category's own fields. Returns the updated row, or nothing when there is no
   * such tax category.
   *
   * The tax computation of every year reads the current tax-excluded flag of the tax categories
   * under a sort code that has a tax treatment: the flag decides whether the category's amounts
   * are adjusted (`calculateTaxAmounts` in `reports/helpers/tax.helper.ts`). Under a sort code
   * with no tax treatment nothing reads it. So a change of the flag is refused
   * (`LockedPeriodClassificationError`) when the category's sort code has a tax treatment and a
   * ledger record on or before the owner's ledger lock date posts to the category, and every
   * change of the flag is written to the audit log. The check, the update and the log entry
   * share one transaction that holds the admin-context row lock, so the ledger lock cannot move
   * in between. Giving the sort code a treatment later, or moving the category under one that
   * has it, is refused the same way while a locked record uses them.
   *
   * With `fromYear` the new flag holds from that tax year on and the earlier years keep the one
   * they had (`classification-history.helper.ts`); only locked records with an invoice date in
   * that year or later are then in the way.
   */
  public async updateTaxCategory(
    params: IUpdateTaxCategoryParams & { fromYear?: number | null },
    { userId }: { userId?: string | null } = {},
  ) {
    const taxCategoryId = params.taxCategoryId;
    if (!taxCategoryId) {
      return [];
    }
    try {
      return await this.db.transaction(async client => {
        const [current] = await getTaxCategoryForUpdate.run({ taxCategoryId }, client);
        if (!current) {
          return [];
        }

        const { fromYear = null, ...values } = params;
        assertClassificationFromYear(fromYear);
        // a null flag in an update keeps the stored one
        const from = !!current.tax_excluded;
        const to = values.taxExcluded ?? from;
        // taken before the history is read, so the history is the one the write is made against
        const timeline =
          values.taxExcluded == null
            ? null
            : (await this.adminContextProvider.getLedgerLockForUpdate(client),
              await this.classificationHistoryProvider.getTimeline(client));
        const plan = timeline
          ? planFieldChange(timeline.pastTaxExcluded(current.id), from, to, fromYear)
          : null;
        const taxExcludedChanges = plan != null;

        // The flag is read under a sort code with a tax treatment. Where the category or its sort
        // code had another classification in some year, that year may have had one too.
        const readByTaxComputation =
          !!current.tax_treatment ||
          (timeline != null &&
            (timeline.pastSortCodes(current.id).length > 0 ||
              (current.sort_code != null &&
                current.owner_id != null &&
                timeline.pastTaxTreatments(current.owner_id, current.sort_code).length > 0)));
        if (plan && readByTaxComputation) {
          const lockedUse = await this.lockedPeriodUseProvider.getLockedPeriodUse(
            client,
            [current.id],
            new Map([[current.id, plan.firstChangedYear ?? 0]]),
          );
          const reopenTo = lockedUse?.reopenToByEntity.get(current.id);
          if (lockedUse && reopenTo) {
            const earliestFromYear = lockedUse.earliestFromYearByEntity.get(current.id) ?? 0;
            throw new LockedPeriodClassificationError(
              lockedPeriodClassificationMessage({
                subject: `Tax category "${current.name}"`,
                what: 'tax-excluded flag',
                ledgerLock: lockedUse.ledgerLock,
                reopenTo,
                earliestFromYear,
              }),
              {
                financialEntityIds: [current.id],
                ledgerLock: lockedUse.ledgerLock,
                reopenTo,
                earliestFromYear,
              },
            );
          }
        }

        const updated = await updateTaxCategory.run(values, client);

        if (plan) {
          const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
          await this.classificationHistoryProvider.applyEntityPlan(
            client,
            { ownerId: current.owner_id ?? ownerId, entityId: current.id, field: 'TAX_EXCLUDED' },
            plan,
          );
        }

        if (taxExcludedChanges) {
          const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
          await this.auditLogsProvider.log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: 'FINANCIAL_ENTITY_CLASSIFICATION_CHANGED',
              entity: 'FinancialEntity',
              entityId: current.id,
              details: {
                name: current.name,
                type: 'tax_category',
                taxExcluded: { from: !to, to },
                ...(fromYear == null ? {} : { fromYear }),
              },
            },
            client,
          );
        }
        return updated;
      });
    } finally {
      this.invalidateTaxCategoryById(taxCategoryId);
    }
  }

  public updateBusinessTaxCategory(params: IUpdateBusinessTaxCategoryParams) {
    if (params.taxCategoryId) this.invalidateTaxCategoryById(params.taxCategoryId);
    return updateBusinessTaxCategory.run(params, this.db);
  }

  public async insertTaxCategory(params: OptionalOwnerId<IInsertTaxCategoryParams>) {
    if (!params.id) {
      throw new Error('Missing required parameters');
    }
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    return insertTaxCategory.run(reassureOwnerIdExists(params, ownerId), this.db).catch(error => {
      console.error(`Failed to insert tax category: ${error.message}`);
      throw error;
    });
  }

  public insertBusinessTaxCategory(params: IInsertBusinessTaxCategoryParams, client?: PoolClient) {
    this.businessIdsByTaxCategoryIdLoader.clearAll();
    this.taxCategoryByBusinessIDsLoader.clearAll();
    return insertBusinessTaxCategory.run(params, client ?? this.db);
  }

  public deleteBusinessTaxCategory(params: IDeleteBusinessTaxCategoryParams) {
    this.businessIdsByTaxCategoryIdLoader.clearAll();
    this.taxCategoryByBusinessIDsLoader.clearAll();
    return deleteBusinessTaxCategory.run(params, this.db);
  }

  public async deleteTaxCategoryById(taxCategoryId: string) {
    const entity = await this.taxCategoryByIdLoader.load(taxCategoryId);
    if (!entity) {
      throw new Error(`Tax category with id ${taxCategoryId} not found`);
    }
    this.invalidateTaxCategoryById(taxCategoryId);

    // delete tax category
    await deleteTaxCategory.run({ taxCategoryId }, this.db);
  }

  public async replaceTaxCategory(
    targetTaxCategoryId: string,
    taxCategoryIdToReplace: string,
    deleteTaxCategory: boolean = false,
  ) {
    const [taxCategoryToReplace, taxCategory] = await Promise.all([
      this.taxCategoryByIdLoader.load(targetTaxCategoryId),
      this.taxCategoryByIdLoader.load(taxCategoryIdToReplace),
    ]);
    if (!taxCategoryToReplace) {
      throw new Error(`Tax category with id ${taxCategoryIdToReplace} not found`);
    }
    if (!taxCategory) {
      throw new Error(`Tax category with id ${targetTaxCategoryId} not found`);
    }
    this.invalidateTaxCategoryById(taxCategoryIdToReplace);
    this.invalidateTaxCategoryById(targetTaxCategoryId);

    await replaceTaxCategories.run(
      {
        targetTaxCategoryId,
        taxCategoryIdToReplace,
      },
      this.db,
    );

    if (deleteTaxCategory) {
      await this.deleteTaxCategoryById(taxCategoryIdToReplace);
    }
  }

  public invalidateTaxCategoryById(taxCategoryId: string) {
    this.taxCategoryByBusinessIDsLoader.clearAll();
    this.taxCategoryByFinancialAccountIdsAndCurrenciesLoader.clearAll();
    this.taxCategoryByFinancialAccountIdsLoader.clearAll();
    this.taxCategoryByFinancialAccountOwnerIdsLoader.clearAll();
    this.taxCategoriesBySortCodeLoader.clearAll();
    this.businessIdsByTaxCategoryIdLoader.clearAll();
    this.revaluedTaxCategoriesByOwnerIdLoader.clearAll();
    this.taxCategoryByIdLoader.clear(taxCategoryId);
  }

  public clearCache() {
    this.taxCategoryByIdLoader.clearAll();
    this.taxCategoriesBySortCodeLoader.clearAll();
    this.taxCategoryByBusinessIDsLoader.clearAll();
    this.taxCategoryByFinancialAccountIdsAndCurrenciesLoader.clearAll();
    this.taxCategoryByFinancialAccountIdsLoader.clearAll();
    this.taxCategoryByFinancialAccountOwnerIdsLoader.clearAll();
    this.businessIdsByTaxCategoryIdLoader.clearAll();
    this.revaluedTaxCategoriesByOwnerIdLoader.clearAll();
  }
}
