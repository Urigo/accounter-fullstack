import { loadForm1342Business } from '../helpers/depreciation-form-1342-business.helper.js';
import {
  buildForm1342Xlsx,
  FORM_1342_XLSX_MIME_TYPE,
  form1342XlsxFileName,
} from '../helpers/depreciation-form-1342-xlsx.helper.js';
import { buildForm1342 } from '../helpers/depreciation-form-1342.helper.js';
import {
  DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS,
  DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS,
  getDepreciationReport,
  getRoundedDepreciationReport,
  roundDepreciationReport,
  roundOptionalReportAmount,
  roundReportAmount,
  type DepreciationReportOptionalAmountKey,
  type DepreciationReportRequiredAmountKey,
} from '../helpers/depreciation-report-data.helper.js';
import type { ReportsModule } from '../types.js';

/** The amounts of a report row or total, as the field resolvers receive them */
type CoreRecordAmounts = Partial<Record<DepreciationReportOptionalAmountKey, number | null>> &
  Record<DepreciationReportRequiredAmountKey, number>;

/** One field resolver per key, each rounding that key's amount */
function amountResolvers<Key extends keyof CoreRecordAmounts, Result>(
  keys: readonly Key[],
  round: (value: CoreRecordAmounts[Key]) => Result,
): Record<Key, (record: CoreRecordAmounts) => Result> {
  // a Record<Key, …> by construction: one entry per key in `keys`
  return Object.fromEntries(
    keys.map(key => [key, (record: CoreRecordAmounts) => round(record[key])]),
  ) as Record<Key, (record: CoreRecordAmounts) => Result>;
}

/**
 * Rounds the amounts shared by `DepreciationReportRecord` and `DepreciationReportSummaryRecord`,
 * with the same helpers `roundDepreciationReport` uses, so every output matches the screen.
 * A nullable schema field in the required list, or a non-null one in the optional list, fails to
 * typecheck against `ReportsModule.Resolvers`.
 */
const coreRecordAmountResolvers = {
  ...amountResolvers(DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS, roundOptionalReportAmount),
  ...amountResolvers(DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS, roundReportAmount),
};

export const depreciationReportResolvers: ReportsModule.Resolvers = {
  Query: {
    depreciationReport: async (_, { filters }, { injector }) =>
      getDepreciationReport(injector, filters),
    depreciationReportXlsx: async (_, { filters }, { injector }) => {
      const report = await getRoundedDepreciationReport(injector, filters);
      const business = await loadForm1342Business(injector, report.ownerId);
      const xlsx = await buildForm1342Xlsx(buildForm1342(report, business, new Date()));
      return {
        id: `${report.id}-form-1342-xlsx`,
        fileName: form1342XlsxFileName(report.year),
        mimeType: FORM_1342_XLSX_MIME_TYPE,
        encodedContent: xlsx.toString('base64'),
      };
    },
  },
  DepreciationReportResult: {
    // Rounds the report the query already computed (as the screen shows it); does not recompute it
    form1342: async (report, _, { injector }) =>
      buildForm1342(
        roundDepreciationReport(report),
        await loadForm1342Business(injector, report.ownerId),
        new Date(),
      ),
  },
  DepreciationReportSummaryRecord: coreRecordAmountResolvers,
  DepreciationReportRecord: coreRecordAmountResolvers,
};
