import { GraphQLError } from 'graphql';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { DepreciationCategoriesProvider } from '../providers/depreciation-categories.provider.js';
import { DepreciationCategoryAccountsProvider } from '../providers/depreciation-category-accounts.provider.js';
import type { DepreciationModule } from '../types.js';

export const depreciationCategoryAccountsResolvers: DepreciationModule.Resolvers = {
  Query: {
    depreciationCategoryAccounts: async (_, __, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      return injector
        .get(DepreciationCategoryAccountsProvider)
        .getAccountsByOwnerIdLoader.load(ownerId);
    },
  },
  Mutation: {
    setDepreciationCategoryAccount: (_, { input }, { injector }) =>
      injector.get(DepreciationCategoryAccountsProvider).setCategoryAccount({
        categoryId: input.categoryId,
        effectiveFromYear: input.effectiveFromYear,
        accumulatedDepreciationTaxCategoryId: input.accumulatedDepreciationTaxCategoryId ?? null,
      }),
    removeDepreciationCategoryAccount: (_, { categoryId, effectiveFromYear }, { injector }) =>
      injector
        .get(DepreciationCategoryAccountsProvider)
        .removeCategoryAccount({ categoryId, effectiveFromYear }),
  },
  DepreciationCategoryAccount: {
    id: row => `${row.owner_id}:${row.category_id}:${row.effective_from_year}`,
    category: async (row, _, { injector }) => {
      const category = await injector
        .get(DepreciationCategoriesProvider)
        .getDepreciationCategoriesByIdLoader.load(row.category_id);
      if (!category) {
        throw new GraphQLError(`Depreciation category with id ${row.category_id} not found`);
      }
      return category;
    },
    effectiveFromYear: row => row.effective_from_year,
    accumulatedDepreciationTaxCategory: async (row, _, { injector }) => {
      if (!row.accumulated_depreciation_tax_category_id) {
        return null;
      }
      const taxCategory = await injector
        .get(TaxCategoriesProvider)
        .taxCategoryByIdLoader.load(row.accumulated_depreciation_tax_category_id);
      return taxCategory ?? null;
    },
  },
};
