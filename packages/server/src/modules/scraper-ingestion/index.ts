import { createModule } from 'graphql-modules';
import { ScraperAccountSetupProvider } from './providers/account-setup.provider.js';
import { IsracardAmexScraperIngestionProvider } from './providers/isracard-amex-scraper-ingestion.provider.js';
import { LeumiScraperIngestionProvider } from './providers/leumi-scraper-ingestion.provider.js';
import { OtsarHahayalScraperIngestionProvider } from './providers/otsar-hahayal-scraper-ingestion.provider.js';
import { PayoneerScraperIngestionProvider } from './providers/payoneer-scraper-ingestion.provider.js';
import { PoalimScraperIngestionProvider } from './providers/poalim-scraper-ingestion.provider.js';
import { PoalimSecurityPricesProvider } from './providers/poalim-security-prices.provider.js';
import { ScraperIngestionProvider } from './providers/scraper-ingestion.provider.js';
import { scraperIngestionResolvers } from './resolvers/scraper-ingestion.resolver.js';
import scraperIngestion from './typeDefs/scraper-ingestion.graphql.js';

const __dirname = import.meta.dirname;

export const scraperIngestionModule = createModule({
  id: 'scraperIngestion',
  dirname: __dirname,
  typeDefs: [scraperIngestion],
  resolvers: [scraperIngestionResolvers],
  providers: () => [
    ScraperAccountSetupProvider,
    ScraperIngestionProvider,
    PoalimScraperIngestionProvider,
    PoalimSecurityPricesProvider,
    IsracardAmexScraperIngestionProvider,
    OtsarHahayalScraperIngestionProvider,
    LeumiScraperIngestionProvider,
    PayoneerScraperIngestionProvider,
  ],
});
