import { CONTEXT, createApplication, Scope } from 'graphql-modules';
import pg from 'pg';
import { accountantApprovalModule } from './modules/accountant-approval/index.js';
import { adminContextModule } from './modules/admin-context/index.js';
import { AdminContextProvider } from './modules/admin-context/providers/admin-context.provider.js';
import { agentModule } from './modules/agent/index.js';
import { annualAuditModule } from './modules/annual-audit/index.js';
import { AnthropicProvider } from './modules/app-providers/anthropic.js';
import { BoiExchangeRatesClient } from './modules/app-providers/boi-exchange-rates-client.js';
import { CbsPriceIndexClient } from './modules/app-providers/cbs-price-index-client.js';
import { CloudinaryProvider } from './modules/app-providers/cloudinary.js';
import { CoinMarketCapProvider } from './modules/app-providers/coinmarketcap.js';
import { DBProvider } from './modules/app-providers/db.provider.js';
import { DeelClientProvider } from './modules/app-providers/deel/deel-client.provider.js';
import { EodhdClient } from './modules/app-providers/eodhd-client.js';
import { GoogleDriveProvider } from './modules/app-providers/google-drive/google-drive.provider.js';
import { GreenInvoiceClientProvider } from './modules/app-providers/green-invoice-client.js';
import { GreenInvoiceTokenCacheProvider } from './modules/app-providers/green-invoice-token-cache.js';
import { IsraeliCorporationsRegistryClient } from './modules/app-providers/israeli-corporations-registry.js';
import { NetSuiteClientProvider } from './modules/app-providers/netsuite/netsuite-client.provider.js';
import { TenantAwareDBClient } from './modules/app-providers/tenant-db-client.js';
import { authDirectiveTransformer } from './modules/auth/directives/auth-directives.js';
import { authModule } from './modules/auth/index.js';
import { AuthContextProvider } from './modules/auth/providers/auth-context.provider.js';
import { authorityRecordsModule } from './modules/authority-records/index.js';
import { bankDepositsModule } from './modules/bank-deposits/index.js';
import { businessTripsModule } from './modules/business-trips/index.js';
import { chargesMatcherModule } from './modules/charges-matcher/index.js';
import { chargesModule } from './modules/charges/index.js';
import { commonModule } from './modules/common/index.js';
import { contractsModule } from './modules/contracts/index.js';
import { corporateTaxesModule } from './modules/corporate-taxes/index.js';
import { countriesModule } from './modules/countries/index.js';
import { deelModule } from './modules/deel/index.js';
import { depreciationModule } from './modules/depreciation/index.js';
import { discussionsModule } from './modules/discussions/index.js';
import { dividendsModule } from './modules/dividends/index.js';
import { documentsModule } from './modules/documents/index.js';
import { emailIngestionModule } from './modules/email-ingestion/index.js';
import { employeeExpensesModule } from './modules/employee-expenses/index.js';
import { exchangeRatesModule } from './modules/exchange-rates/index.js';
import { financialAccountsModule } from './modules/financial-accounts/index.js';
import { financialEntitiesModule } from './modules/financial-entities/index.js';
import { financialStatementsModule } from './modules/financial-statements/index.js';
import { foreignSecuritiesModule } from './modules/foreign-securities/index.js';
import { greenInvoiceModule } from './modules/green-invoice/index.js';
import { ledgerModule } from './modules/ledger/index.js';
import { manualAutomationsModule } from './modules/manual-automations/index.js';
import { miscExpensesModule } from './modules/misc-expenses/index.js';
import { netSuiteModule } from './modules/netsuite/index.js';
import { onboardingModule } from './modules/onboarding/index.js';
import { payrollModule } from './modules/payroll/index.js';
import { priceIndexesModule } from './modules/price-indexes/index.js';
import { providerCredentialsModule } from './modules/provider-credentials/index.js';
import { report973Module } from './modules/report-973/index.js';
import { report1214Module } from './modules/report-1214/index.js';
import { report1322Module } from './modules/report-1322/index.js';
import { report1323Module } from './modules/report-1323/index.js';
import { report1344Module } from './modules/report-1344/index.js';
import { reportsModule } from './modules/reports/index.js';
import { salariesModule } from './modules/salaries/index.js';
import { scraperIngestionModule } from './modules/scraper-ingestion/index.js';
import { sortCodesModule } from './modules/sort-codes/index.js';
import { tagsModule } from './modules/tags/index.js';
import { taxAdjustmentDocumentModule } from './modules/tax-adjustment-document/index.js';
import { taxIncentivesModule } from './modules/tax-incentives/index.js';
import { transactionsModule } from './modules/transactions/index.js';
import { vatModule } from './modules/vat/index.js';
import { ENVIRONMENT, RAW_AUTH } from './shared/tokens.js';
import type { Environment } from './shared/types/index.js';

const { Pool } = pg;

export async function createGraphQLApp(env: Environment, pool: pg.Pool) {
  const application = createApplication({
    modules: [
      commonModule,
      authModule,
      agentModule,
      accountantApprovalModule,
      businessTripsModule,
      chargesModule,
      chargesMatcherModule,
      manualAutomationsModule,
      depreciationModule,
      documentsModule,
      dividendsModule,
      exchangeRatesModule,
      financialAccountsModule,
      financialEntitiesModule,
      ledgerModule,
      miscExpensesModule,
      reportsModule,
      salariesModule,
      payrollModule,
      employeeExpensesModule,
      sortCodesModule,
      tagsModule,
      discussionsModule,
      transactionsModule,
      corporateTaxesModule,
      countriesModule,
      vatModule,
      deelModule,
      greenInvoiceModule,
      netSuiteModule,
      providerCredentialsModule,
      contractsModule,
      bankDepositsModule,
      foreignSecuritiesModule,
      adminContextModule,
      annualAuditModule,
      financialStatementsModule,
      taxAdjustmentDocumentModule,
      authorityRecordsModule,
      report1214Module,
      report1322Module,
      report1323Module,
      report1344Module,
      report973Module,
      taxIncentivesModule,
      emailIngestionModule,
      scraperIngestionModule,
      onboardingModule,
      priceIndexesModule,
    ],
    providers: [
      {
        provide: Pool,
        useFactory: () => pool,
      },
      DBProvider,
      {
        provide: ENVIRONMENT,
        useValue: env,
        scope: Scope.Singleton,
      },
      {
        provide: RAW_AUTH,
        useFactory: (context: GraphQLModules.GlobalContext) => {
          // This bridges the Yoga context rawAuth to the InjectionToken
          return context.rawAuth || { authType: null, token: null };
        },
        scope: Scope.Operation,
        deps: [CONTEXT],
      },
      AuthContextProvider,
      TenantAwareDBClient,
      AdminContextProvider,
      CloudinaryProvider,
      DeelClientProvider,
      NetSuiteClientProvider,
      GreenInvoiceClientProvider,
      GreenInvoiceTokenCacheProvider,
      CoinMarketCapProvider,
      EodhdClient,
      CbsPriceIndexClient,
      BoiExchangeRatesClient,
      IsraeliCorporationsRegistryClient,
      AnthropicProvider,
      GoogleDriveProvider,
    ],
  });

  const transformedSchema = authDirectiveTransformer(application.schema);

  return {
    application,
    transformedSchema,
  };
}
