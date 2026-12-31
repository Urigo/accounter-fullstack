import type { Injector } from 'graphql-modules';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { hasPreferredRegime, regimeFamilies } from '../../report-973/domain/regime.js';
import {
  assembleReport973,
  type Report973CompetitivenessOutcome,
  type Report973SalaryRow,
} from '../../report-973/helpers/report-973-input.helper.js';
import { mapReport973ProfileRow } from '../../report-973/helpers/report-973-profile.helper.js';
import { Report973ProfileProvider } from '../../report-973/providers/report-973-profile.provider.js';
import { assembleReport1214Input } from '../../report-1214/helpers/report-1214-input.helper.js';
import { collectReport1214Issues } from '../../report-1214/helpers/report-1214-issues.helper.js';
import { mapReport1214ProfileRow } from '../../report-1214/helpers/report-1214-profile.helper.js';
import { mapShareholderRow } from '../../report-1214/helpers/shareholders.helper.js';
import { Report1214ProfileProvider } from '../../report-1214/providers/report-1214-profile.provider.js';
import { ShareholderPayrollProvider } from '../../report-1214/providers/shareholder-payroll.provider.js';
import { ShareholdersProvider } from '../../report-1214/providers/shareholders.provider.js';
import type { Report1214IssueProto } from '../../report-1214/types.js';
import { resolveCompanyIdentity } from '../../reports/helpers/company-identity.helper.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { mapBenefitedIntangibleAssetRow } from '../../tax-incentives/helpers/benefited-intangible-asset-row.helper.js';
import { loadForm901aCompetitiveness } from '../../tax-incentives/helpers/form-901a-sources.helper.js';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import { taxIncentivesForYear } from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { BenefitedIntangibleAssetsProvider } from '../../tax-incentives/providers/benefited-intangible-assets.provider.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import type { TaxIncentivesDerivation } from '../../tax-incentives/types.js';
import type {
  AnnualAuditSetupFacts,
  SetupAdminBusiness,
  SetupForm973Facts,
} from './setup-checks.helper.js';

/** Why the setup check leaves a part of form 973 unread: it only looks at Parts A, C and the declaration. */
const NOT_READ_BY_SETUP = 'not read by the annual audit setup check';

function failureReason(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'see the server log';
}

/**
 * The issues of the year's form 1214 as far as they need no books: the input is built without the
 * tax computation (`taxData` absent), so the amounts are left out and only the company details,
 * the declarations and the other profile sections are judged. The setup step never reads the
 * amounts' issues.
 */
function report1214IssuesWithoutBooks(
  params: Parameters<typeof assembleReport1214Input>[0],
): Report1214IssueProto[] {
  const build = assembleReport1214Input(params);
  try {
    const { errors, warnings } = collectReport1214Issues(build);
    return [...errors, ...warnings];
  } catch (error) {
    // the generator's own validation failed: keep the mapping issues, the rest is the report's job
    console.error(
      `The form 1214 validation for the annual audit setup of ${params.year} failed:`,
      error,
    );
    return build.mappingIssues;
  }
}

/**
 * Form 973's facts for the setup step, read the way the report reads them but without the books:
 * the tax computation and the Part B / Part D ledger reads are skipped (the setup step only keeps
 * the report's Part A, Part C and declaration issues). The 901א competitiveness test, which Part A
 * field 5 is derived from, is still loaded for a preferred enterprise, as the report does.
 */
