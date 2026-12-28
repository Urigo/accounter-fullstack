import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { lockedDepreciationCategoryAccountMessage } from '../helpers/depreciation-category-accounts.helper.js';
import type {
  IDeleteDepreciationCategoryAccountQuery,
  IGetAssetsBookedOnTaxCategoryQuery,
  IGetDepreciationCategoryAccountForUpdateQuery,
  IGetDepreciationCategoryAccountsByOwnerIdsQuery,
  IGetDepreciationCategoryAccountsByOwnerIdsResult,
  IUpsertDepreciationCategoryAccountQuery,
} from '../types.js';
import { DepreciationCategoriesProvider } from './depreciation-categories.provider.js';

// Row-level security shows the rows of every business in the read scope, so the owner is always
// part of the condition: a business never books by the mapping of another
const getDepreciationCategoryAccountsByOwnerIds = sql<IGetDepreciationCategoryAccountsByOwnerIdsQuery>`
  SELECT owner_id, category_id, effective_from_year, accumulated_depreciation_tax_category_id
  FROM accounter_schema.depreciation_category_accounts
  WHERE owner_id IN $$ownerIds
  ORDER BY category_id, effective_from_year;`;

const getDepreciationCategoryAccountForUpdate = sql<IGetDepreciationCategoryAccountForUpdateQuery>`
  SELECT accumulated_depreciation_tax_category_id
  FROM accounter_schema.depreciation_category_accounts
  WHERE owner_id = $ownerId!
    AND category_id = $categoryId!
    AND effective_from_year = $effectiveFromYear!
  FOR UPDATE;`;

const upsertDepreciationCategoryAccount = sql<IUpsertDepreciationCategoryAccountQuery>`
  INSERT INTO accounter_schema.depreciation_category_accounts
    (owner_id, category_id, effective_from_year, accumulated_depreciation_tax_category_id)
  VALUES ($ownerId!, $categoryId!, $effectiveFromYear!, $accumulatedDepreciationTaxCategoryId)
  ON CONFLICT (owner_id, category_id, effective_from_year)
  DO UPDATE SET
    accumulated_depreciation_tax_category_id = EXCLUDED.accumulated_depreciation_tax_category_id
  RETURNING owner_id, category_id, effective_from_year, accumulated_depreciation_tax_category_id;`;

const deleteDepreciationCategoryAccount = sql<IDeleteDepreciationCategoryAccountQuery>`
  DELETE FROM accounter_schema.depreciation_category_accounts
  WHERE owner_id = $ownerId!
    AND category_id = $categoryId!
    AND effective_from_year = $effectiveFromYear!
  RETURNING category_id;`;

// The cost account of an asset is the one set on its record or, without one, the tax category
// of the charge that bought it
const getAssetsBookedOnTaxCategory = sql<IGetAssetsBookedOnTaxCategoryQuery>`
  SELECT d.id
  FROM accounter_schema.depreciation d
  LEFT JOIN accounter_schema.charges c ON c.id = d.charge_id
  WHERE d.owner_id = $ownerId!
    AND (d.asset_tax_category_id = $taxCategoryId! OR c.tax_category_id = $taxCategoryId!)
  LIMIT 1;`;

export type DepreciationCategoryAccount = IGetDepreciationCategoryAccountsByOwnerIdsResult;

