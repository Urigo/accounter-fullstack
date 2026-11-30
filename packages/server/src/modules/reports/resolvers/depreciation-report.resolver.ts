import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import {
  buildForm1342,
  type Form1342BusinessInput,
} from '../helpers/depreciation-form-1342.helper.js';
import {
  DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS,
  DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS,
  getDepreciationReport,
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

/**
 * The details form 1342 shows about the report's business: its name and Hebrew name, government ID,
 * and, from its admin settings, the assessing office and the tax representative.
 *
 * Pass the report's `ownerId` (the verified admin context owner), never the filter's
 * `financialEntityId`: the report keeps only the owner's assets (filtered by `owner_id`, on top of
 * row-level security), so the header must name the owner, and a filter naming another business
 * must not put that business's name and file number over the owner's assets. A business that is not an admin business still gets a form, without those
 * settings.
 */
async function loadForm1342Business(
  injector: Injector,
  ownerId: string,
): Promise<Form1342BusinessInput> {
  const [adminBusiness, business] = await Promise.all([
    injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
    injector.get(BusinessesProvider).getBusinessByIdLoader.load(ownerId),
  ]);
  if (!business) {
    throw new GraphQLError(`Business ID="${ownerId}" not found`);
  }
  return {
    name: adminBusiness?.name ?? business.name,
    hebrewName: business.hebrew_name,
    governmentId: adminBusiness?.vat_number ?? business.vat_number,
    taxAssessingOffice: adminBusiness?.tax_assessing_office,
    taxRepresentativeName: adminBusiness?.tax_representative_name,
    taxRepresentativeLicense: adminBusiness?.tax_representative_license,
  };
}

export const depreciationReportResolvers: ReportsModule.Resolvers = {
  Query: {
    depreciationReport: async (_, { filters }, { injector }) =>
      getDepreciationReport(injector, filters),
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
