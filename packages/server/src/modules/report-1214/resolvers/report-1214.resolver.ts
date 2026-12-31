import { GraphQLError } from 'graphql';
import { supportedTaxYears } from '@accounter/opcn1214-generator';
import { errorSimplifier } from '../../../shared/errors.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import {
  taxFormDraftToGql,
  taxFormFinalToGql,
} from '../../tax-forms/helpers/tax-form-to-gql.helper.js';
import { TaxFormsProvider } from '../../tax-forms/providers/tax-forms.provider.js';
import { resolveReport1214Owner } from '../helpers/owner.helper.js';
import { issueToGql } from '../helpers/report-1214-issues.helper.js';
import { draftReport1214, finalReport1214 } from '../helpers/report-1214-versions.helper.js';
import { assertReport1214Year } from '../helpers/shareholders.helper.js';
import type { Report_1214Module } from '../types.js';

export const report1214Resolvers: Report_1214Module.Resolvers = {
  Query: {
    report1214: async (_, { ownerId: requestedOwnerId, year, version }, { injector }) => {
      try {
        assertReport1214Year(year);
        const ownerId = await resolveReport1214Owner(injector, requestedOwnerId, 'read');
        if (version !== 'FINAL') {
          return draftReport1214(injector, ownerId, year);
        }
        const final = await injector
          .get(TaxFormsProvider)
          .getFinal({ ownerId, form: '1214', year });
        if (!final) {
          throw new GraphQLError(`The form 1214 of ${year} is not final`, {
            extensions: { code: 'NOT_FOUND' },
          });
        }
        return finalReport1214(injector, final);
      } catch (error) {
        throw errorSimplifier(`Failed to get the form 1214 report of ${year}`, error);
      }
    },
    report1214SupportedYears: () => [...supportedTaxYears()],
  },
  Report1214: {
    // the final copy has an id of its own: a client that caches by id never mixes the two
    id: ({ ownerId, year, version }) =>
      version === 'FINAL' ? `${ownerId}:${year}:final` : `${ownerId}:${year}`,
    version: report => report.version,
    owner: async (report, _, { injector }) => {
      const business = await injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.load(report.ownerId);
      if (!business) {
        throw new GraphQLError(`Report business not found (ID: ${report.ownerId})`, {
          extensions: { code: 'NOT_FOUND' },
        });
      }
      return business;
    },
    year: report => report.year,
    savedDraft: async ({ ownerId, year }, _, { injector }) => {
      const key = { ownerId, form: '1214', year } as const;
      const draft = await injector.get(TaxFormsProvider).getDraft(key);
      return draft && taxFormDraftToGql(key, draft);
    },
    final: async ({ ownerId, year }, _, { injector }) => {
      const key = { ownerId, form: '1214', year } as const;
      const final = await injector.get(TaxFormsProvider).getFinal(key);
      return final && taxFormFinalToGql(key, { ...final, fileHash: final.file.hash });
    },
    profile: report => report.profile(),
    form6111TurnoverThreshold: report => report.form6111TurnoverThreshold(),
    declarationDefaults: report => report.declarationDefaults(),
    companyDbValues: report => report.companyDbValues(),
    shareholders: report => report.shareholders(),
    amounts: report => report.amounts(),
    cells: report => report.cells(),
    validation: async report => {
      const { errors, warnings } = await report.issues();
      return {
        isValid: errors.length === 0,
        errors: errors.map(issueToGql),
        warnings: warnings.map(issueToGql),
      };
    },
    file: report => report.file(),
  },
  Report1214File: {
    // the content is part of the id: a client that caches by id never pairs the hash or the form of
    // one file with the bytes of another. So is the version: only the final form is stored
    id: ({ ownerId, year, version, contentHash }) =>
      `${ownerId}:${year}:${version === 'FINAL' ? 'final-file' : 'file'}:${contentHash}`,
    encodedContent: file => Buffer.from(file.bytes).toString('base64'),
    warnings: file => file.warnings.map(issueToGql),
    formForSignature: async file => {
      try {
        return await file.officialForm();
      } catch (error) {
        throw errorSimplifier(`Failed to fill in the official form 1214 of ${file.year}`, error);
      }
    },
  },
};
