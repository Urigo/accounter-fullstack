/**
 * Centralized exports for all route loaders
 */

export { chargeLoader } from './charge-loader.js';
export { chartsRedirectLoader } from './charts-redirect-loader.js';
export { businessLoader, loadBusinessScreen } from './business-loader.js';
export { businessLedgerLoader } from './business-ledger-loader.js';
export { rootLoader, shouldRevalidateRoot } from './root-loader.js';
export { loadTaxCategoryScreen, taxCategoryLoader } from './tax-category-loader.js';
export {
  allChargesLoader,
  loadAllChargesScreen,
  shouldRevalidateAllCharges,
} from './all-charges-loader.js';

export {
  myPayrollLoader,
  payrollAuditLoader,
  payrollMonthLoader,
  pensionsLoader,
  salariesLoader,
  workerLoader,
  workersLoader,
} from './payroll-loaders.js';
export {
  expenseSettingsLoader,
  expensesLoader,
  myExpensesLoader,
} from './employee-expenses-loaders.js';
export {
  netSuiteBankFeedLoader,
  netSuiteDocumentsLoader,
  netSuitePaymentsLoader,
  netSuiteSettingsLoader,
  netSuiteTravelReportLoader,
} from './netsuite-loaders.js';
export { travellerReportLoader } from './business-trip-loaders.js';
export { authoritiesLoader } from './authorities-loader.js';
export { contractsLoader } from './contracts-loader.js';
export { issueDocumentsLoader } from './issue-documents-loader.js';
export { balanceReportLoader, shouldRevalidateBalanceReport } from './balance-report-loader.js';
export {
  financialStatementsLoader,
  shouldRevalidateFinancialStatements,
} from './financial-statements-loader.js';
export {
  shouldRevalidateVatMonthlyReport,
  vatMonthlyReportLoader,
} from './vat-monthly-report-loader.js';

export { shouldRevalidateEntityScreen } from './should-revalidate-entity-screen.js';

// TODO: Add more loaders as they are implemented
// export { taxReportLoader } from './report-loaders/tax-report-loader.js';
