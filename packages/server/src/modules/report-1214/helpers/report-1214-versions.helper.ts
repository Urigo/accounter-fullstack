import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { Report1214CompanyDetails, TaxFormCell } from '../../../__generated__/types.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { getTaxFormSignatories } from '../../reports/helpers/tax-form-signature.helper.js';
import { markCells } from '../../tax-forms/helpers/tax-form-cells.helper.js';
import { TaxFormsProvider } from '../../tax-forms/providers/tax-forms.provider.js';
import type { TaxFormFinalRow } from '../../tax-forms/types.js';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import { taxIncentivesForYear } from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import { Report1214ProfileProvider } from '../providers/report-1214-profile.provider.js';
import { ShareholdersProvider } from '../providers/shareholders.provider.js';
import type {
  Report1214BuildResult,
  Report1214DeclarationDefaultsProto,
  Report1214ProfileProto,
  Report1214Proto,
  ShareholderProto,
} from '../types.js';
import { bookDeclarationDefaults } from './report-1214-book-declarations.helper.js';
import { report1214Cells } from './report-1214-cells.helper.js';
import { form6111TurnoverThreshold } from './report-1214-defaults.helper.js';
import { generateReport1214File } from './report-1214-file.helper.js';
import { readReport1214FinalModel } from './report-1214-final-model.helper.js';
import {
  assembleReport1214Input,
  loadReport1214Input,
  resolveReport1214CompanyDbValues,
  type AssembleReport1214InputParams,
} from './report-1214-input.helper.js';
import { collectReport1214Issues } from './report-1214-issues.helper.js';
import { report1214OfficialForm } from './report-1214-official-form.helper.js';
import { mapReport1214ProfileRow } from './report-1214-profile.helper.js';
import { mapShareholderRow } from './shareholders.helper.js';

/** Memoizes `fn`, so every field of one `Report1214` shares a single load */
function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | undefined;
  return () => (result ??= fn());
}

export function report1214ValidationFailed(year: number): GraphQLError {
  return new GraphQLError(
    `The ${year} form 1214 report has validation errors; see the report validation`,
    { extensions: { code: 'REPORT_1214_VALIDATION_FAILED' } },
  );
}

