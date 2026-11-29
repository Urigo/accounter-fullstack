import {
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

/**
 * Rounds the amounts shared by `DepreciationReportRecord` and `DepreciationReportSummaryRecord`.
 * Anything else that shows report amounts must round with the same helpers.
 */
const coreRecordAmountResolvers = {
  originalCost: (record: CoreRecordAmounts) => roundOptionalReportAmount(record.originalCost),
  reportYearDelta: (record: CoreRecordAmounts) => roundOptionalReportAmount(record.reportYearDelta),
  reportYearDisposedCost: (record: CoreRecordAmounts) =>
    roundOptionalReportAmount(record.reportYearDisposedCost),
  reportYearRefundedCost: (record: CoreRecordAmounts) =>
    roundOptionalReportAmount(record.reportYearRefundedCost),
  reportYearDisposedDepreciation: (record: CoreRecordAmounts) =>
    roundOptionalReportAmount(record.reportYearDisposedDepreciation),
  reportYearDepreciationCorrection: (record: CoreRecordAmounts) =>
    roundOptionalReportAmount(record.reportYearDepreciationCorrection),
  reportYearDisposalProceeds: (record: CoreRecordAmounts) =>
    roundOptionalReportAmount(record.reportYearDisposalProceeds),
  reportYearDisposalGainLoss: (record: CoreRecordAmounts) =>
    roundOptionalReportAmount(record.reportYearDisposalGainLoss),
  totalDepreciableCosts: (record: CoreRecordAmounts) =>
    roundReportAmount(record.totalDepreciableCosts),
  reportYearClaimedDepreciation: (record: CoreRecordAmounts) =>
    roundReportAmount(record.reportYearClaimedDepreciation),
  pastYearsAccumulatedDepreciation: (record: CoreRecordAmounts) =>
    roundReportAmount(record.pastYearsAccumulatedDepreciation),
  totalDepreciation: (record: CoreRecordAmounts) => roundReportAmount(record.totalDepreciation),
  netValue: (record: CoreRecordAmounts) => roundReportAmount(record.netValue),
};

export const depreciationReportResolvers: ReportsModule.Resolvers = {
  Query: {
    depreciationReport: async (_, { filters }, { injector }) =>
      getDepreciationReport(injector, filters),
  },
  DepreciationReportSummaryRecord: coreRecordAmountResolvers,
  DepreciationReportRecord: coreRecordAmountResolvers,
};
