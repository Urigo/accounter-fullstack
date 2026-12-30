import { createModule } from 'graphql-modules';
import { ScraperAccountSetupProvider } from './providers/account-setup.provider.js';
import { BankValueDateRestatementsProvider } from './providers/bank-value-date-restatements.provider.js';
import { IsracardAmexScraperIngestionProvider } from './providers/isracard-amex-scraper-ingestion.provider.js';
import { LeumiScraperIngestionProvider } from './providers/leumi-scraper-ingestion.provider.js';
import { OtsarHahayalScraperIngestionProvider } from './providers/otsar-hahayal-scraper-ingestion.provider.js';
import { PayoneerScraperIngestionProvider } from './providers/payoneer-scraper-ingestion.provider.js';
import { PoalimScraperIngestionProvider } from './providers/poalim-scraper-ingestion.provider.js';
import { PoalimSecurityBalancesProvider } from './providers/poalim-security-balances.provider.js';
import { PoalimSecurityPricesProvider } from './providers/poalim-security-prices.provider.js';
import { PoalimSwiftStatusProvider } from './providers/poalim-swift-status.provider.js';
import { PoalimSwiftTransferProvider } from './providers/poalim-swift-transfer.provider.js';
import { ScrapedRowChargesProvider } from './providers/scraped-row-charges.provider.js';
import { ScraperIngestionProvider } from './providers/scraper-ingestion.provider.js';
import { poalimSecurityBalancesResolvers } from './resolvers/poalim-security-balances.resolver.js';
import { scraperIngestionResolvers } from './resolvers/scraper-ingestion.resolver.js';
import poalimSecurityBalances from './typeDefs/poalim-security-balances.graphql.js';
import scraperIngestion from './typeDefs/scraper-ingestion.graphql.js';

const __dirname = import.meta.dirname;

export const scraperIngestionModule = createModule({
  id: 'scraperIngestion',
  dirname: __dirname,
  typeDefs: [scraperIngestion, poalimSecurityBalances],
  resolvers: [scraperIngestionResolvers, poalimSecurityBalancesResolvers],
  providers: () => [
    ScraperAccountSetupProvider,
    ScraperIngestionProvider,
    PoalimScraperIngestionProvider,
    PoalimSecurityPricesProvider,
    IsracardAmexScraperIngestionProvider,
    OtsarHahayalScraperIngestionProvider,
    LeumiScraperIngestionProvider,
    PayoneerScraperIngestionProvider,
    PoalimSecurityBalancesProvider,
    ScrapedRowChargesProvider,
    BankValueDateRestatementsProvider,
    PoalimSwiftStatusProvider,
    PoalimSwiftTransferProvider,
  ],
});
