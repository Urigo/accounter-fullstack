import { errorSimplifier } from '../../../shared/errors.js';
import { resolveReport1344Owner } from '../helpers/owner.helper.js';
import {
  assertReport1344Year,
  normalizeReport1344Input,
} from '../helpers/report-1344-profile.helper.js';
import { loadReport1344 } from '../helpers/report-1344.helper.js';
import { Report1344ProfileProvider } from '../providers/report-1344-profile.provider.js';
import type { Report_1344Module } from '../types.js';

export const report1344Resolvers: Report_1344Module.Resolvers = {
  Query: {
    report1344: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        assertReport1344Year(year);
        const ownerId = await resolveReport1344Owner(injector, requestedOwnerId, 'read');
        return await loadReport1344(injector, ownerId, year);
      } catch (error) {
        throw errorSimplifier(`Failed to get form 1344 of ${year}`, error);
      }
    },
  },
  Mutation: {
    updateReport1344: async (_, { ownerId: requestedOwnerId, year, input }, { injector }) => {
      try {
        assertReport1344Year(year);
        // access first: a caller without it gets FORBIDDEN, not input errors
        const ownerId = await resolveReport1344Owner(injector, requestedOwnerId, 'write');
        const patch = normalizeReport1344Input(input);
        await injector.get(Report1344ProfileProvider).upsertProfile(ownerId, year, patch);
        return await loadReport1344(injector, ownerId, year);
      } catch (error) {
        throw errorSimplifier(`Failed to save form 1344 of ${year}`, error);
      }
    },
  },
};
