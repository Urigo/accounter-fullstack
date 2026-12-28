import { errorSimplifier } from '../../../shared/errors.js';
import { resolveReport1214Owner } from '../helpers/owner.helper.js';
import { form6111TurnoverThresholdFor } from '../helpers/report-1214-defaults.helper.js';
import { storedForm6111TurnoverThresholdOf } from '../helpers/report-1214-input.helper.js';
import {
  amountOverridesToGql,
  bankAccountToGql,
  declarationsToGql,
  emptyToNull,
  mapReport1214ProfileRow,
  normalizeReport1214ProfileInput,
  relatedCompaniesToGql,
} from '../helpers/report-1214-profile.helper.js';
import { assertReport1214Year } from '../helpers/shareholders.helper.js';
import { Report1214ProfileProvider } from '../providers/report-1214-profile.provider.js';
import type { Report_1214Module } from '../types.js';

export const report1214ProfileResolvers: Report_1214Module.Resolvers = {
  Query: {
    report1214Profile: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        assertReport1214Year(year);
        const ownerId = await resolveReport1214Owner(injector, requestedOwnerId, 'read');
        const row = await injector
          .get(Report1214ProfileProvider)
          .getProfileByOwnerAndYearLoader.load({ ownerId, year });
        return mapReport1214ProfileRow(row, ownerId, year);
      } catch (error) {
        throw errorSimplifier(`Failed to get the form 1214 profile of ${year}`, error);
      }
    },
  },
  Mutation: {
    updateReport1214Profile: async (
      _,
      { ownerId: requestedOwnerId, year, input },
      { injector },
    ) => {
      try {
        assertReport1214Year(year);
        // access first: a caller without it gets FORBIDDEN, not input errors
        const ownerId = await resolveReport1214Owner(injector, requestedOwnerId, 'write');
        const patch = normalizeReport1214ProfileInput(input, year);
        const row = await injector
          .get(Report1214ProfileProvider)
          .upsertProfile(ownerId, year, patch);
        return mapReport1214ProfileRow(row, ownerId, year);
      } catch (error) {
        throw errorSimplifier(`Failed to update the form 1214 profile of ${year}`, error);
      }
    },
  },
  Report1214Profile: {
    id: profile => `${profile.ownerId}:${profile.year}`,
    company: profile => profile.company,
    declarations: profile => declarationsToGql(profile.declarations),
    preparer: profile => emptyToNull(profile.preparer),
    attachments: profile => emptyToNull(profile.attachments),
    bankAccount: profile => bankAccountToGql(profile.bankAccount),
    otherTaxableIncome: profile => emptyToNull(profile.otherTaxableIncome),
    capitalGainsSummary: profile => emptyToNull(profile.capitalGainsSummary),
    qualifyingCompany: profile => emptyToNull(profile.qualifyingCompany),
    relatedCompanies: profile => relatedCompaniesToGql(profile.relatedCompanies),
    rdInvestments: profile => profile.rdInvestments,
    amountOverrides: profile => amountOverridesToGql(profile.amountOverrides),
    form6111TurnoverThreshold: async (profile, _, { injector }) => {
      const stored = await injector
        .get(Report1214ProfileProvider)
        .getStoredForm6111TurnoverThresholdsLoader.load(profile.ownerId);
      // the parent's own year from the parent: a mutation returns it before the loader sees it
      const threshold = form6111TurnoverThresholdFor(profile.year, [
        ...stored.filter(entry => entry.year !== profile.year),
        ...storedForm6111TurnoverThresholdOf(profile),
      ]);
      return threshold
        ? { ...threshold, source: threshold.source === 'profile' ? 'PROFILE' : 'FORM' }
        : null;
    },
    updatedAt: profile => profile.updatedAt,
  },
};
