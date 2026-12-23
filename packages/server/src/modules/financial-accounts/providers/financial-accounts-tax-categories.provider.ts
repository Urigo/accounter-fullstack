import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteFinancialAccountTaxCategoriesParams,
  IDeleteFinancialAccountTaxCategoriesQuery,
  IGetFinancialAccountTaxCategoriesByAccountIdsQuery,
  IInsertFinancialAccountTaxCategoriesParams,
  IInsertFinancialAccountTaxCategoriesQuery,
  IUpdateFinancialAccountTaxCategoryParams,
  IUpdateFinancialAccountTaxCategoryQuery,
} from '../types.js';

const getFinancialAccountTaxCategoriesByAccountIds = sql<IGetFinancialAccountTaxCategoriesByAccountIdsQuery>`
    SELECT *
    FROM accounter_schema.financial_accounts_tax_categories
    WHERE financial_account_id IN $$accountIds;`;

const updateFinancialAccountTaxCategory = sql<IUpdateFinancialAccountTaxCategoryQuery>`
      UPDATE accounter_schema.financial_accounts_tax_categories
      SET
      tax_category_id = COALESCE(
        $taxCategoryId,
        tax_category_id
      ),
      non_tradable_tax_category_id = $nonTradableTaxCategoryId
      WHERE
        financial_account_id = $financialAccountId
        AND currency = $currency
      RETURNING *;
    `;

const insertFinancialAccountTaxCategories = sql<IInsertFinancialAccountTaxCategoriesQuery>`
      INSERT INTO accounter_schema.financial_accounts_tax_categories (
        financial_account_id, currency, tax_category_id, non_tradable_tax_category_id, owner_id
      )
      VALUES $$financialAccountsTaxCategories(
        financialAccountId!, currency!, taxCategoryId!, nonTradableTaxCategoryId, ownerId!
      )
      RETURNING *;`;

const deleteFinancialAccountTaxCategories = sql<IDeleteFinancialAccountTaxCategoriesQuery>`
        DELETE FROM accounter_schema.financial_accounts_tax_categories
        WHERE financial_account_id = $financialAccountId
          AND currency IN $$currencies
        
        RETURNING *;
      `;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FinancialAccountsTaxCategoriesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchFinancialAccountTaxCategoriesByAccountIds(accountIds: readonly string[]) {
    const taxCategories = await getFinancialAccountTaxCategoriesByAccountIds.run(
      {
        accountIds,
      },
      this.db,
    );
    return filterByKeys(accountIds, taxCategories, tc => tc.financial_account_id);
  }

  public getFinancialAccountTaxCategoriesByFinancialAccountIdLoader = new DataLoader(
    (financialAccountId: readonly string[]) =>
      this.batchFinancialAccountTaxCategoriesByAccountIds(financialAccountId),
  );

  public async updateFinancialAccountTaxCategory(params: IUpdateFinancialAccountTaxCategoryParams) {
    const result = await updateFinancialAccountTaxCategory.run(params, this.db);
    if (params.financialAccountId) {
      this.invalidateByAccountId(params.financialAccountId);
    }
    return result;
  }

  public async deleteFinancialAccountTaxCategories(
    params: IDeleteFinancialAccountTaxCategoriesParams,
  ) {
    const result = await deleteFinancialAccountTaxCategories.run(params, this.db);
    if (params.financialAccountId) {
      this.invalidateByAccountId(params.financialAccountId);
    }
    return result;
  }

  public async insertFinancialAccountTaxCategories(
    params: IInsertFinancialAccountTaxCategoriesParams,
    client?: PoolClient,
  ) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const taxCategoriesWithOwnerId = params.financialAccountsTaxCategories.map(tc =>
      reassureOwnerIdExists(tc, ownerId),
    );
    const result = await insertFinancialAccountTaxCategories.run(
      { financialAccountsTaxCategories: taxCategoriesWithOwnerId },
      client ?? this.db,
    );
    for (const tc of params.financialAccountsTaxCategories) {
      if (tc.financialAccountId) {
        this.invalidateByAccountId(tc.financialAccountId);
      }
    }
    return result;
  }

  public invalidateByAccountId(financialAccountId: string) {
    this.getFinancialAccountTaxCategoriesByFinancialAccountIdLoader.clear(financialAccountId);
  }

  public clearCache() {
    this.getFinancialAccountTaxCategoriesByFinancialAccountIdLoader.clearAll();
  }
}
