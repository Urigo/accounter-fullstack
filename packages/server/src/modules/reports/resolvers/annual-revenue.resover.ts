import { GraphQLError } from 'graphql';
import { Currency } from '../../../shared/enums.js';
import {
  endOfTimelessYear,
  formatFinancialAmount,
  startOfTimelessYear,
} from '../../../shared/helpers/index.js';
import { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { CountriesProvider } from '../../countries/providers/countries.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { REVENUE_SORT_CODES } from '../helpers/profit-and-loss.helper.js';
import { AnnualRevenueReportProvider } from '../providers/annual-revenue-report.provider.js';
import type { ReportsModule } from '../types.js';

interface NormalizedRecord {
  clientId: string | null;
  countryCode: string | null;
  amountIls: number;
  amountUsd: number;
  record: {
    id: string;
    chargeId: string;
    businessId: string | null;
    date: TimelessDateString;
    description: string | null;
    reference: string | null;
    amountIls: number;
    amountUsd: number;
    amountOriginal: number;
    currency: Currency;
  };
}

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
      // Revenue is exactly the P&L "Revenue" line: the same sort codes, the same ledger records
      // (by invoice date), with the amount taken from the revenue side (VAT excluded).
      const records = await injector.get(AnnualRevenueReportProvider).getNormalizedRevenueRecords({
        revenueSortCodes: [...REVENUE_SORT_CODES],
        ownerId,
        fromDate: startOfTimelessYear(year),
        toDate: endOfTimelessYear(year),
      });

      // Normalize records (client, amount local currency, amount default foreign currency)
      const businessesProvider = injector.get(BusinessesProvider);
      const normalizedRecords: NormalizedRecord[] = [];

      for (const record of records) {
        const amountIls = record.amount_local ? parseFloat(record.amount_local) : 0;
        const amountUsd = record.amount_usd ? parseFloat(record.amount_usd) : 0;

        normalizedRecords.push({
          clientId: record.business_id,
          countryCode: record.business_id ? record.country : null,
          amountIls,
          amountUsd,
          record: {
            id: record.id ?? '',
            chargeId: record.charge_id!,
            businessId: record.business_id,
            date: record.date!,
            description: record.description ?? null,
            reference: record.reference ?? null,
            amountIls,
            amountUsd,
            amountOriginal: record.amount_foreign ? parseFloat(record.amount_foreign) : 0,
            currency: record.currency as Currency,
          },
        });
      }

      // Revenue with no customer attributed is reported separately, not dropped
      const unattributedRecords = normalizedRecords.filter(
        normalized => !normalized.clientId || !normalized.countryCode,
      );
      const attributedRecords = normalizedRecords.filter(
        normalized => normalized.clientId && normalized.countryCode,
      );

      // Group and sum by client
      const clientSums = new Map<
        string,
        {
          countryCode: string;
          amountIls: number;
          amountUsd: number;
          records: {
            id: string;
            chargeId: string;
            businessId: string | null;
            date: TimelessDateString;
            description: string | null;
            reference: string | null;
            amountIls: number;
            amountUsd: number;
            amountOriginal: number;
            currency: Currency;
          }[];
        }
      >();

      for (const normalized of attributedRecords) {
        const clientId = normalized.clientId!;
        const existing = clientSums.get(clientId);
        if (existing) {
          existing.amountIls += normalized.amountIls;
          existing.amountUsd += normalized.amountUsd;
          existing.records.push(normalized.record);
        } else {
          clientSums.set(clientId, {
            countryCode: normalized.countryCode!,
            amountIls: normalized.amountIls,
            amountUsd: normalized.amountUsd,
            records: [normalized.record],
          });
        }
      }

      // Group by country
      const countrySums = new Map<
        string,
        {
          amountIls: number;
          amountUsd: number;
          clients: Array<{
            id: string;
            amountIls: number;
            amountUsd: number;
            records: {
              id: string;
              chargeId: string;
              businessId: string | null;
              date: TimelessDateString;
              description: string | null;
              reference: string | null;
              amountIls: number;
              amountUsd: number;
              amountOriginal: number;
              currency: Currency;
            }[];
          }>;
        }
      >();

      for (const [clientId, data] of clientSums.entries()) {
        const existing = countrySums.get(data.countryCode);
        if (existing) {
          existing.amountIls += data.amountIls;
          existing.amountUsd += data.amountUsd;
          existing.clients.push({
            id: clientId,
            amountIls: data.amountIls,
            amountUsd: data.amountUsd,
            records: data.records,
          });
        } else {
          countrySums.set(data.countryCode, {
            amountIls: data.amountIls,
            amountUsd: data.amountUsd,
            clients: [
              {
                id: clientId,
                amountIls: data.amountIls,
                amountUsd: data.amountUsd,
                records: data.records,
              },
            ],
          });
        }
      }

      // Build the response
      const countriesProvider = injector.get(CountriesProvider);
      const countries = await Promise.all(
        Array.from(countrySums.entries()).map(async ([countryCode, data]) => {
          const country = await countriesProvider.getCountryByCodeLoader.load(countryCode);

          const clients = await Promise.all(
            data.clients.map(async client => {
              const business = await businessesProvider.getBusinessByIdLoader.load(client.id);

              return {
                id: `annual-revenue-report-${year}-${countryCode}-${client.id}`,
                name: business?.name ?? '',
                revenueLocal: formatFinancialAmount(client.amountIls, Currency.Ils),
                revenueDefaultForeign: formatFinancialAmount(client.amountUsd, Currency.Usd),
                records: client.records.map(record => ({
                  id: `annual-revenue-report-${year}-${countryCode}-${client.id}-record-${record.id}`,
                  chargeId: record.chargeId,
                  date: record.date,
                  description: record.description,
                  reference: record.reference,
                  revenueLocal: formatFinancialAmount(record.amountIls, Currency.Ils),
                  revenueDefaultForeign: formatFinancialAmount(record.amountUsd, Currency.Usd),
                  revenueOriginal: formatFinancialAmount(record.amountOriginal, record.currency),
                })),
              };
            }),
          );

          return {
            id: `annual-revenue-report-${year}-${countryCode}`,
            code: countryCode,
            name: country?.name ?? countryCode,
            revenueLocal: formatFinancialAmount(data.amountIls, Currency.Ils),
            revenueDefaultForeign: formatFinancialAmount(data.amountUsd, Currency.Usd),
            clients,
          };
        }),
      );

      const toGraphqlRecord = (record: NormalizedRecord['record']) => ({
        id: `annual-revenue-report-${year}-unattributed-record-${record.id}`,
        chargeId: record.chargeId,
        date: record.date,
        description: record.description,
        reference: record.reference,
        revenueLocal: formatFinancialAmount(record.amountIls, Currency.Ils),
        revenueDefaultForeign: formatFinancialAmount(record.amountUsd, Currency.Usd),
        revenueOriginal: formatFinancialAmount(record.amountOriginal, record.currency),
      });

      return {
        id: year.toString(),
        year,
        countries,
        unattributedRecords: unattributedRecords.map(({ record }) => toGraphqlRecord(record)),
        unattributedRevenueLocal: formatFinancialAmount(
          unattributedRecords.reduce((sum, { amountIls }) => sum + amountIls, 0),
          Currency.Ils,
        ),
        unattributedRevenueDefaultForeign: formatFinancialAmount(
          unattributedRecords.reduce((sum, { amountUsd }) => sum + amountUsd, 0),
          Currency.Usd,
        ),
      };
    },
  },
};
