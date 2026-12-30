import { createModule } from 'graphql-modules';
import { AnnualRevenueReportProvider } from './providers/annual-revenue-report.provider.js';
import { BalanceReportProvider } from './providers/balance-report.provider.js';
import { DynamicReportCommentsProvider } from './providers/dynamic-report-comments.provider.js';
import { DynamicReportProvider } from './providers/dynamic-report.provider.js';
import { SavedReportViewsProvider } from './providers/saved-report-views.provider.js';
import { Shaam6111SettingsProvider } from './providers/shaam6111-settings.provider.js';
import { VatReportProvider } from './providers/vat-report.provider.js';
import { annualRevenueResolvers } from './resolvers/annual-revenue.resover.js';
import { balanceReportResolver } from './resolvers/balance-report.resolver.js';
import { depreciationReportResolvers } from './resolvers/depreciation-report.resolver.js';
import { dynamicReportCommentsResolver } from './resolvers/dynamic-report-comments.resolver.js';
import { dynamicReportResolver } from './resolvers/dynamic-report.resolver.js';
import { pcn874Resolvers } from './resolvers/pcn874.resolver.js';
import { reportXlsxResolvers } from './resolvers/report-xlsx.resolver.js';
import { reportsResolvers } from './resolvers/reports.resolver.js';
import { savedReportViewsResolver } from './resolvers/saved-report-views.resolver.js';
import { securitiesAnnualTurnoverResolvers } from './resolvers/securities-annual-turnover.resolver.js';
import { securitiesSemiAnnualReportResolvers } from './resolvers/securities-semi-annual-report.resolver.js';
import { shaam6111Resolvers } from './resolvers/shaam6111.resolver.js';
import annualRevenue from './typeDefs/annual-revenue.graphql.js';
import balanceReport from './typeDefs/balance-report.graphql.js';
import corporateTaxRulingComplianceReport from './typeDefs/corporate-tax-ruling-compliance-report.graphql.js';
import depreciationReport from './typeDefs/depreciation-report.graphql.js';
import dynamicReportComments from './typeDefs/dynamic-report-comments.graphql.js';
import dynamicReport from './typeDefs/dynamic-report.graphql.js';
import irsCodesReport from './typeDefs/irs-codes-report.graphql.js';
import pcn from './typeDefs/pcn.graphql.js';
import profitAndLoss from './typeDefs/profit-and-loss.graphql.js';
import reportXlsx from './typeDefs/report-xlsx.graphql.js';
import savedReportViews from './typeDefs/saved-report-views.graphql.js';
import securitiesAnnualTurnover from './typeDefs/securities-annual-turnover.graphql.js';
import securitiesSemiAnnualReport from './typeDefs/securities-semi-annual-report.graphql.js';
import shaam6111Report from './typeDefs/shaam6111-report.graphql.js';
import taxFormSignature from './typeDefs/tax-form-signature.graphql.js';
import taxReport from './typeDefs/tax-report.graphql.js';
import uniformFormat from './typeDefs/uniform-format.graphql.js';
import vatReport from './typeDefs/vat-report.graphql.js';
import yearlyLedger from './typeDefs/yearly-ledger.graphql.js';

const __dirname = import.meta.dirname;

export const reportsModule = createModule({
  id: 'reports',
  dirname: __dirname,
  typeDefs: [
    vatReport,
    pcn,
    profitAndLoss,
    taxReport,
    corporateTaxRulingComplianceReport,
    yearlyLedger,
    dynamicReport,
    dynamicReportComments,
    balanceReport,
    savedReportViews,
    depreciationReport,
    shaam6111Report,
    taxFormSignature,
    uniformFormat,
    annualRevenue,
    securitiesSemiAnnualReport,
    securitiesAnnualTurnover,
    irsCodesReport,
    reportXlsx,
  ],
  resolvers: [
    reportsResolvers,
    dynamicReportResolver,
    dynamicReportCommentsResolver,
    balanceReportResolver,
    savedReportViewsResolver,
    pcn874Resolvers,
    depreciationReportResolvers,
    shaam6111Resolvers,
    annualRevenueResolvers,
    securitiesSemiAnnualReportResolvers,
    securitiesAnnualTurnoverResolvers,
    reportXlsxResolvers,
  ],
  providers: () => [
    DynamicReportProvider,
    DynamicReportCommentsProvider,
    BalanceReportProvider,
    SavedReportViewsProvider,
    VatReportProvider,
    AnnualRevenueReportProvider,
    Shaam6111SettingsProvider,
  ],
});

export * as ReportsTypes from './types.js';
