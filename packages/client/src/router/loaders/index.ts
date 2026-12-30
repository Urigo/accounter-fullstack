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
export { contractsLoader } from './contracts-loader.js';
export { balanceReportLoader, shouldRevalidateBalanceReport } from './balance-report-loader.js';
export { missingRecurringChargesLoader } from './missing-recurring-charges-loader.js';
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
// export { businessTripLoader } from './business-trip-loader.js';
// export { taxReportLoader } from './report-loaders/tax-report-loader.js';