async function loadForm973Facts(
  injector: Injector,
  params: {
    ownerId: string;
    year: number;
    incentives: TaxIncentivesDerivation;
    identity: ReturnType<typeof resolveCompanyIdentity>;
    vcInvestmentYear: number | null;
  },
): Promise<SetupForm973Facts> {
  const { ownerId, year, incentives, identity, vcInvestmentYear } = params;
  const families = regimeFamilies(incentives.activeRegimes.map(regime => regime.regime));

  const competitivenessPromise: Promise<Report973CompetitivenessOutcome> = hasPreferredRegime(
    families,
  )
    ? loadForm901aCompetitiveness(injector, ownerId, year).then(
        ({ met }) => ({ status: 'LOADED', met }),
        (error: unknown) => {
          console.error(
            `The 901א competitiveness for the annual audit setup of ${year} failed:`,
            error,
          );
          return { status: 'FAILED', reason: failureReason(error) };
        },
      )
    : Promise.resolve({ status: 'NOT_NEEDED' });

  const [profileRow, assetRows, salaryRows, competitiveness] = await Promise.all([
    injector.get(Report973ProfileProvider).getProfileByOwnerAndYearLoader.load({ ownerId, year }),
    injector.get(BenefitedIntangibleAssetsProvider).getAssetsByOwnerIdLoader.load(ownerId),
    injector
      .get(SalariesProvider)
      .getSalaryRecordsByEmployerAndYears(ownerId, [year])
      .then(rows => rows as Report973SalaryRow[]),
    competitivenessPromise,
  ]);
  const profile = mapReport973ProfileRow(profileRow, ownerId, year);
  const assets = assetRows.map(mapBenefitedIntangibleAssetRow);

  const report = assembleReport973({
    year,
    incentives,
    identity,
    profile,
    effectivePartEBaseline: null,
    salaryRows,
    vcInvestmentYear,
    books: { status: 'FAILED', reason: NOT_READ_BY_SETUP },
    partBBooks: incentives.technologyEnterprise
      ? { status: 'FAILED', reason: NOT_READ_BY_SETUP }
      : { status: 'NOT_NEEDED' },
    competitiveness,
    assets,
    assetsLoad: { status: 'LOADED' },
  });

  return {
    profileExists: profile.updatedAt !== null,
    declaration: profile.declaration,
    assets,
    salaryRows,
    issues: report.issues,
  };
}

/**
 * Gathers the facts of the annual audit setup step (`buildAnnualAuditSetupChecks`) for an owner
 * and tax year, through the providers the forms read them with. Pass the operation's injector.
 */
export async function loadAnnualAuditSetupFacts(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<AnnualAuditSetupFacts> {
  const [
    business,
    adminBusiness,
    profileRow,
    shareholderRows,
    payroll,
    regimeRows,
    corporateTaxRows,
  ] = await Promise.all([
    injector.get(BusinessesProvider).getBusinessByIdLoader.load(ownerId),
    injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
    injector.get(Report1214ProfileProvider).getProfileByOwnerAndYearLoader.load({ ownerId, year }),
    injector.get(ShareholdersProvider).getShareholdersByOwnerAndYearLoader.load({ ownerId, year }),
    // the shareholders' blank salaries come from payroll, and payroll can block the file
    injector.get(ShareholderPayrollProvider).getPayrollData(ownerId, year),
    injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
    injector.get(CorporateTaxesProvider).getCorporateTaxesByCorporateIdLoader.load(ownerId),
  ]);

  const profile1214 = mapReport1214ProfileRow(profileRow, ownerId, year);
  const shareholders = shareholderRows.map(mapShareholderRow);
  const incentives = taxIncentivesForYear(regimeRows.map(mapTaxIncentiveRegimeRow), year);

  const report1214Issues = report1214IssuesWithoutBooks({
    year,
    business: business ?? null,
    adminBusiness: adminBusiness ?? null,
    profile: profile1214,
    shareholders,
    payroll,
    taxIncentives: incentives,
  });

  const form973 = incentives.requiresForm973
    ? await loadForm973Facts(injector, {
        ownerId,
        year,
        incentives,
        identity: resolveCompanyIdentity({
          business,
          adminBusiness,
          profile1214: profile1214.company,
        }),
        vcInvestmentYear: adminBusiness?.vc_investment_year ?? null,
      })
    : null;

  const setupAdminBusiness: SetupAdminBusiness | null = adminBusiness ?? null;
  return {
    year,
    business: business ?? null,
    adminBusiness: setupAdminBusiness,
    profile1214: { exists: profile1214.updatedAt !== null, company: profile1214.company },
    report1214Issues,
    shareholders,
    corporateTaxRates: corporateTaxRows.map(row => ({
      date: row.date,
      taxRatePercent: Number(row.tax_rate),
      regularTaxRatePercent: Number(row.original_tax_rate),
    })),
    incentives,
    form973,
  };
}