/**
 * Which accumulated depreciation account a business books each depreciation category to, from a
 * tax year on (`depreciation_category_accounts`). A business with no rows books every category to
 * the one account of its admin context.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class DepreciationCategoryAccountsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private depreciationCategoriesProvider: DepreciationCategoriesProvider,
    private taxCategoriesProvider: TaxCategoriesProvider,
    private authContextProvider: AuthContextProvider,
    private auditLogsProvider: AuditLogsProvider,
  ) {}

  private async batchAccountsByOwnerIds(ownerIds: readonly string[]) {
    const rows = await getDepreciationCategoryAccountsByOwnerIds.run({ ownerIds }, this.db);
    return filterByKeys(ownerIds, rows, row => row.owner_id);
  }

  /** The mapping rows of a business, by category and first year */
  public getAccountsByOwnerIdLoader = new DataLoader((ownerIds: readonly string[]) =>
    this.batchAccountsByOwnerIds(ownerIds),
  );

  /**
   * Saves the account of a category from a tax year on, for the request's business, replacing the
   * row of that category and year if there is one. Refused while the ledger lock reaches into that
   * year: the admin-context row stays locked until the write commits, so the lock cannot move in
   * between.
   */
  public async setCategoryAccount(params: {
    categoryId: string;
    effectiveFromYear: number;
    accumulatedDepreciationTaxCategoryId: string | null;
  }): Promise<DepreciationCategoryAccount> {
    const { categoryId, effectiveFromYear, accumulatedDepreciationTaxCategoryId } = params;
    const { ownerId, depreciation } = await this.adminContextProvider.getVerifiedAdminContext();
    if (
      !Number.isInteger(effectiveFromYear) ||
      effectiveFromYear < 2000 ||
      effectiveFromYear > 2100
    ) {
      throw new GraphQLError('The first tax year must be a year from 2000 to 2100.');
    }
    const category =
      await this.depreciationCategoriesProvider.getDepreciationCategoriesByIdLoader.load(
        categoryId,
      );
    if (!category) {
      throw new GraphQLError(`Depreciation category with id ${categoryId} not found`);
    }
    if (accumulatedDepreciationTaxCategoryId) {
      const taxCategory = await this.taxCategoriesProvider.taxCategoryByIdLoader.load(
        accumulatedDepreciationTaxCategoryId,
      );
      if (!taxCategory || taxCategory.owner_id !== ownerId) {
        throw new GraphQLError(
          `Tax category not found in this business: ${accumulatedDepreciationTaxCategoryId}`,
        );
      }
      // The yearly charge debits the expense accounts and a disposal credits the cost account:
      // with one of them as the accumulated account, both sides of a record would be one account
      if (
        [
          depreciation.rndDepreciationExpensesTaxCategoryId,
          depreciation.gnmDepreciationExpensesTaxCategoryId,
          depreciation.marketingDepreciationExpensesTaxCategoryId,
        ].includes(accumulatedDepreciationTaxCategoryId)
      ) {
        throw new GraphQLError(
          'A depreciation expense account cannot be the accumulated depreciation account of a depreciation category.',
        );
      }
      const assets = await getAssetsBookedOnTaxCategory.run(
        { ownerId, taxCategoryId: accumulatedDepreciationTaxCategoryId },
        this.db,
      );
      if (assets.length > 0) {
        throw new GraphQLError(
          'The cost account of a fixed asset cannot be the accumulated depreciation account of a depreciation category.',
        );
      }
    }

    const [row] = await this.db.transaction(async client => {
      await this.refuseLockedYear(client, effectiveFromYear);
      const [before] = await getDepreciationCategoryAccountForUpdate.run(
        { ownerId, categoryId, effectiveFromYear },
        client,
      );
      const saved = await upsertDepreciationCategoryAccount.run(
        { ownerId, categoryId, effectiveFromYear, accumulatedDepreciationTaxCategoryId },
        client,
      );
      await this.logChange(client, ownerId, categoryId, effectiveFromYear, {
        before: before ? { accountId: before.accumulated_depreciation_tax_category_id } : null,
        after: { accountId: accumulatedDepreciationTaxCategoryId },
      });
      return saved;
    });
    this.getAccountsByOwnerIdLoader.clear(ownerId);
    return row;
  }

  /**
   * Removes the row of a category and first year of the request's business: whether there was one.
   * Refused while the ledger lock reaches into that year, as saving is.
   */
  public async removeCategoryAccount(params: {
    categoryId: string;
    effectiveFromYear: number;
  }): Promise<boolean> {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const removed = await this.db.transaction(async client => {
      await this.refuseLockedYear(client, params.effectiveFromYear);
      const [before] = await getDepreciationCategoryAccountForUpdate.run(
        { ownerId, ...params },
        client,
      );
      if (!before) {
        return [];
      }
      const deleted = await deleteDepreciationCategoryAccount.run({ ownerId, ...params }, client);
      await this.logChange(client, ownerId, params.categoryId, params.effectiveFromYear, {
        before: { accountId: before.accumulated_depreciation_tax_category_id },
        after: null,
      });
      return deleted;
    });
    this.getAccountsByOwnerIdLoader.clear(ownerId);
    return removed.length > 0;
  }

  private async logChange(
    client: PoolClient,
    ownerId: string,
    categoryId: string,
    effectiveFromYear: number,
    change: {
      before: { accountId: string | null } | null;
      after: { accountId: string | null } | null;
    },
  ) {
    const authContext = await this.authContextProvider.getAuthContext();
    await this.auditLogsProvider.log(
      {
        ownerId,
        userId: authContext?.user?.userId,
        auth0UserId: authContext?.user?.auth0UserId ?? undefined,
        action: 'DEPRECIATION_CATEGORY_ACCOUNT_CHANGED',
        entity: 'DepreciationCategoryAccount',
        entityId: `${ownerId}:${categoryId}:${effectiveFromYear}`,
        details: { categoryId, effectiveFromYear, ...change },
      },
      client,
    );
  }

  private async refuseLockedYear(client: PoolClient, effectiveFromYear: number) {
    const ledgerLock = await this.adminContextProvider.getLedgerLockForUpdate(client);
    const message = lockedDepreciationCategoryAccountMessage(effectiveFromYear, ledgerLock);
    if (message) {
      throw new GraphQLError(message, { extensions: { code: 'LOCKED_PERIOD' } });
    }
  }
}
