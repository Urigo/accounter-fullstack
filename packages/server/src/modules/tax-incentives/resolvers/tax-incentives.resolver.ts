import { GraphQLError } from 'graphql';
import { errorSimplifier } from '../../../shared/errors.js';
import { canReadTaxIncentives, resolveTaxIncentivesOwner } from '../helpers/owner.helper.js';
import { normalizeTaxIncentiveRegimeInput } from '../helpers/tax-incentive-regime-input.helper.js';
import { taxIncentivesForYear } from '../helpers/tax-incentives.helper.js';
import { TaxIncentivesProvider } from '../providers/tax-incentives.provider.js';
import type {
  IGetTaxIncentiveRegimesByOwnerIdsResult,
  TaxIncentiveRegimeProto,
  TaxIncentivesModule,
} from '../types.js';

/** A stored row → the camelCase regime the module works with. */
export function mapTaxIncentiveRegimeRow(
  row: IGetTaxIncentiveRegimesByOwnerIdsResult,
): TaxIncentiveRegimeProto {
  return {
    id: row.id,
    ownerId: row.owner_id,
    regime: row.regime,
    isIndustrial: row.is_industrial,
    developmentArea: row.development_area,
    fromYear: row.from_year,
    toYear: row.to_year,
    electionYear: row.election_year,
    form908FiledOn: row.form_908_filed_on,
    noticeDate: row.notice_date,
    taxRulingReference: row.tax_ruling_reference,
  };
}

function notFound(id: string): GraphQLError {
  return new GraphQLError(`Tax incentive regime ${id} was not found`, {
    extensions: { code: 'NOT_FOUND' },
  });
}

export const taxIncentivesResolvers: TaxIncentivesModule.Resolvers = {
  Query: {
    taxIncentivesForYear: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'read');
        const rows = await injector
          .get(TaxIncentivesProvider)
          .getRegimesByOwnerIdLoader.load(ownerId);
        return { ownerId, year, ...taxIncentivesForYear(rows.map(mapTaxIncentiveRegimeRow), year) };
      } catch (error) {
        throw errorSimplifier(`Failed to get the tax incentives of ${year}`, error);
      }
    },
  },
  Mutation: {
    insertTaxIncentiveRegime: async (_, { ownerId: requestedOwnerId, input }, { injector }) => {
      try {
        // access first: a caller without it gets FORBIDDEN, not input errors
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const row = normalizeTaxIncentiveRegimeInput(input);
        const inserted = await injector.get(TaxIncentivesProvider).insertRegime(ownerId, row);
        return mapTaxIncentiveRegimeRow(inserted);
      } catch (error) {
        throw errorSimplifier('Failed to add the tax incentive regime', error);
      }
    },
    updateTaxIncentiveRegime: async (_, { ownerId: requestedOwnerId, id, input }, { injector }) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const row = normalizeTaxIncentiveRegimeInput(input);
        const updated = await injector.get(TaxIncentivesProvider).updateRegime(ownerId, id, row);
        if (!updated) {
          throw notFound(id);
        }
        return mapTaxIncentiveRegimeRow(updated);
      } catch (error) {
        throw errorSimplifier('Failed to update the tax incentive regime', error);
      }
    },
    deleteTaxIncentiveRegime: async (_, { ownerId: requestedOwnerId, id }, { injector }) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const deleted = await injector.get(TaxIncentivesProvider).deleteRegime(ownerId, id);
        if (!deleted) {
          throw notFound(id);
        }
        return true;
      } catch (error) {
        throw errorSimplifier('Failed to delete the tax incentive regime', error);
      }
    },
  },
  TaxIncentivesForYear: {
    id: result => `${result.ownerId}:${result.year}`,
  },
  AdminBusiness: {
    taxIncentiveRegimes: async (admin, _, { injector }) => {
      // a caller without a role in this business sees no regimes, rather than failing `adminBusiness`
      if (!(await canReadTaxIncentives(injector, admin.id))) {
        return [];
      }
      const rows = await injector
        .get(TaxIncentivesProvider)
        .getRegimesByOwnerIdLoader.load(admin.id.toLowerCase());
      return rows.map(mapTaxIncentiveRegimeRow);
    },
  },
};