export async function loadReport1214Profile(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report1214ProfileProto> {
  const row = await injector
    .get(Report1214ProfileProvider)
    .getProfileByOwnerAndYearLoader.load({ ownerId, year });
  return mapReport1214ProfileRow(row, ownerId, year);
}

export async function loadReport1214Shareholders(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<ShareholderProto[]> {
  const rows = await injector
    .get(ShareholdersProvider)
    .getShareholdersByOwnerAndYearLoader.load({ ownerId, year });
  return rows.map(mapShareholderRow);
}

export async function loadReport1214CompanyDbValues(
  injector: Injector,
  ownerId: string,
): Promise<Report1214CompanyDetails> {
  const [business, adminBusiness] = await Promise.all([
    injector.get(BusinessesProvider).getBusinessByIdLoader.load(ownerId),
    injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
  ]);
  return resolveReport1214CompanyDbValues({ business, adminBusiness }).values;
}

export async function loadReport1214DeclarationDefaults(
  injector: Injector,
  ownerId: string,
  year: number,
  { bookAnswers }: Report1214BuildResult,
): Promise<Report1214DeclarationDefaultsProto> {
  const regimeRows = await injector
    .get(TaxIncentivesProvider)
    .getRegimesByOwnerIdLoader.load(ownerId);
  const { claimsCapitalInvestmentLawBenefits, preferredEnterprise } = taxIncentivesForYear(
    regimeRows.map(mapTaxIncentiveRegimeRow),
    year,
  );
  return {
    claimsCapitalInvestmentLawBenefits,
    preferredEnterprise,
    ...bookDeclarationDefaults(bookAnswers),
  };
}

export type Loaded1214 = { params: AssembleReport1214InputParams; built: Report1214BuildResult };

/** The year's form as it comes out now, with what it was built from */
export async function loadReport1214(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Loaded1214> {
  const params = await loadReport1214Input(injector, ownerId, year);
  return { params, built: assembleReport1214Input(params) };
}

/** The year's form as it is computed now. Nothing is loaded until a field asks for it */
export function draftReport1214(
  injector: Injector,
  ownerId: string,
  year: number,
): Report1214Proto {
  const saying = <T>(message: string, load: () => Promise<T>) =>
    once(() =>
      load().catch(error => {
        throw errorSimplifier(message, error);
      }),
    );
  // errors of the build reach every field that needs it through this one wrapper
  const loaded = saying(`Failed to build the form 1214 report of ${year}`, () =>
    loadReport1214(injector, ownerId, year),
  );
  const draft = once(() =>
    injector.get(TaxFormsProvider).getDraft({ ownerId, form: '1214', year }),
  );
  return {
    ownerId,
    year,
    version: 'DRAFT',
    profile: () => loadReport1214Profile(injector, ownerId, year),
    shareholders: () => loadReport1214Shareholders(injector, ownerId, year),
    companyDbValues: saying(`Failed to load the form 1214 company details of ${year}`, () =>
      loadReport1214CompanyDbValues(injector, ownerId),
    ),
    declarationDefaults: saying(
      `Failed to load the form 1214 declaration defaults of ${year}`,
      async () =>
        loadReport1214DeclarationDefaults(injector, ownerId, year, (await loaded()).built),
    ),
    form6111TurnoverThreshold: async () => form6111TurnoverThreshold(year) ?? null,
    amounts: async () => (await loaded()).built.amounts,
    cells: async (): Promise<TaxFormCell[]> => {
      const [{ params, built }, saved] = await Promise.all([loaded(), draft()]);
      return markCells(report1214Cells(params, built), saved?.cells ?? null);
    },
    issues: async () => collectReport1214Issues((await loaded()).built),
    file: async () => {
      const [{ built }, saved] = await Promise.all([loaded(), draft()]);
      const file = generateReport1214File(built, saved?.file ?? null);
      if (!file) {
        throw report1214ValidationFailed(year);
      }
      const generatedAt = new Date();
      return {
        ownerId,
        year,
        version: 'DRAFT',
        bytes: file.bytes,
        fileName: file.fileName,
        contentHash: file.stamp.hash,
        date: file.stamp.date,
        generatedAt,
        warnings: [
          ...built.mappingIssues.filter(({ severity }) => severity !== 'error'),
          ...file.warnings,
        ],
        omittedZeroCodes: file.omittedZeroCodes,
        officialForm: async () => {
          const signatories = await getTaxFormSignatories(injector, ownerId, year);
          return report1214OfficialForm(
            { ...file, contentHash: file.stamp.hash, generatedAt },
            year,
            signatories,
          );
        },
      };
    },
  };
}

/** The year's form as it was finalized: every value is the stored one, nothing is computed */
export function finalReport1214(injector: Injector, row: TaxFormFinalRow): Report1214Proto {
  const { ownerId, year } = row;
  const model = readReport1214FinalModel(row.model, year);
  const documents = once(() => injector.get(TaxFormsProvider).getFinalDocuments(row.id));
  return {
    ownerId,
    year,
    version: 'FINAL',
    profile: async () => model.profile,
    shareholders: async () => model.shareholders,
    companyDbValues: async () => model.companyDbValues,
    declarationDefaults: async () => model.declarationDefaults,
    form6111TurnoverThreshold: async () => model.form6111TurnoverThreshold,
    amounts: async () => model.amounts,
    cells: async () => markCells(model.cells, null),
    issues: async () => ({ errors: [], warnings: model.warnings }),
    file: async () => ({
      ownerId,
      year,
      version: 'FINAL',
      bytes: (await documents()).file,
      fileName: row.fileName,
      contentHash: row.file.hash,
      date: row.file.date,
      generatedAt: row.finalizedAt,
      warnings: model.fileWarnings,
      omittedZeroCodes: model.omittedZeroCodes,
      officialForm: async () => ({
        fileName: row.formName,
        encodedContent: Buffer.from((await documents()).form).toString('base64'),
        pages: row.formPages,
      }),
    }),
  };
}
