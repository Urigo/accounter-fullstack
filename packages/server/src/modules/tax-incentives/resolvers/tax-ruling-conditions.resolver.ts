import { GraphQLError } from 'graphql';
import { errorSimplifier } from '../../../shared/errors.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { resolveTaxIncentivesOwner } from '../helpers/owner.helper.js';
import { mapTaxIncentiveRegimeRow } from '../helpers/tax-incentive-regime-row.helper.js';
import {
  mapTaxRulingConditionRow,
  normalizeTaxRulingConditionInput,
} from '../helpers/tax-ruling-condition-input.helper.js';
import { TaxIncentivesProvider } from '../providers/tax-incentives.provider.js';
import { TaxRulingConditionsProvider } from '../providers/tax-ruling-conditions.provider.js';
import type { TaxIncentivesModule } from '../types.js';

function notFound(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'NOT_FOUND' } });
}

function badUserInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

const MAX_NOTE_LENGTH = 1000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const taxRulingConditionsResolvers: TaxIncentivesModule.Resolvers = {
  Mutation: {
    insertTaxRulingCondition: async (
      _,
      { ownerId: requestedOwnerId, regimeId, input },
      { injector },
    ) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const regimes = await injector
          .get(TaxIncentivesProvider)
          .getRegimesByOwnerIdLoader.load(ownerId);
        const regime = regimes.find(row => row.id === regimeId);
        if (!regime) {
          throw notFound(`Tax incentive regime ${regimeId} was not found`);
        }
        const row = normalizeTaxRulingConditionInput(input, mapTaxIncentiveRegimeRow(regime));
        const inserted = await injector
          .get(TaxRulingConditionsProvider)
          .insertCondition(ownerId, regimeId, row);
        return mapTaxRulingConditionRow(inserted);
      } catch (error) {
        throw errorSimplifier('Failed to add the tax ruling condition', error);
      }
    },
    updateTaxRulingCondition: async (_, { ownerId: requestedOwnerId, id, input }, { injector }) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const [conditions, regimes] = await Promise.all([
          injector.get(TaxRulingConditionsProvider).getConditionsByOwnerIdLoader.load(ownerId),
          injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
        ]);
        const existing = conditions.find(row => row.id === id);
        const regime = existing && regimes.find(row => row.id === existing.regime_id);
        if (!existing || !regime) {
          throw notFound(`Tax ruling condition ${id} was not found`);
        }
        const row = normalizeTaxRulingConditionInput(input, mapTaxIncentiveRegimeRow(regime));
        const updated = await injector
          .get(TaxRulingConditionsProvider)
          .updateCondition(ownerId, id, row);
        if (!updated) {
          throw notFound(`Tax ruling condition ${id} was not found`);
        }
        return mapTaxRulingConditionRow(updated);
      } catch (error) {
        throw errorSimplifier('Failed to update the tax ruling condition', error);
      }
    },
    deleteTaxRulingCondition: async (_, { ownerId: requestedOwnerId, id }, { injector }) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        const deleted = await injector
          .get(TaxRulingConditionsProvider)
          .deleteCondition(ownerId, id);
        if (!deleted) {
          throw notFound(`Tax ruling condition ${id} was not found`);
        }
        return true;
      } catch (error) {
        throw errorSimplifier('Failed to delete the tax ruling condition', error);
      }
    },
    setBusinessDevelopmentArea: async (
      _,
      { ownerId: requestedOwnerId, businessId, area, note },
      { injector },
    ) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        if (area !== 'AREA_A' && area !== 'OTHER') {
          throw badUserInput('The development area of a business is AREA_A or OTHER');
        }
        const trimmedNote = note.trim();
        if (!trimmedNote) {
          throw badUserInput('A note saying why the area is set is required');
        }
        if (trimmedNote.length > MAX_NOTE_LENGTH) {
          throw badUserInput(`The note can have at most ${MAX_NOTE_LENGTH} characters`);
        }
        const business = await injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(businessId);
        if (!business) {
          throw notFound(`Business ${businessId} was not found`);
        }
        const user = (await injector.get(AuthContextProvider).getAuthContext())?.user;
        const row = await injector
          .get(TaxRulingConditionsProvider)
          .setDevelopmentArea(ownerId, businessId, area, trimmedNote, {
            userId: user?.userId && UUID_PATTERN.test(user.userId) ? user.userId : null,
            email: user?.email || null,
          });
        return {
          id: row.id,
          businessId: row.business_id,
          area: row.development_area,
          note: row.note,
          setBy: row.set_by_email ?? row.set_by_user_id,
          setAt: row.set_at,
        };
      } catch (error) {
        throw errorSimplifier('Failed to set the development area of the business', error);
      }
    },
    clearBusinessDevelopmentArea: async (
      _,
      { ownerId: requestedOwnerId, businessId },
      { injector },
    ) => {
      try {
        const ownerId = await resolveTaxIncentivesOwner(injector, requestedOwnerId, 'write');
        return await injector
          .get(TaxRulingConditionsProvider)
          .clearDevelopmentArea(ownerId, businessId);
      } catch (error) {
        throw errorSimplifier('Failed to clear the development area of the business', error);
      }
    },
  },
  TaxIncentiveRegime: {
    rulingConditions: async (regime, _, { injector }) => {
      const rows = await injector
        .get(TaxRulingConditionsProvider)
        .getConditionsByOwnerIdLoader.load(regime.ownerId.toLowerCase());
      return rows.filter(row => row.regime_id === regime.id).map(mapTaxRulingConditionRow);
    },
  },
};
