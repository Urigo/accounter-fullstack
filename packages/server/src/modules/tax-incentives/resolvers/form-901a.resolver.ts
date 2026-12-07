import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import { formatFinancialIntAmount } from '../../../shared/helpers/amount.js';
import { currentTenantYear } from '../../../shared/helpers/tenant-timezone.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { CountriesProvider } from '../../countries/providers/countries.provider.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { composeAddress } from '../../report-1214/helpers/report-1214-input.helper.js';
import { mapReport1214ProfileRow } from '../../report-1214/helpers/report-1214-profile.helper.js';
import { Report1214ProfileProvider } from '../../report-1214/providers/report-1214-profile.provider.js';
import { withActiveOwnerBooks } from '../../reports/helpers/active-owner-books.helper.js';
import { getAnnualRevenueRecords } from '../../reports/helpers/annual-revenue-data.helper.js';
import { getShaam6111Data } from '../../reports/helpers/shaam6111.helper.js';
import {
  FIRST_FORM_901A_YEAR,
  hebrewMarketName,
  ISRAEL_COUNTRY_CODE,
  marketOf,
} from '../helpers/form-901a-markets.js';
import {
  buildForm901aMarketsTable,
  compareIsraelRowTo6111,
  findLikelyMisclassifiedIsraeliCustomers,
  FORM_6111_DOMESTIC_REVENUE_CODES,
  form901aDevelopmentAreaOf,
  form901aGateIssues,
  form901aHeaderIssues,
  form908FiledOnOf,
  form908StatusOf,
  form6111UnavailableIssue,
  sortIssuesBySeverity,
  type Form901aHeader,
  type Form901aIssue,
} from '../helpers/form-901a.helper.js';
import { TAX_INCENTIVES_ROLES } from '../helpers/owner.helper.js';
import { mapTaxIncentiveRegimeRow } from '../helpers/tax-incentive-regime-row.helper.js';
import { taxIncentivesForYear } from '../helpers/tax-incentives.helper.js';
import { TaxIncentivesProvider } from '../providers/tax-incentives.provider.js';
import type { TaxIncentivesModule } from '../types.js';

