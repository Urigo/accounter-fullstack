import { GraphQLError } from 'graphql';
import { LockedPeriodClassificationError } from '../../../shared/errors.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import {
  hasFinancialEntitiesCoreProperties,
  irsCodeUpdateParams,
} from '../helpers/financial-entities.helper.js';
import { assertValidUsedInYear } from '../helpers/used-in-year.helper.js';
import { BusinessesProvider } from '../providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../providers/tax-categories.provider.js';
import type {
  FinancialEntitiesModule,
  IGetBusinessesByIdsResult,
  IUpdateTaxCategoryParams,
} from '../types.js';
import { commonTaxChargeFields } from './common.js';

export const taxCategoriesResolvers: FinancialEntitiesModule.Resolvers = {
  Query: {
    taxCategories: async (_parent, { usedInYear }, { injector }) => {
      assertValidUsedInYear(usedInYear);
      const provider = injector.get(TaxCategoriesProvider);
      const taxCategories = await (usedInYear == null
        ? provider.getAllTaxCategories()
        : provider.getTaxCategoriesUsedInYear(usedInYear));
      return taxCategories.filter(c => !!c.name);
    },
    taxCategory: async (_, { id }, { injector }) => {
      const res = await injector.get(TaxCategoriesProvider).taxCategoryByIdLoader.load(id);
      if (!res) {
        // A GraphQLError reaches the client as is; a plain Error is masked.
        throw new GraphQLError(`Tax category with ID="${id}" not found`, {
          extensions: { code: 'NOT_FOUND' },
        });
      }
      return res;
    },
    taxCategoryByBusinessId: async (_, args, { injector }) => {
      const { businessId } = args;
      return injector
        .get(TaxCategoriesProvider)
        .taxCategoryByBusinessIDsLoader.load(businessId)
        .then(res => res ?? null);
    },
  },
  Mutation: {
    updateTaxCategory: async (_, { taxCategoryId, fields }, { injector }) => {
      const adjustedFields: IUpdateTaxCategoryParams = {
        hashavshevetName: fields.hashavshevetName,
        taxExcluded: fields.taxExcluded,
        revalueAtYearEnd: fields.revalueAtYearEnd,
        taxCategoryId,
      };
      try {
        const userId = await getActingUserId(injector);
        // The entity's fields and the tax category's own are one transaction: a refusal of
        // either (the ledger lock, below) leaves both as they were.
        await injector.get(TenantAwareDBClient).transaction(async () => {
          if (hasFinancialEntitiesCoreProperties(fields)) {
            await injector.get(FinancialEntitiesProvider).updateFinancialEntity(
              {
                ...fields,
                financialEntityId: taxCategoryId,
                ...irsCodeUpdateParams(fields),
                fromYear: fields.classificationFromYear,
                // `null` makes the SQL's COALESCE keep the stored flag, as `updateBusiness` does
                isActive: fields.isActive ?? null,
              },
              { userId },
            );
          }

          if (
            fields.hashavshevetName ||
            fields.taxExcluded != null ||
            fields.revalueAtYearEnd != null
          ) {
            await injector
              .get(TaxCategoriesProvider)
              .updateTaxCategory(
                { ...adjustedFields, fromYear: fields.classificationFromYear },
                { userId },
              )
              .catch((e: Error) => {
                if (e instanceof LockedPeriodClassificationError) {
                  throw e;
                }
                const message = `Error updating tax category for business ID="${taxCategoryId}"`;
                console.error(`${message}: ${e}`);
                throw new Error(message);
              });
          }
        });

        const updatedTaxCategory = await injector
          .get(TaxCategoriesProvider)
          .taxCategoryByIdLoader.load(taxCategoryId);
        if (!updatedTaxCategory) {
          throw new Error(`Updated tax category not found`);
        }
        return updatedTaxCategory;
      } catch (e) {
        // a refusal over the ledger lock tells the user what to do; it must reach them as it is
        if (e instanceof LockedPeriodClassificationError) {
          throw e;
        }
        return {
          __typename: 'CommonError',
          message: `Failed to update tax category ID="${taxCategoryId}": ${(e as Error).message}`,
        };
      }
    },
    insertTaxCategory: async (_, { fields }, { injector }) => {
      try {
        const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

        const [financialEntity] = await injector
          .get(FinancialEntitiesProvider)
          .insertFinancialEntity({
            ownerId,
            name: fields.name,
            sortCode: fields.sortCode,
            type: 'tax_category',
            // Without an IRS code of its own, the category follows its sort code's default IRS
            // code: copying the default in would make it an override that overrides nothing.
            irsCode: fields.irsCode ?? null,
            isActive: fields.isActive ?? true,
          })
          .catch((e: Error) => {
            const message = `Failed to create financial entity: ${e.message}`;
            console.error(`${message}: ${e}`);
            throw new Error(message);
          });

        if (!financialEntity) {
          throw new Error('Failed to create core financial entity');
        }

        const [taxCategory] = await injector.get(TaxCategoriesProvider).insertTaxCategory({
          id: financialEntity.id,
          hashavshevetName: fields.hashavshevetName,
          taxExcluded: fields.taxExcluded ?? false,
          revalueAtYearEnd: fields.revalueAtYearEnd ?? false,
        });

        return { ...financialEntity, ...taxCategory };
      } catch (e) {
        const message = 'Failed to create tax category';
        console.error(`${message}: ${e}`);
        throw new GraphQLError(message);
      }
    },
  },
  TaxCategory: {
    __isTypeOf: parent => 'hashavshevet_name' in parent,
    // The parent is a DB row, so every field whose GraphQL name differs from its
    // column name needs an explicit mapping — `TaxCategory` cannot spread
    // `commonFinancialEntityFields`, which is typed against the business row.
    id: parent => parent.id,
    ownerId: parent => parent.owner_id,
    name: parent => parent.name,
    irsCode: parent => parent.irs_code,
    createdAt: parent => parent.created_at,
    updatedAt: parent => parent.updated_at,
    isActive: parent => parent.is_active ?? true,
    taxExcluded: parent => !!parent.tax_excluded,
    revalueAtYearEnd: parent => !!parent.revalue_at_year_end,
    businesses: async (parent, _, { injector }) => {
      const businessIds = await injector
        .get(TaxCategoriesProvider)
        .businessIdsByTaxCategoryIdLoader.load(parent.id);
      if (businessIds.length === 0) {
        return [];
      }
      const businesses = await injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.loadMany(businessIds);

      const rows: IGetBusinessesByIdsResult[] = [];
      for (const business of businesses) {
        // `loadMany` reports a rejected batch as a per-key Error instead of
        // throwing, so swallowing these would make a failed query read as "this
        // category has no businesses".
        if (business instanceof Error) {
          const message = `Failed to load businesses of tax category ID="${parent.id}"`;
          console.error(`${message}: ${business.message}`);
          throw new GraphQLError(message);
        }
        // A match row can outlive its business row; skip those misses rather
        // than failing the category over one dangling reference.
        if (business) {
          rows.push(business);
        }
      }
      return rows;
    },
  },
  CommonCharge: commonTaxChargeFields,
  FinancialCharge: commonTaxChargeFields,
  ConversionCharge: commonTaxChargeFields,
  SalaryCharge: commonTaxChargeFields,
  InternalTransferCharge: commonTaxChargeFields,
  DividendCharge: commonTaxChargeFields,
  BusinessTripCharge: commonTaxChargeFields,
  MonthlyVatCharge: commonTaxChargeFields,
  BankDepositCharge: commonTaxChargeFields,
  ForeignSecuritiesCharge: commonTaxChargeFields,
  CreditcardBankCharge: commonTaxChargeFields,
  LtdFinancialEntity: {
    taxCategory: async (parent, _, { injector }) => {
      const taxCategory = await injector
        .get(TaxCategoriesProvider)
        .taxCategoryByBusinessIDsLoader.load(parent.id);
      // The field is nullable: many businesses (e.g. auto-generated ones) have no
      // tax category yet, and the management screen lists them all, so return null
      // rather than throwing when none is matched.
      return taxCategory ? { ...taxCategory, isActive: taxCategory.is_active ?? true } : null;
    },
  },
};
