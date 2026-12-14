import { GraphQLError } from 'graphql';
import { errorSimplifier } from '../../../shared/errors.js';
import { normalizeBenefitedIntangibleAssetInput } from '../helpers/benefited-intangible-asset-input.helper.js';
import { mapBenefitedIntangibleAssetRow } from '../helpers/benefited-intangible-asset-row.helper.js';
import { canReadTaxIncentives, resolveTaxIncentivesOwner } from '../helpers/owner.helper.js';
import { BenefitedIntangibleAssetsProvider } from '../providers/benefited-intangible-assets.provider.js';
import type { TaxIncentivesModule } from '../types.js';

function notFound(id: string): GraphQLError {
  return new GraphQLError(`Benefited intangible asset ${id} was not found`, {
    extensions: { code: 'NOT_FOUND' },
  });
}

export const benefitedIntangibleAssetsResolvers: TaxIncentivesModule.Resolvers = {
  Mutation: {
    insertBenefitedIntangibleAsset: async (
      _,
      { ownerId: requestedOwnerId, input },
      { injector },
    ) => {
      try {
        // access first: a caller without it gets FORBIDDEN, not input errors
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const row = normalizeBenefitedIntangibleAssetInput(input);
        const inserted = await injector
          .get(BenefitedIntangibleAssetsProvider)
          .insertAsset(ownerId, row);
        return mapBenefitedIntangibleAssetRow(inserted);
      } catch (error) {
        throw errorSimplifier('Failed to add the benefited intangible asset', error);
      }
    },
    updateBenefitedIntangibleAsset: async (
      _,
      { ownerId: requestedOwnerId, id, input },
      { injector },
    ) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const row = normalizeBenefitedIntangibleAssetInput(input);
        const updated = await injector
          .get(BenefitedIntangibleAssetsProvider)
          .updateAsset(ownerId, id, row);
        if (!updated) {
          throw notFound(id);
        }
        return mapBenefitedIntangibleAssetRow(updated);
      } catch (error) {
        throw errorSimplifier('Failed to update the benefited intangible asset', error);
      }
    },
    deleteBenefitedIntangibleAsset: async (_, { ownerId: requestedOwnerId, id }, { injector }) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const deleted = await injector
          .get(BenefitedIntangibleAssetsProvider)
          .deleteAsset(ownerId, id);
        if (!deleted) {
          throw notFound(id);
        }
        return true;
      } catch (error) {
        throw errorSimplifier('Failed to delete the benefited intangible asset', error);
      }
    },
  },
  AdminBusiness: {
    benefitedIntangibleAssets: async (admin, _, { injector }) => {
      // a caller without a role in this business sees no assets, rather than failing `adminBusiness`
      if (!(await canReadTaxIncentives(injector, admin.id))) {
        return [];
      }
      const rows = await injector
        .get(BenefitedIntangibleAssetsProvider)
        .getAssetsByOwnerIdLoader.load(admin.id.toLowerCase());
      return rows.map(mapBenefitedIntangibleAssetRow);
    },
  },
};