/** The 6111 domestic revenue (`FORM_6111_DOMESTIC_REVENUE_CODES`) of the active owner, or an issue saying why not. */
export async function form6111DomesticRevenue(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<{ amount: number; lineCount: number } | { issue: Form901aIssue }> {
  // the 6111 computation reads the session's admin context: only right for the active business
  const outcome = await withActiveOwnerBooks(
    { injector, ownerId },
    async () => {
      const { reportData } = await getShaam6111Data(injector, ownerId, year);
      const lines = reportData.profitAndLoss.filter(entry =>
        (FORM_6111_DOMESTIC_REVENUE_CODES as readonly number[]).includes(entry.code),
      );
      return {
        amount: lines.reduce((sum, entry) => sum + entry.amount, 0),
        // the non-zero lines were each rounded on their own
        lineCount: lines.filter(entry => entry.amount !== 0).length,
      };
    },
    { noActiveBusiness: 'THROW', loadFailure: 'CAPTURE' },
  );
  switch (outcome.status) {
    case 'LOADED':
      return outcome.data;
    case 'SKIPPED':
      return {
        issue: {
          code: 'FORM_6111_CROSS_CHECK_SKIPPED',
          severity: 'INFO',
          message:
            'The Israel row was not compared with form 6111: the report is for a business other than the active one, and the 6111 figures can only be computed for the active business.',
        },
      };
    case 'FAILED':
      console.error(`The 6111 cross-check of the form 901a of ${year} failed:`, outcome.error);
      return { issue: form6111UnavailableIssue(outcome.error) };
  }
}

export const form901aResolvers: TaxIncentivesModule.Resolvers = {
  Query: {
    report901a: async (_, { ownerId: requestedOwnerId, year }, { injector }) => {
      try {
        if (!Number.isInteger(year) || year < FIRST_FORM_901A_YEAR || year > currentTenantYear()) {
          throw new GraphQLError(
            `Invalid year ${year}: form 901a covers the tax years ${FIRST_FORM_901A_YEAR} to ${currentTenantYear()}`,
            { extensions: { code: 'BAD_USER_INPUT' } },
          );
        }
        const ownerId = await resolveReportOwner(injector, requestedOwnerId, 'read', {
          allowedRoles: TAX_INCENTIVES_ROLES,
          subject: 'form 901a data',
        });

        const [records, regimeRows, admin, business, localCurrency, profileRow] = await Promise.all(
          [
            getAnnualRevenueRecords(injector, { ownerId, year }),
            injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
            injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(ownerId),
            injector.get(BusinessesProvider).getBusinessByIdLoader.load(ownerId),
            // the report owner's own preference, resolved by id within the read scope
            injector.get(ScopeProvider).getBusinessPreference(ownerId, 'defaultLocalCurrency'),
            injector
              .get(Report1214ProfileProvider)
              .getProfileByOwnerAndYearLoader.load({ ownerId, year }),
          ],
        );
        if (!admin) {
          throw new GraphQLError(`Business ${ownerId} is not an admin business`, {
            extensions: { code: 'NOT_FOUND' },
          });
        }
        if (!localCurrency) {
          throw new GraphQLError(`No admin context is set for business ${ownerId}`);
        }

        // names for the messages and the rows
        const businessesProvider = injector.get(BusinessesProvider);
        const countriesProvider = injector.get(CountriesProvider);
        const suspectIds = findLikelyMisclassifiedIsraeliCustomers(records, localCurrency).map(
          finding => finding.businessId,
        );
        // the Israel row is named even when no revenue record is Israeli
        // (keyed by market, as the rows look them up, so `marketOf` stays the one place that
        // decides what a market is)
        const countryCodes = [
          ...new Set([
            ISRAEL_COUNTRY_CODE,
            ...records.map(record => (record.country ? marketOf(record.country) : null)),
          ]),
        ].filter((code): code is string => !!code);
        const [customers, countries] = await Promise.all([
          Promise.all(suspectIds.map(id => businessesProvider.getBusinessByIdLoader.load(id))),
          Promise.all(
            countryCodes.map(code => countriesProvider.getCountryByCodeLoader.load(code)),
          ),
        ]);
        const customerNames = new Map(
          suspectIds.map((id, index) => [id, customers[index]?.name ?? id] as const),
        );
        const marketNames = new Map(
          countryCodes.map(
            (code, index) =>
              [code, hebrewMarketName(code, countries[index]?.name ?? code)] as const,
          ),
        );

        const incentives = taxIncentivesForYear(regimeRows.map(mapTaxIncentiveRegimeRow), year);
        const table = buildForm901aMarketsTable({
          year,
          records,
          localCurrency,
          customerNames,
          marketNames,
        });

        // the same company details the form 1214 of the year carries: its profile overrides win
        const profile = mapReport1214ProfileRow(profileRow, ownerId, year);
        const booksAddress = business
          ? composeAddress(
              business.address_hebrew?.trim() || business.address,
              business.city,
              business.zip_code,
            )
          : undefined;
        const header: Form901aHeader = {
          companyName:
            profile.company.registeredName?.trim() ||
            business?.hebrew_name?.trim() ||
            business?.name?.trim() ||
            admin.name,
          taxFileNumber: business?.vat_number?.trim() || null,
          address: profile.company.businessAddress?.trim() || booksAddress || null,
          activityDomain: profile.company.occupationDescription?.trim() || null,
          assessingOffice: admin.tax_assessing_office?.trim() || null,
          form908FiledOn: form908FiledOnOf(incentives),
          form908Status: form908StatusOf(incentives),
          developmentArea: form901aDevelopmentAreaOf(incentives),
        };

        const issues = [
          ...form901aGateIssues(incentives, year),
          ...form901aHeaderIssues(header, incentives, year),
          ...table.issues,
        ];
        const domestic = await form6111DomesticRevenue(injector, ownerId, year);
        if ('issue' in domestic) {
          issues.push(domestic.issue);
        } else {
          const israel = table.rows.find(row => row.kind === 'ISRAEL');
          const mismatch = compareIsraelRowTo6111(
            israel?.revenue ?? 0,
            domestic.amount,
            // the domestic 6111 lines, plus the Israel row
            domestic.lineCount + 1,
          );
          if (mismatch) {
            issues.push(mismatch);
          }
        }

        const id = `form-901a:${ownerId}:${year}`;
        const int = (amount: number) => formatFinancialIntAmount(amount, localCurrency);
        return {
          id,
          owner: admin,
          year,
          required: incentives.requiresForm901a,
          header: { ...header, id: `${id}:header` },
          rows: table.rows.map(row => ({
            ...row,
            id: `${id}:row:${row.kind}:${row.marketCode ?? ''}`,
            revenue: int(row.revenue),
          })),
          total: int(table.total),
          unattributedRevenue: int(table.unattributedRevenue),
          populationThreshold: table.populationThreshold,
          unattributedSharePercent: table.unattributedSharePercent,
          populationSourceYear: table.populationSourceYear,
          competitiveness: {
            ...table.competitiveness,
            id: `${id}:competitiveness`,
            singleMarketCap: {
              ...table.competitiveness.singleMarketCap,
              id: `${id}:competitiveness:single-market-cap`,
            },
            largeMarket: {
              ...table.competitiveness.largeMarket,
              id: `${id}:competitiveness:large-market`,
            },
          },
          issues: sortIssuesBySeverity(issues).map((issue, index) => ({
            ...issue,
            id: `${id}:issue:${index}`,
          })),
        };
      } catch (error) {
        throw errorSimplifier(`Failed to get the form 901a report of ${year}`, error);
      }
    },
  },
};
