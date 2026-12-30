import { GraphQLError } from 'graphql';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import { RecurringChargesProvider } from '../providers/recurring-charges.provider.js';
import type { ChargesModule } from '../types.js';

export const recurringChargesResolvers: ChargesModule.Resolvers = {
  Query: {
    missingRecurringCharges: async (_, { fromDate }, { injector }) => {
      const missing = await injector.get(RecurringChargesProvider).getMissingRecurringCharges();
      return fromDate ? missing.filter(({ expectedDate }) => expectedDate >= fromDate) : missing;
    },
  },
  MissingRecurringCharge: {
    id: missing => missing.id,
    counterparty: async (missing, _, { injector }) => {
      const counterparty = await injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(missing.counterpartyId);
      if (!counterparty) {
        throw new GraphQLError(`Financial entity ID="${missing.counterpartyId}" not found`);
      }
      return counterparty;
    },
    cadence: missing => missing.cadence,
    kind: missing => missing.kind,
    expectedDate: missing => missing.expectedDate,
    usualAmount: missing => formatFinancialAmount(missing.usualAmount, missing.currency),
    lastCharge: async (missing, _, { injector }) => {
      const charge = await injector
        .get(ChargesProvider)
        .getChargeByIdLoader.load(missing.lastChargeId);
      if (!charge) {
        throw new GraphQLError(`Charge ID="${missing.lastChargeId}" not found`);
      }
      return charge;
    },
  },
};
