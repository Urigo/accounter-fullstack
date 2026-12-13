import { GraphQLError } from 'graphql';
import { errorSimplifier } from '../../../shared/errors.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { resolveReport973Owner } from '../helpers/owner.helper.js';
import { mapReport973Result } from '../helpers/report-973-gql.helper.js';
import { assembleReport973, loadReport973Data } from '../helpers/report-973-input.helper.js';
import { assertReport973Year } from '../helpers/report-973-profile.helper.js';
import type { Report_973Module } from '../types.js';

export const report973Resolvers: Report_973Module.Resolvers = {
  Query: {
    report973: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        // the same year bounds as the profile; access next, so a caller without it gets FORBIDDEN
        assertReport973Year(year);
        const ownerId = await resolveReport973Owner(injector, requestedOwnerId, 'read');
        const owner = await injector
          .get(AdminBusinessesProvider)
          .getAdminBusinessByIdLoader.load(ownerId);
        if (!owner) {
          throw new GraphQLError(`Business ${ownerId} is not an admin business`, {
            extensions: { code: 'NOT_FOUND' },
          });
        }
        const data = await loadReport973Data(injector, ownerId, year);
        return { ...mapReport973Result(assembleReport973(data), { ownerId, year }), owner };
      } catch (error) {
        throw errorSimplifier(`Failed to get the form 973 report of ${year}`, error);
      }
    },
  },
};
