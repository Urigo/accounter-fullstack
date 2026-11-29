import {
  DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS,
  DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS,
  getDepreciationReport,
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
  },
  DepreciationReportSummaryRecord: coreRecordAmountResolvers,
  DepreciationReportRecord: coreRecordAmountResolvers,
};
