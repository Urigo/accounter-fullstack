import type { Injector } from 'graphql-modules';
import type { TaxFormAdapter } from '../../tax-forms/types.js';
import { Report1214ProfileProvider } from '../providers/report-1214-profile.provider.js';
import { ShareholderPayrollProvider } from '../providers/shareholder-payroll.provider.js';
import type { ShareholderProto } from '../types.js';
import { resolveReport1214Owner } from './owner.helper.js';
import { report1214Cells } from './report-1214-cells.helper.js';
import { form6111TurnoverThreshold } from './report-1214-defaults.helper.js';
import { generateReport1214File, type Generated1214File } from './report-1214-file.helper.js';
import {
  assertReport1214FinalModelReadable,
  type Report1214FinalModel,
} from './report-1214-final-model.helper.js';
import { collectReport1214Issues, incompleteFileWarnings } from './report-1214-issues.helper.js';
import { fillReport1214OfficialForm } from './report-1214-official-form.helper.js';
import {
  loadReport1214,
  loadReport1214CompanyDbValues,
  loadReport1214DeclarationDefaults,
  type Loaded1214,
} from './report-1214-versions.helper.js';
import { resolveShareholderPayrollSalaries } from './shareholder-payroll-salary.helper.js';
import { assertReport1214Year } from './shareholders.helper.js';

/** The shareholders with what payroll says each was paid, which the page shows next to the salary */
async function withPayrollSalaries(
  injector: Injector,
  ownerId: string,
  year: number,
  shareholders: readonly ShareholderProto[],
) {
  const payroll = await injector.get(ShareholderPayrollProvider).getPayrollData(ownerId, year);
  const matches = resolveShareholderPayrollSalaries(shareholders, payroll);
  return shareholders.map((shareholder, index) => ({
    ...shareholder,
    payrollSalary: matches[index].salary ?? null,
  }));
}

async function finalModelOf(
  injector: Injector,
  ownerId: string,
  year: number,
  { params, built }: Loaded1214,
  file: Generated1214File,
): Promise<Report1214FinalModel> {
  const [shareholders, companyDbValues, declarationDefaults] = await Promise.all([
    withPayrollSalaries(injector, ownerId, year, params.shareholders),
    loadReport1214CompanyDbValues(injector, ownerId),
    loadReport1214DeclarationDefaults(injector, ownerId, year, built),
  ]);
  const model: Report1214FinalModel = {
    version: 1,
    // a file was generated from it
    input: built.input!,
    profile: params.profile,
    shareholders,
    companyDbValues,
    declarationDefaults,
    form6111TurnoverThreshold: form6111TurnoverThreshold(year) ?? null,
    amounts: built.amounts,
    cells: report1214Cells(params, built),
    warnings: collectReport1214Issues(built).warnings,
    fileWarnings: [
      ...built.mappingIssues.filter(({ severity }) => severity !== 'error'),
      ...file.warnings,
    ],
    omittedZeroCodes: file.omittedZeroCodes.map(({ record, recordIndex, code }) => ({
      record,
      recordIndex,
      code,
    })),
  };
  assertReport1214FinalModelReadable(model, year);
  return model;
}

/** Form 1214, for the drafts and the final copies of the tax forms */
export const report1214TaxForm: TaxFormAdapter = {
  form: '1214',
  assertYear: year => assertReport1214Year(year),
  resolveOwner: resolveReport1214Owner,
  typedState: (injector, ownerId, year, client) =>
    injector.get(Report1214ProfileProvider).getTypedState(ownerId, year, client),
  snapshot: async (injector, { ownerId, year, earlierFile }) => {
    const loaded = await loadReport1214(injector, ownerId, year);
    const file = generateReport1214File(loaded.built, earlierFile);
    const { errors, warnings } = collectReport1214Issues(loaded.built);
    return {
      cells: report1214Cells(loaded.params, loaded.built),
      errorCount: errors.length,
      incompleteCount: incompleteFileWarnings(warnings, loaded.built.amounts).length,
      final: file && {
        file,
        model: () => finalModelOf(injector, ownerId, year, loaded, file),
      },
    };
  },
  fillOfficialForm: ({ file, year, signatories, at }) =>
    fillReport1214OfficialForm(
      { ...file, contentHash: file.stamp.hash, generatedAt: at },
      year,
      signatories,
      { check: true },
    ),
};
