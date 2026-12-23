import { errorSimplifier } from '../../../shared/errors.js';
import { resolveReport973Owner } from '../helpers/owner.helper.js';
import {
  assertReport973Year,
  cellOverridesToGql,
  effectivePartDInputsToGql,
  effectiveRndClassificationOverridesToGql,
  emptyToNull,
  mapReport973ProfileRow,
  normalizeReport973ProfileInput,
  partDInputsToGql,
  rndClassificationOverridesToGql,
} from '../helpers/report-973-profile.helper.js';
import { Report973ProfileProvider } from '../providers/report-973-profile.provider.js';
import type { Report_973Module } from '../types.js';

export const report973ProfileResolvers: Report_973Module.Resolvers = {
  Query: {
    report973Profile: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        assertReport973Year(year);
        const ownerId = await resolveReport973Owner(injector, requestedOwnerId, 'read');
        const row = await injector
          .get(Report973ProfileProvider)
          .getProfileByOwnerAndYearLoader.load({ ownerId, year });
        return mapReport973ProfileRow(row, ownerId, year);
      } catch (error) {
        throw errorSimplifier(`Failed to get the form 973 profile of ${year}`, error);
      }
    },
  },
  Mutation: {
    updateReport973Profile: async (_, { ownerId: requestedOwnerId, year, input }, { injector }) => {
      try {
        assertReport973Year(year);
        // access first: a caller without it gets FORBIDDEN, not input errors
        const ownerId = await resolveReport973Owner(injector, requestedOwnerId, 'write');
        const patch = normalizeReport973ProfileInput(input);
        const row = await injector
          .get(Report973ProfileProvider)
          .upsertProfile(ownerId, year, patch);
        return mapReport973ProfileRow(row, ownerId, year);
      } catch (error) {
        throw errorSimplifier(`Failed to update the form 973 profile of ${year}`, error);
      }
    },
  },
  Report973Profile: {
    id: profile => `${profile.ownerId}:${profile.year}`,
    groupFigures: profile => emptyToNull(profile.groupFigures),
    partEBaseline: profile => emptyToNull(profile.partEBaseline),
    effectivePartEBaseline: (profile, _, { injector }) =>
      injector.get(Report973ProfileProvider).getLatestPartEBaseline(profile.ownerId, profile.year),
    competitiveEnterprise: profile => emptyToNull(profile.competitiveEnterprise),
    regulation10: profile => emptyToNull(profile.regulation10),
    declaration: profile => emptyToNull(profile.declaration),
    partFInputs: profile => emptyToNull(profile.partFInputs),
    cellOverrides: profile => cellOverridesToGql(profile.cellOverrides),
    partDInputs: profile => partDInputsToGql(profile.partDInputs),
    effectivePartDInputs: async (profile, _, { injector }) =>
      effectivePartDInputsToGql(
        await injector.get(Report973ProfileProvider).getPartDProfile(profile.ownerId, profile.year),
      ),
    effectiveRndClassificationOverrides: async (profile, _, { injector }) =>
      effectiveRndClassificationOverridesToGql(
        await injector.get(Report973ProfileProvider).getPartDProfile(profile.ownerId, profile.year),
      ),
    rndClassificationOverrides: profile =>
      rndClassificationOverridesToGql(profile.rndClassificationOverrides),
    updatedAt: profile => profile.updatedAt,
  },
};
