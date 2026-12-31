import { GraphQLError } from 'graphql';
import type { Resolvers, ResolversTypes } from '../../../__generated__/types.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { addressFingerprint } from '../helpers/business-details-from-transfer-order.helper.js';
import { runManualAutomations } from '../helpers/run-manual-automations.helper.js';
import { ManualAutomationsProvider } from '../providers/manual-automations.provider.js';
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
    ignoreBusinessAddressSuggestion: async (_, { businessId, address }, { injector }) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const details = {
        address: address.address ?? null,
        city: address.city ?? null,
        zipCode: address.zipCode ?? null,
        country: address.country ?? null,
      };
      await injector.get(ManualAutomationsProvider).dismissAddressSuggestion({
        ownerId,
        businessId,
        fingerprint: addressFingerprint(details),
        ...details,
      });
      return true;
    },
  },
  ManualAutomationEvent: {
    __resolveType: parent => parent.__typename!,
  },
  OwnTransferCounterpartySet: {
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
