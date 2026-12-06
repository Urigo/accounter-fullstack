import { GraphQLError } from 'graphql';
import { Currency } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { CountriesProvider } from '../../countries/providers/countries.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import {
  getAnnualRevenueRecords,
  withDefaultForeignAmounts,
} from '../helpers/annual-revenue-data.helper.js';
import {
  groupRevenueByCountry,
  partitionRevenueRecords,
  sumRevenueDefaultForeign,
  sumRevenueLocal,
  type ConvertedRevenueRecord,
} from '../helpers/annual-revenue.helper.js';
import type { ReportsModule } from '../types.js';

export const annualRevenueResolvers: ReportsModule.Resolvers = {
  Query: {
    annualRevenueReport: async (_, { filters: { year, adminBusinessId } }, { injector }) => {
      // Per-business report: validate an explicitly requested business against
      // the read scope and use its admin context; default to the primary.
      let targetAdminContext;
      if (adminBusinessId) {
        // Validates the id is within the read scope (throws otherwise), so the
        // requested id can be used directly.
        await injector.get(ScopeProvider).getReadScope([adminBusinessId]);
        targetAdminContext = await injector
          .get(AdminContextProvider)
          .adminContextByOwnerIdLoader.load(adminBusinessId);
        if (!targetAdminContext) {
          throw new GraphQLError('Admin context not found for the requested business', {
            extensions: { code: 'NOT_FOUND' },
          });
        }
      } else {
        targetAdminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      }
      const ownerId = targetAdminContext.ownerId;

      // Revenue is exactly the P&L "Revenue" line, in the local currency, converted to the
      // default foreign currency (USD) as a separate step
      const revenueRecords = await getAnnualRevenueRecords(injector, { ownerId, year });
      const records = await withDefaultForeignAmounts(injector, revenueRecords, {
        localCurrency: targetAdminContext.defaultLocalCurrency,
      });

      // Revenue with no customer attributed is reported separately, not dropped
      const { attributed, unattributed } = partitionRevenueRecords(records);
      const countryGroups = groupRevenueByCountry(attributed);

      const toGraphqlRecord = (idPrefix: string, record: ConvertedRevenueRecord) => ({
        id: `${idPrefix}-record-${record.id}`,
        chargeId: record.chargeId,
        date: record.date,
        description: record.description,
        reference: record.reference,
        revenueLocal: formatFinancialAmount(record.amountLocal, Currency.Ils),
        revenueDefaultForeign: formatFinancialAmount(record.amountDefaultForeign, Currency.Usd),
        revenueOriginal: formatFinancialAmount(record.amountOriginal, record.currency),
      });

      // Build the response
      const businessesProvider = injector.get(BusinessesProvider);
      const countriesProvider = injector.get(CountriesProvider);
      const countries = await Promise.all(
        countryGroups.map(async group => {
          const countryCode = group.country;
          const country = await countriesProvider.getCountryByCodeLoader.load(countryCode);

          const clients = await Promise.all(
            group.clients.map(async client => {
              const business = await businessesProvider.getBusinessByIdLoader.load(
                client.businessId,
              );
              const clientIdPrefix = `annual-revenue-report-${year}-${countryCode}-${client.businessId}`;

              return {
                id: clientIdPrefix,
                name: business?.name ?? '',
                revenueLocal: formatFinancialAmount(client.amountLocal, Currency.Ils),
                revenueDefaultForeign: formatFinancialAmount(
                  sumRevenueDefaultForeign(client.records),
                  Currency.Usd,
                ),
                records: client.records.map(record => toGraphqlRecord(clientIdPrefix, record)),
              };
            }),
          );

          return {
            id: `annual-revenue-report-${year}-${countryCode}`,
            code: countryCode,
            name: country?.name ?? countryCode,
            revenueLocal: formatFinancialAmount(group.amountLocal, Currency.Ils),
            revenueDefaultForeign: formatFinancialAmount(
              sumRevenueDefaultForeign(group.clients.flatMap(client => client.records)),
              Currency.Usd,
            ),
            clients,
          };
        }),
      );

      return {
        id: year.toString(),
        year,
        countries,
        unattributedRecords: unattributed.map(record =>
          toGraphqlRecord(`annual-revenue-report-${year}-unattributed`, record),
        ),
        unattributedRevenueLocal: formatFinancialAmount(
          sumRevenueLocal(unattributed),
          Currency.Ils,
        ),
        unattributedRevenueDefaultForeign: formatFinancialAmount(
          sumRevenueDefaultForeign(unattributed),
          Currency.Usd,
        ),
      };
    },
  },
};
