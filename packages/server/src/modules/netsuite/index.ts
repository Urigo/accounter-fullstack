import { createModule } from 'graphql-modules';
import { NetSuiteBankFeedProvider } from './providers/netsuite-bank-feed.provider.js';
import { NetSuiteExpenseDocumentsProvider } from './providers/netsuite-expense-documents.provider.js';
import { NetSuiteLinksProvider } from './providers/netsuite-links.provider.js';
import { NetSuitePaymentsProvider } from './providers/netsuite-payments.provider.js';
import { NetSuiteSettingsProvider } from './providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from './providers/netsuite.provider.js';
import { netSuiteExpensesResolvers } from './resolvers/netsuite-expenses.resolvers.js';
import { netSuitePaymentsResolvers } from './resolvers/netsuite-payments.resolvers.js';
import { netSuiteSettingsResolvers } from './resolvers/netsuite-settings.resolvers.js';
import { netSuiteTravelReportResolvers } from './resolvers/netsuite-travel-report.resolvers.js';
import { netSuiteResolvers } from './resolvers/netsuite.resolvers.js';
import netsuiteExpenses from './typeDefs/netsuite-expenses.graphql.js';
import netsuitePayments from './typeDefs/netsuite-payments.graphql.js';
import netsuiteSettings from './typeDefs/netsuite-settings.graphql.js';
import netsuiteTravelReport from './typeDefs/netsuite-travel-report.graphql.js';
import netsuite from './typeDefs/netsuite.graphql.js';

const __dirname = import.meta.dirname;

export const netSuiteModule = createModule({
  id: 'netsuite',
  dirname: __dirname,
  typeDefs: [netsuite, netsuiteSettings, netsuiteExpenses, netsuitePayments, netsuiteTravelReport],
  resolvers: [
    netSuiteResolvers,
    netSuiteSettingsResolvers,
    netSuiteExpensesResolvers,
    netSuitePaymentsResolvers,
    netSuiteTravelReportResolvers,
  ],
  providers: () => [
    NetSuiteProvider,
    NetSuiteLinksProvider,
    NetSuiteSettingsProvider,
    NetSuiteExpenseDocumentsProvider,
    NetSuitePaymentsProvider,
    NetSuiteBankFeedProvider,
  ],
});

export * as NetSuiteTypes from './types.js';
