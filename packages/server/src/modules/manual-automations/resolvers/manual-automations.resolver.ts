import { GraphQLError } from 'graphql';
import type { Resolvers, ResolversTypes } from '../../../__generated__/types.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { runManualAutomations } from '../helpers/run-manual-automations.helper.js';
import type { ManualAutomationsModule } from '../types.js';

export const manualAutomationsResolvers: ManualAutomationsModule.Resolvers &
  Pick<Resolvers, 'ManualAutomationEvent'> = {
  Mutation: {
    runManualAutomations: async (_, __, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      return {
        // An async iterable list, so the client can @stream the events as they happen
        events: runManualAutomations(
          injector,
          ownerId,
        ) as unknown as readonly ResolversTypes['ManualAutomationEvent'][],
      };
    },
  },
  ManualAutomationEvent: {
    __resolveType: parent => parent.__typename!,
  },
  TransferOrderCounterpartyAssigned: {
    transaction: parent => parent.transaction,
    counterparty: async (parent, _, { injector }) => {
      const entity = await injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(parent.counterparty);
      if (!entity) {
        throw new GraphQLError(`Business ID=${parent.counterparty} not found`);
      }
      return entity;
    },
    beneficiaryName: parent => parent.beneficiaryName,
    reason: parent => parent.reason,
  },
  BusinessDetailsFilledFromTransferOrder: {
    business: async (parent, _, { injector }) => {
      const entity = await injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(parent.business);
      if (!entity) {
        throw new GraphQLError(`Business ID=${parent.business} not found`);
      }
      return entity;
    },
    address: parent => parent.address,
    city: parent => parent.city,
    zipCode: parent => parent.zipCode,
    country: parent => parent.country,
  },
  BusinessDetailsOverrideProposed: {
    business: async (parent, _, { injector }) => {
      const entity = await injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(parent.business);
      if (!entity) {
        throw new GraphQLError(`Business ID=${parent.business} not found`);
      }
      return entity;
    },
    ownerId: parent => parent.ownerId,
    current: parent => parent.current,
    proposed: parent => parent.proposed,
  },
};
