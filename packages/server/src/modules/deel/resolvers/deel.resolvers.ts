import { GraphQLError } from 'graphql';
import { getLogger } from '../../../observability/log.js';
import { backfillDeelBillingTypes } from '../helpers/backfill-billing-types.helper.js';
import { syncDeelDocuments } from '../helpers/sync-deel-documents.helper.js';
import { DeelContractsProvider } from '../providers/deel-contracts.provider.js';
import type { DeelModule } from '../types.js';

const { log } = getLogger(import.meta.url);

export const deelResolvers: DeelModule.Resolvers = {
  Mutation: {
    addDeelContract: async (
      _,
      { contractId, contractorId, contractorName, contractStartDate, businessId },
      { injector },
    ) => {
      try {
        await injector.get(DeelContractsProvider).insertDeelContract({
          contractId,
          contractorId,
          contractorName,
          contractStartDate,
          businessId,
        });
        return true;
      } catch (error) {
        const message = `Error adding Deel contract [${contractId}]`;
        console.error(message, error);
        throw new GraphQLError(message);
      }
    },
    fetchDeelDocuments: async (_, __, { injector }) => {
      try {
        const { charges, bookingIssues, notes } = await syncDeelDocuments(injector);
        // this deprecated mutation returns charges only; `runManualAutomations` reports the issues
        for (const issue of bookingIssues) {
          console.warn(`Deel sync: ${issue}`);
        }
        for (const note of notes) {
          log('info', 'deel-sync-note', { note });
        }
        return charges.map(({ charge }) => charge);
      } catch (error) {
        const message = 'Error fetching Deel documents';
        console.error(message, error);
        throw new GraphQLError(message);
      }
    },
    backfillDeelBillingTypes: async (_, { issuedFrom }, { injector }) => {
      try {
        return await backfillDeelBillingTypes(injector, issuedFrom);
      } catch (error) {
        const message = 'Error backfilling Deel billing types';
        console.error(message, error);
        throw new GraphQLError(message);
      }
    },
  },
};
