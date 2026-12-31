import { GraphQLError } from 'graphql';
import { LockedPeriodClassificationError } from '../../../shared/errors.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { reportYearOfPeriod } from '../../financial-entities/helpers/business-transactions.helper.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { SortCodesProvider } from '../providers/sort-codes.provider.js';
import type { SortCodesModule } from '../types.js';
import { commonFinancialEntityFields } from './common.js';

export const sortCodesResolvers: SortCodesModule.Resolvers = {
  Query: {
    allSortCodes: async (_, __, { injector }) => {
      try {
        return await injector.get(SortCodesProvider).getAllSortCodes();
      } catch (e) {
        console.error('Error fetching sort codes', e);
        throw new GraphQLError((e as Error)?.message ?? 'Error fetching sort codes');
      }
    },
    allSortCodesByBusiness: async (_, { ownerId }, { injector }) => {
      try {
        return await injector.get(SortCodesProvider).getSortCodesByOwnerIdLoader.load(ownerId);
      } catch (e) {
        console.error(`Error fetching sort codes for business ${ownerId}`, e);
        throw new GraphQLError(
          (e as Error)?.message ?? `Error fetching sort codes for business ${ownerId}`,
        );
      }
    },
    sortCode: async (_, { key, ownerId }, { injector }) => {
      try {
        return await injector
          .get(SortCodesProvider)
          .getSortCodesByIdLoader.load({ key, ownerId })
          .then(sortCode => sortCode ?? null);
      } catch (e) {
        console.error(`Error fetching sort code ${key}`, e);
        throw new GraphQLError((e as Error)?.message ?? `Error fetching sort code ${key}`);
      }
    },
  },

  Mutation: {
    addSortCode: (_, args, { injector }) => {
      const { key, name, defaultIrsCode } = args;
      return injector
        .get(SortCodesProvider)
        .addSortCode({
          key,
          name,
          defaultIrsCode: defaultIrsCode ?? undefined,
          // omitted: the provider suggests the standard treatment of the key; null: none
          ...('taxTreatment' in args ? { taxTreatment: args.taxTreatment ?? null } : {}),
        })
        .catch(e => {
          console.error(
            `Error adding sort code: key=${key}, name=${name}`,
            JSON.stringify(e, null, 2),
          );
          throw new GraphQLError(`Error adding sort code "${name}"`);
        })
        .then(() => true);
    },
    updateSortCode: async (_, { key, fields }, { injector }) => {
      const userId = await getActingUserId(injector);
      return injector
        .get(SortCodesProvider)
        .updateSortCode(
          {
            key,
            name: fields.name,
            defaultIrsCode: fields.defaultIrsCode,
            // omitted keeps the stored treatment; null clears it
            setTaxTreatment: 'taxTreatment' in fields,
            taxTreatment: fields.taxTreatment ?? null,
            fromYear: fields.classificationFromYear,
          },
          { userId },
        )
        .catch(e => {
          // a refusal over the ledger lock tells the user what to do; it must reach them as it is
          if (e instanceof LockedPeriodClassificationError) {
            throw e;
          }
          console.error(`Error updating sort code: key=${key}`, JSON.stringify(e, null, 2));
          throw new GraphQLError(`Error updating sort code ${key}`);
        })
        .then(() => true);
    },
  },
  SortCode: {
    id: dbSortCode => `${dbSortCode.owner_id}|${dbSortCode.key.toString()}`,
    key: dbSortCode => dbSortCode.key,
    ownerId: dbSortCode => dbSortCode.owner_id,
    name: dbSortCode => dbSortCode.name,
    defaultIrsCode: dbSortCode => dbSortCode.default_irs_code,
    taxTreatment: dbSortCode => dbSortCode.tax_treatment,
  },
  LtdFinancialEntity: {
    ...commonFinancialEntityFields,
  },
  PersonalFinancialEntity: {
    ...commonFinancialEntityFields,
  },
  BusinessTransactionSum: {
    sortCode: async ({ businessId, reportYear }, _, { injector }) => {
      const [entity, timeline] = await Promise.all([
        injector.get(FinancialEntitiesProvider).getFinancialEntityByIdLoader.load(businessId),
        injector.get(ClassificationHistoryProvider).getTimeline(),
      ]);
      if (!entity?.owner_id) {
        return null;
      }
      const { sort_code } = timeline.entityAt(entity, reportYear ?? reportYearOfPeriod(null));
      if (!sort_code) {
        return null;
      }
      const sortCode = await injector
        .get(SortCodesProvider)
        .getSortCodesByIdLoader.load({ key: sort_code, ownerId: entity.owner_id });
      return sortCode ?? null;
    },
  },
  TaxCategory: {
    sortCode: (parent, _, { injector }) =>
      parent.sort_code && parent.owner_id
        ? injector
            .get(SortCodesProvider)
            .getSortCodesByIdLoader.load({ key: parent.sort_code, ownerId: parent.owner_id })
            .then(sortCode => sortCode ?? null)
        : null,
  },
};
