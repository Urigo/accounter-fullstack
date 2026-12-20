import { Suspense, type ComponentType, type ReactElement } from 'react';
import { Navigate, type Params, type RouteObject } from 'react-router-dom';
import { ErrorBoundary } from '../components/error-boundary.js';
import { PageSkeleton, ReportSkeleton, TableSkeleton } from '../components/layout/page-skeleton.js';
import type { TaxCategoryScreenData } from '../components/screens/tax-categories/tax-category.js';
import { parseYearSearchParam } from '../helpers/search-params.js';
import { businessTabBreadcrumb, taxCategoryTabBreadcrumb } from './entity-tab-breadcrumbs.js';
import { LandingRoute, ProtectedRoute, PublicOnlyGuard } from './guards/auth-guards.js';
import { DashboardLayoutRoute } from './layouts/dashboard-layout.js';
import { RootLayout } from './layouts/root-layout.js';
import { lazyScreen, ScreenFallbackContext } from './lazy-screen.js';
import {
  allChargesLoader,
  businessLoader,
  chargeLoader,
  loadAllChargesScreen,
  loadBusinessScreen,
  loadTaxCategoryScreen,
  rootLoader,
  shouldRevalidateAllCharges,
  shouldRevalidateEntityScreen,
  shouldRevalidateRoot,
  shouldRevalidateVatMonthlyReport,
  taxCategoryLoader,
  vatMonthlyReportLoader,
} from './loaders/index.js';
import { REPORT_YEAR_PARAM, ROUTES } from './routes.js';
import type { BreadcrumbContext } from './types.js';

/**
 * Lazy load page components for code splitting (`lazyScreen`, not `React.lazy`: see why there).
 * Components use named exports, so we need to extract them
 */

// Charges
const AllCharges = lazyScreen(() => loadAllChargesScreen().then(m => ({ default: m.AllCharges })));
const MissingInfoCharges = lazyScreen(() =>
  import('../components/screens/charges/missing-info-charges.js').then(m => ({
    default: m.MissingInfoCharges,
  })),
);
const Charge = lazyScreen(() =>
  import('../components/screens/charges/charge.js').then(m => ({ default: m.Charge })),
);
const ChargesLedgerValidation = lazyScreen(() =>
  import('../components/charges-ledger-validation.js').then(m => ({
    default: m.ChargesLedgerValidation,
  })),
);
const Discussions = lazyScreen(() =>
  import('../components/screens/charges/discussions.js').then(m => ({
    default: m.DiscussionsPage,
  })),
);
const ChargeMatchingReviewScreen = lazyScreen(() =>
  import('../components/charge-matching/index.js').then(m => ({
    default: m.ChargeMatchingReviewScreen,
  })),
);
const ManualAutomations = lazyScreen(() =>
  import('../components/manual-automations/index.js').then(m => ({ default: m.ManualAutomations })),
);

// Businesses
const Businesses = lazyScreen(() =>
  import('../components/businesses/index.js').then(m => ({ default: m.Businesses })),
);
const BusinessScreen = lazyScreen(() =>
  loadBusinessScreen().then(m => ({ default: m.BusinessScreen })),
);
const BusinessLedgerRecordsSummary = lazyScreen(() =>
  import('../components/business-ledger/index.js').then(m => ({
    default: m.BusinessLedgerRecordsSummery,
  })),
);
const BusinessLedgerRecordsSingle = lazyScreen(() =>
  import('../components/business-ledger/business-ledger-single.js').then(m => ({
    default: m.BusinessLedgerRecordsSingle,
  })),
);
const TransferBeneficiaries = lazyScreen(() =>
  import('../components/screens/businesses/transfer-beneficiaries/index.js').then(m => ({
    default: m.TransferBeneficiaries,
  })),
);
const ContractsScreen = lazyScreen(() =>
  import('../components/screens/businesses/clients/contracts/contracts.js').then(m => ({
    default: m.ContractsScreen,
  })),
);
const AuthManagement = lazyScreen(() =>
  import('../components/admin-settings/auth-management/index.js').then(m => ({
    default: m.AuthManagement,
  })),
);

const AdminDashboardScreen = lazyScreen(() =>
  import('../components/screens/admin/admin-dashboard.js').then(m => ({
    default: m.AdminDashboardScreen,
  })),
);

const AgentFeedbackScreen = lazyScreen(() =>
  import('../components/screens/admin/agent-feedback.js').then(m => ({
    default: m.AgentFeedbackScreen,
  })),
);

// Business Trips
const BusinessTrips = lazyScreen(() =>
  import('../components/business-trips/index.js').then(m => ({ default: m.BusinessTrips })),
);
const BusinessTrip = lazyScreen(() =>
  import('../components/business-trips/business-trip.js').then(m => ({ default: m.BusinessTrip })),
);

// Charts
const ChartPage = lazyScreen(() =>
  import('../components/charts/index.js').then(m => ({ default: m.ChartPage })),
);
const MonthlyIncomeExpenseChart = lazyScreen(() =>
  import('../components/charts/monthly-income-expense/index.js').then(m => ({
    default: m.MonthlyIncomeExpenseChart,
  })),
);

// Documents
const DocumentsReport = lazyScreen(() =>
  import('../components/screens/documents/all-documents/index.js').then(m => ({
    default: m.DocumentsReport,
  })),
);
const IssueDocumentScreen = lazyScreen(() =>
  import('../components/screens/documents/issue-document.js').then(m => ({
    default: m.IssueDocumentScreen,
  })),
);
const IssueDocuments = lazyScreen(() =>
  import('../components/screens/documents/issue-documents/index.js').then(m => ({
    default: m.IssueDocuments,
  })),
);
const ReceiptsToIssue = lazyScreen(() =>
  import('../components/screens/documents/receipts-to-issue.js').then(m => ({
    default: m.ReceiptsToIssuePage,
  })),
);

// Reports
const TrialBalanceReport = lazyScreen(() =>
  import('../components/reports/trial-balance-report/index.js').then(m => ({
    default: m.TrialBalanceReport,
  })),
);
const DynamicReport = lazyScreen(() =>
  import('../components/reports/dynamic-report/index.js').then(m => ({
    default: m.DynamicReport,
  })),
);
const VatMonthlyReport = lazyScreen(() =>
  import('../components/reports/vat-monthly-report/index.js').then(m => ({
    default: m.VatMonthlyReport,
  })),
);
const ProfitAndLossReport = lazyScreen(() =>
  import('../components/reports/profit-and-loss-report/index.js').then(m => ({
    default: m.ProfitAndLossReport,
  })),
);
const ProfitAndLossReportYearRedirect = lazyScreen(() =>
  import('../components/reports/profit-and-loss-report/index.js').then(m => ({
    default: m.ProfitAndLossReportYearRedirect,
  })),
);
const TaxReport = lazyScreen(() =>
  import('../components/reports/tax-report/index.js').then(m => ({ default: m.TaxReport })),
);
const TaxReportYearRedirect = lazyScreen(() =>
  import('../components/reports/tax-report/index.js').then(m => ({
    default: m.TaxReportYearRedirect,
  })),
);
const DepreciationReport = lazyScreen(() =>
  import('../components/screens/reports/depreciation-report/index.js').then(m => ({
    default: m.DepreciationReport,
  })),
);
const AnnualRevenueReport = lazyScreen(() =>
  import('../components/screens/reports/annual-revenue/index.js').then(m => ({
    default: m.AnnualRevenueReport,
  })),
);
const Shaam6111Report = lazyScreen(() =>
  import('../components/screens/reports/shaam-6111-report/index.js').then(m => ({
    default: m.Shaam6111Report,
  })),
);
const Form1214Report = lazyScreen(() =>
  import('../components/screens/reports/form-1214-report/index.js').then(m => ({
    default: m.Form1214Report,
  })),
);
const Form901aReport = lazyScreen(() =>
  import('../components/screens/reports/form-901a-report/index.js').then(m => ({
    default: m.Form901aReport,
  })),
);
const Form973Report = lazyScreen(() =>
  import('../components/screens/reports/form-973-report/index.js').then(m => ({
    default: m.Form973Report,
  })),
);
const IrsCodesReport = lazyScreen(() =>
  import('../components/screens/reports/irs-codes-report/index.js').then(m => ({
    default: m.IrsCodesReport,
  })),
);
const YearlyLedgerReport = lazyScreen(() =>
  import('../components/reports/yearly-ledger/index.js').then(m => ({
    default: m.YearlyLedgerReport,
  })),
);
const CorporateTaxRulingComplianceReport = lazyScreen(() =>
  import('../components/reports/corporate-tax-ruling-compliance-report/index.js').then(m => ({
    default: m.CorporateTaxRulingComplianceReport,
  })),
);
const BalanceReport = lazyScreen(() =>
  import('../components/screens/reports/balance-report/index.js').then(m => ({
    default: m.BalanceReport,
  })),
);
const PriceIndexCalculator = lazyScreen(() =>
  import('../components/screens/price-index-calculator/index.js').then(m => ({
    default: m.PriceIndexCalculator,
  })),
);
const SecuritiesSemiAnnualReport = lazyScreen(() =>
  import('../components/screens/reports/securities-semi-annual-report/index.js').then(m => ({
    default: m.SecuritiesSemiAnnualReport,
  })),
);
const ValidateReportsScreen = lazyScreen(() =>
  import('../components/reports/validations/index.js').then(m => ({
    default: m.ValidateReportsScreen,
  })),
);
const AccountantApprovals = lazyScreen(() =>
  import('../components/reports/accountant-approvals.js').then(m => ({
    default: m.AccountantApprovals,
  })),
);

// Workflows
const AnnualAudit = lazyScreen(() =>
  import('../components/screens/operations/annual-audit/index.js').then(m => ({
    default: m.AnnualAuditFlow,
  })),
);

// People and payroll
const Workers = lazyScreen(() =>
  import('../components/payroll/workers/index.js').then(m => ({ default: m.Workers })),
);
const WorkerScreen = lazyScreen(() =>
  import('../components/payroll/worker/index.js').then(m => ({ default: m.WorkerScreen })),
);
const PayrollScreen = lazyScreen(() =>
  import('../components/payroll/payroll-run/index.js').then(m => ({ default: m.PayrollScreen })),
);
const PayrollAuditScreen = lazyScreen(() =>
  import('../components/payroll/audit/index.js').then(m => ({ default: m.PayrollAuditScreen })),
);
const Pensions = lazyScreen(() =>
  import('../components/payroll/pensions/index.js').then(m => ({ default: m.Pensions })),
);
const MyPayroll = lazyScreen(() =>
  import('../components/payroll/my-payroll/index.js').then(m => ({ default: m.MyPayroll })),
);

// Other
const Salaries = lazyScreen(() =>
  import('../components/salaries/index.js').then(m => ({ default: m.Salaries })),
);
const Securities = lazyScreen(() =>
  import('../components/screens/securities/index.js').then(m => ({ default: m.Securities })),
);
const SecuritiesYearEndPrices = lazyScreen(() =>
  import('../components/screens/securities/year-end-prices/index.js').then(m => ({
    default: m.SecuritiesYearEndPrices,
  })),
);
const TagsManager = lazyScreen(() =>
  import('../components/tags/index.js').then(m => ({ default: m.TagsManager })),
);
const TaxCategories = lazyScreen(() =>
  import('../components/tax-categories/index.js').then(m => ({ default: m.TaxCategories })),
);
const TaxCategoryScreen = lazyScreen(() =>
  loadTaxCategoryScreen().then(m => ({ default: m.TaxCategoryScreen })),
);
const TaxCategoryLedger = lazyScreen(() =>
  import('../components/screens/tax-categories/tax-category-ledger.js').then(m => ({
    default: m.TaxCategoryLedger,
  })),
);
const SortCodes = lazyScreen(() =>
  import('../components/screens/sort-codes/index.js').then(m => ({ default: m.SortCodes })),
);
const Classification = lazyScreen(() =>
  import('../components/screens/classification/index.js').then(m => ({
    default: m.Classification,
  })),
);
const DepositsScreen = lazyScreen(() =>
  import('../components/screens/bank-deposits/index.js').then(m => ({
    default: m.DepositsScreen,
  })),
);
const PageNotFound = lazyScreen(() =>
  import('../components/screens/page-not-found.js').then(m => ({ default: m.PageNotFound })),
);

// Auth
const LoginPage = lazyScreen(() =>
  import('../components/login-page.js').then(m => ({ default: m.LoginPage })),
);

const AuthCallbackPage = lazyScreen(() =>
  import('../components/screens/auth-callback.js').then(m => ({ default: m.AuthCallbackPage })),
);
const AcceptInvitationPage = lazyScreen(() =>
  import('../components/screens/accept-invitation.js').then(m => ({
    default: m.AcceptInvitationPage,
  })),
);
const WelcomePage = lazyScreen(() =>
  import('../components/screens/welcome.js').then(m => ({ default: m.WelcomePage })),
);

// Public landing page
const LandingPage = lazyScreen(() =>
  import('../components/landing/index.js').then(m => ({ default: m.LandingPage })),
);

/**
 * Renders a lazy screen with what it shows while its chunk loads, which a Suspense boundary also
 * shows for anything inside that suspends.
 */
function withSuspense(Component: ComponentType, fallback?: ReactElement) {
  const shown = fallback || <PageSkeleton />;
  return (
    <Suspense fallback={shown}>
      <ScreenFallbackContext value={shown}>
        <Component />
      </ScreenFallbackContext>
    </Suspense>
  );
}

/**
 * Application route configuration
 * Using object-based routes for better type safety and features
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    loader: rootLoader,
    shouldRevalidate: shouldRevalidateRoot,
    element: <RootLayout />,
    errorElement: <ErrorBoundary />,
    children: [
      // Public landing page. Owns `/` for logged-out visitors; `LandingRoute`
      // sends anyone with a session on to ROUTES.APP_HOME instead.
      // No handle.title on purpose: DocumentTitle then leaves the plain "Accounter".
      {
        index: true,
        element: (
          <LandingRoute>{withSuspense(LandingPage, <div className="min-h-screen" />)}</LandingRoute>
        ),
      },

      // Public routes (login, error pages)
      {
        path: ROUTES.LOGIN,
        element: <PublicOnlyGuard>{withSuspense(LoginPage)}</PublicOnlyGuard>,
        handle: {
          title: 'Login',
        },
      },
      {
        path: ROUTES.AUTH_CALLBACK,
        element: withSuspense(AuthCallbackPage),
        handle: {
          title: 'Processing Login...',
        },
      },
      {
        path: ROUTES.ACCEPT_INVITATION(),
        element: withSuspense(AcceptInvitationPage),
        handle: {
          title: 'Accept Invitation',
        },
      },
      // Authenticated but not linked to a business: outside the dashboard shell,
      // so it must not sit under ProtectedRoute (its guard redirects here).
      {
        path: ROUTES.WELCOME,
        element: withSuspense(WelcomePage),
        handle: {
          title: 'Welcome',
        },
      },

      // Protected routes (require authentication).
      // Pathless layout route: `/` itself belongs to the landing page above, and
      // the relative child paths below still resolve against the root.
      {
        element: (
          <ProtectedRoute>
            <DashboardLayoutRoute />
          </ProtectedRoute>
        ),
        // Errors thrown by the layout itself (or its guard) replace the whole shell.
        errorElement: <ErrorBoundary />,
        children: [
          // Pathless boundary route: a page or loader error (an unknown entity id, a failed
          // request) replaces only this outlet, so the sidebar and header stay mounted.
          {
            errorElement: <ErrorBoundary variant="content" />,
            children: [
              // Charges section
              {
                path: 'charges',
                handle: { breadcrumb: 'Charges' },
                children: [
                  {
                    index: true,
                    // Starts the list query without waiting for the screen; see the loader.
                    loader: allChargesLoader,
                    shouldRevalidate: shouldRevalidateAllCharges,
                    element: withSuspense(AllCharges, <TableSkeleton />),
                    handle: { title: 'All Charges' },
                  },
                  {
                    path: 'missing-info',
                    element: withSuspense(MissingInfoCharges, <TableSkeleton />),
                    handle: {
                      title: 'Missing Info Charges',
                      breadcrumb: 'Missing Info',
                    },
                  },
                  {
                    path: 'ledger-validation',
                    element: withSuspense(ChargesLedgerValidation, <TableSkeleton />),
                    handle: {
                      title: 'Ledger Validation',
                      breadcrumb: 'Ledger Validation',
                    },
                  },
                  {
                    path: 'discussions',
                    element: withSuspense(Discussions, <PageSkeleton />),
                    handle: {
                      title: 'Discussions',
                      breadcrumb: 'Discussions',
                    },
                  },
                  {
                    path: 'matching',
                    element: withSuspense(ChargeMatchingReviewScreen, <PageSkeleton />),
                    handle: {
                      title: 'Charge Matching',
                      breadcrumb: 'Matching',
                    },
                  },
                  {
                    path: 'manual-automations',
                    element: withSuspense(ManualAutomations, <PageSkeleton />),
                    handle: {
                      title: 'Manual Automations',
                      breadcrumb: 'Manual Automations',
                    },
                  },
                  {
                    path: ':chargeId',
                    loader: chargeLoader,
                    element: withSuspense(Charge),
                    handle: {
                      title: 'Charge Details',
                      breadcrumb: 'Details',
                    },
                  },
                ],
              },

              // Businesses section
              {
                path: 'businesses',
                handle: { breadcrumb: 'Businesses' },
                children: [
                  {
                    index: true,
                    element: withSuspense(Businesses, <TableSkeleton />),
                    handle: { title: 'All Businesses' },
                  },
                  {
                    path: 'ledger',
                    element: withSuspense(BusinessLedgerRecordsSummary, <TableSkeleton />),
                    handle: {
                      title: 'Business Ledger Records Summary',
                      breadcrumb: 'Ledger',
                    },
                  },
                  {
                    path: ':businessId',
                    loader: businessLoader,
                    // The data depends on the path alone; `?tab=` clicks must not re-fetch it.
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(BusinessScreen),
                    handle: {
                      title: 'Business Details',
                      breadcrumb: businessTabBreadcrumb,
                    },
                  },
                  {
                    path: ':businessId/ledger',
                    element: withSuspense(BusinessLedgerRecordsSingle, <TableSkeleton />),
                    handle: {
                      title: 'Business Ledger',
                      breadcrumb: 'Ledger',
                    },
                  },
                  {
                    path: ':businessId/auth-management',
                    element: withSuspense(AuthManagement),
                    handle: {
                      title: 'Access Management',
                      breadcrumb: 'Access Management',
                    },
                  },
                  {
                    path: 'transfer-beneficiaries',
                    element: withSuspense(TransferBeneficiaries, <TableSkeleton />),
                    handle: {
                      title: 'Transfer Beneficiaries',
                      breadcrumb: 'Transfer Beneficiaries',
                    },
                  },
                  {
                    path: 'contracts',
                    element: withSuspense(ContractsScreen, <TableSkeleton />),
                    handle: {
                      title: 'Clients Contracts',
                      breadcrumb: 'Contracts',
                    },
                  },
                ],
              },

              // Business Trips section
              {
                path: 'business-trips',
                handle: { breadcrumb: 'Business Trips' },
                children: [
                  {
                    index: true,
                    element: withSuspense(BusinessTrips, <TableSkeleton />),
                    handle: { title: 'Business Trips' },
                  },
                  {
                    path: ':businessTripId',
                    element: withSuspense(BusinessTrip),
                    handle: {
                      title: 'Business Trip Details',
                      breadcrumb: 'Details',
                    },
                  },
                ],
              },

              // Charts section
              {
                path: 'charts',
                handle: { breadcrumb: 'Charts' },
                children: [
                  {
                    index: true,
                    element: withSuspense(ChartPage),
                    handle: { title: 'Charts' },
                  },
                  {
                    path: 'monthly-income-expense',
                    element: withSuspense(MonthlyIncomeExpenseChart),
                    handle: {
                      title: 'Monthly Income/Expense',
                      breadcrumb: 'Income/Expense',
                    },
                  },
                ],
              },

              // Documents section
              {
                path: 'documents',
                handle: { breadcrumb: 'Documents' },
                children: [
                  {
                    index: true,
                    element: withSuspense(DocumentsReport, <TableSkeleton />),
                    handle: { title: 'All Documents' },
                  },
                  {
                    path: 'issue-document',
                    element: withSuspense(IssueDocumentScreen),
                    handle: {
                      title: 'Issue Document',
                      breadcrumb: 'Issue Document',
                    },
                  },
                  {
                    path: 'issue-documents',
                    element: withSuspense(IssueDocuments),
                    handle: {
                      title: 'Issue Monthly Documents',
                      breadcrumb: 'Issue Monthly Documents',
                    },
                  },
                  {
                    path: 'receipts-to-issue',
                    element: withSuspense(ReceiptsToIssue, <PageSkeleton />),
                    handle: {
                      title: 'Receipts to Issue',
                      breadcrumb: 'Receipts to Issue',
                    },
                  },
                ],
              },

              // Reports section
              {
                path: 'reports',
                handle: { breadcrumb: 'Reports' },
                children: [
                  {
                    path: 'trial-balance',
                    element: withSuspense(TrialBalanceReport, <ReportSkeleton />),
                    handle: {
                      title: 'Trial Balance Report',
                      breadcrumb: 'Trial Balance',
                    },
                  },
                  {
                    path: 'dynamic-report',
                    handle: { breadcrumb: 'Dynamic Report' },
                    children: [
                      {
                        index: true,
                        element: withSuspense(DynamicReport, <ReportSkeleton />),
                        handle: { title: 'Dynamic Report' },
                      },
                      {
                        path: ':templateName',
                        element: withSuspense(DynamicReport, <ReportSkeleton />),
                        handle: {
                          title: 'Dynamic Report',
                          breadcrumb: (data: { templateName?: string }) =>
                            data?.templateName || 'Template',
                        },
                      },
                    ],
                  },
                  {
                    // The month is in the path: /reports/vat-monthly/2026-10. Without it, the
                    // previous month.
                    path: 'vat-monthly/:month?',
                    // Starts the report's query without waiting for the screen; see the loader.
                    loader: vatMonthlyReportLoader,
                    shouldRevalidate: shouldRevalidateVatMonthlyReport,
                    element: withSuspense(VatMonthlyReport, <ReportSkeleton />),
                    handle: {
                      title: 'VAT Monthly Report',
                      breadcrumb: 'VAT Monthly',
                    },
                  },
                  {
                    path: 'profit-and-loss',
                    handle: { breadcrumb: 'Profit & Loss' },
                    children: [
                      {
                        index: true,
                        element: withSuspense(ProfitAndLossReport, <ReportSkeleton />),
                        handle: {
                          title: 'Profit & Loss Report',
                          // the year the report shows: the current one when the URL names none
                          breadcrumb: (_params: Params, { searchParams }: BreadcrumbContext) =>
                            String(
                              parseYearSearchParam(searchParams.get(REPORT_YEAR_PARAM)) ??
                                new Date().getFullYear(),
                            ),
                        },
                      },
                      {
                        // the year used to be a path segment: old links redirect to `?year=`
                        path: ':year',
                        element: withSuspense(ProfitAndLossReportYearRedirect, <ReportSkeleton />),
                      },
                    ],
                  },
                  {
                    path: 'tax',
                    handle: { breadcrumb: 'Tax' },
                    children: [
                      {
                        index: true,
                        element: withSuspense(TaxReport, <ReportSkeleton />),
                        handle: {
                          title: 'Tax Report',
                          // the year the report shows: the current one when the URL names none
                          breadcrumb: (_params: Params, { searchParams }: BreadcrumbContext) =>
                            String(
                              parseYearSearchParam(searchParams.get(REPORT_YEAR_PARAM)) ??
                                new Date().getFullYear(),
                            ),
                        },
                      },
                      {
                        // the year used to be a path segment: old links redirect to `?year=`
                        path: ':year',
                        element: withSuspense(TaxReportYearRedirect, <ReportSkeleton />),
                      },
                    ],
                  },
                  {
                    path: 'depreciation',
                    element: withSuspense(DepreciationReport, <ReportSkeleton />),
                    handle: {
                      title: 'Depreciation Report',
                      breadcrumb: 'Depreciation',
                    },
                  },
                  {
                    path: 'annual-revenue',
                    element: withSuspense(AnnualRevenueReport, <ReportSkeleton />),
                    handle: {
                      title: 'Annual Revenue Report',
                      breadcrumb: 'Annual Revenue',
                    },
                  },
                  {
                    path: 'shaam-6111',
                    element: withSuspense(Shaam6111Report, <ReportSkeleton />),
                    handle: {
                      title: 'Shaam 6111 Report',
                      breadcrumb: 'Shaam 6111',
                    },
                  },
                  {
                    path: '1214',
                    element: withSuspense(Form1214Report, <ReportSkeleton />),
                    handle: {
                      title: 'Form 1214 Report',
                      breadcrumb: 'Form 1214',
                    },
                  },
                  {
                    path: '901a',
                    element: withSuspense(Form901aReport, <ReportSkeleton />),
                    handle: {
                      title: 'Form 901א',
                      breadcrumb: 'Form 901א',
                    },
                  },
                  {
                    path: '973',
                    element: withSuspense(Form973Report, <ReportSkeleton />),
                    handle: {
                      title: 'Form 973',
                      breadcrumb: 'Form 973',
                    },
                  },
                  {
                    path: 'irs-codes',
                    element: withSuspense(IrsCodesReport, <ReportSkeleton />),
                    handle: {
                      title: 'IRS Codes Report',
                      breadcrumb: 'IRS Codes',
                    },
                  },
                  {
                    path: 'yearly-ledger',
                    element: withSuspense(YearlyLedgerReport, <ReportSkeleton />),
                    handle: {
                      title: 'Yearly Ledger Report',
                      breadcrumb: 'Yearly Ledger',
                    },
                  },
                  {
                    path: 'corporate-tax-ruling-compliance',
                    handle: { breadcrumb: 'Tax Ruling' },
                    children: [
                      {
                        index: true,
                        element: withSuspense(
                          CorporateTaxRulingComplianceReport,
                          <ReportSkeleton />,
                        ),
                        handle: { title: 'Corporate Tax Ruling Compliance Report' },
                      },
                      {
                        path: ':year',
                        element: withSuspense(
                          CorporateTaxRulingComplianceReport,
                          <ReportSkeleton />,
                        ),
                        handle: {
                          title: 'Corporate Tax Ruling Compliance Report',
                          breadcrumb: (data: { year?: string }) => data?.year || 'Year',
                        },
                      },
                    ],
                  },
                  {
                    path: 'balance',
                    element: withSuspense(BalanceReport, <ReportSkeleton />),
                    handle: {
                      title: 'Balance Report',
                      breadcrumb: 'Balance',
                    },
                  },
                  {
                    path: 'cpi-calculator',
                    element: withSuspense(PriceIndexCalculator),
                    handle: {
                      title: 'CPI Linkage Calculator',
                      breadcrumb: 'CPI Calculator',
                    },
                  },
                  {
                    path: 'securities-semi-annual',
                    element: withSuspense(SecuritiesSemiAnnualReport, <ReportSkeleton />),
                    handle: {
                      title: 'Securities Semi-Annual Report',
                      breadcrumb: 'Securities Semi-Annual',
                    },
                  },
                  {
                    path: 'validate-reports',
                    element: withSuspense(ValidateReportsScreen),
                    handle: {
                      title: 'Validate Reports',
                      breadcrumb: 'Validate',
                    },
                  },
                ],
              },

              // Workflows section
              {
                path: 'workflows',
                handle: { breadcrumb: 'Workflows' },
                children: [
                  {
                    path: 'annual-audit',
                    handle: {
                      breadcrumb: 'Annual Audit',
                    },
                    children: [
                      {
                        index: true,
                        element: withSuspense(AnnualAudit),
                        handle: { title: 'Annual Audit' },
                      },
                      {
                        path: ':year',
                        element: withSuspense(AnnualAudit),
                        handle: {
                          title: (data: { year?: string }) =>
                            data?.year ? `${data.year} Annual Audit` : 'Annual Audit',
                          breadcrumb: (data: { year?: string }) => data?.year || '',
                        },
                      },
                    ],
                  },
                ],
              },

              // Standalone routes
              {
                path: 'bank-deposits',
                element: withSuspense(DepositsScreen, <TableSkeleton />),
                handle: { title: 'Bank Deposits', breadcrumb: 'Bank Deposits' },
              },
              {
                path: 'accountant-approvals',
                element: withSuspense(AccountantApprovals, <TableSkeleton />),
                handle: { title: 'Accountant Approvals', breadcrumb: 'Accountant Approvals' },
              },
              {
                path: 'salaries',
                element: withSuspense(Salaries, <TableSkeleton />),
                handle: { title: 'Salaries', breadcrumb: 'Salaries' },
              },
              // People and payroll
              {
                path: 'workers',
                handle: { breadcrumb: 'Workers' },
                children: [
                  {
                    index: true,
                    element: withSuspense(Workers, <TableSkeleton />),
                    handle: { title: 'Workers' },
                  },
                  {
                    path: ':workerId',
                    element: withSuspense(WorkerScreen, <TableSkeleton />),
                    handle: { title: 'Worker', breadcrumb: 'Worker' },
                  },
                ],
              },
              {
                path: 'payroll',
                handle: { breadcrumb: 'Payroll' },
                children: [
                  {
                    index: true,
                    element: withSuspense(PayrollScreen, <TableSkeleton />),
                    handle: { title: 'Payroll' },
                  },
                  {
                    path: 'audit',
                    element: withSuspense(PayrollAuditScreen, <TableSkeleton />),
                    handle: { title: 'Payroll Audit', breadcrumb: 'Audit' },
                  },
                  {
                    path: ':month',
                    element: withSuspense(PayrollScreen, <TableSkeleton />),
                    handle: {
                      title: 'Payroll',
                      breadcrumb: (params: Params) => params.month ?? 'Month',
                    },
                  },
                ],
              },
              {
                path: 'pensions',
                element: withSuspense(Pensions, <TableSkeleton />),
                handle: { title: 'Pensions', breadcrumb: 'Pensions' },
              },
              {
                path: 'me/payroll',
                element: withSuspense(MyPayroll, <TableSkeleton />),
                handle: { title: 'My Payroll', breadcrumb: 'My Payroll' },
              },
              {
                path: 'securities',
                handle: { breadcrumb: 'Securities' },
                children: [
                  {
                    index: true,
                    element: withSuspense(Securities, <TableSkeleton />),
                    handle: { title: 'Securities' },
                  },
                  {
                    path: 'year-end-prices',
                    element: withSuspense(SecuritiesYearEndPrices, <TableSkeleton />),
                    handle: { title: 'Year-End Prices', breadcrumb: 'Year-End Prices' },
                  },
                ],
              },
              {
                path: 'tags',
                element: withSuspense(TagsManager),
                handle: { title: 'Tags', breadcrumb: 'Tags' },
              },
              {
                path: 'tax-categories',
                handle: { breadcrumb: 'Tax Categories' },
                children: [
                  {
                    index: true,
                    element: withSuspense(TaxCategories),
                    handle: { title: 'Tax Categories' },
                  },
                  {
                    path: ':taxCategoryId',
                    loader: taxCategoryLoader,
                    // The data depends on the path alone; `?tab=` clicks must not re-fetch it.
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(TaxCategoryScreen),
                    handle: {
                      // `data` is undefined when the loader threw: the failed match is still listed.
                      title: (data?: TaxCategoryScreenData) =>
                        data?.financialEntity?.name ?? 'Tax Category',
                      breadcrumb: taxCategoryTabBreadcrumb,
                    },
                  },
                  {
                    path: ':taxCategoryId/ledger',
                    element: withSuspense(TaxCategoryLedger, <TableSkeleton />),
                    handle: {
                      title: 'Tax Category Ledger',
                      breadcrumb: 'Ledger',
                    },
                  },
                ],
              },
              {
                path: 'sort-codes',
                element: withSuspense(SortCodes),
                handle: { title: 'Sort Codes', breadcrumb: 'Sort Codes' },
              },
              {
                path: 'classification',
                element: withSuspense(Classification),
                handle: { title: 'Classification', breadcrumb: 'Classification' },
              },
              {
                path: 'admin',
                element: withSuspense(AdminDashboardScreen, <TableSkeleton />),
                handle: { title: 'Super Admin', breadcrumb: 'Super Admin' },
              },
              {
                path: 'admin/agent-feedback',
                element: withSuspense(AgentFeedbackScreen, <TableSkeleton />),
                handle: { title: 'Agent Feedback', breadcrumb: 'Agent Feedback' },
              },
              {
                // The create-tenant form now opens over the dashboard; old links still land on it.
                path: 'admin/create-tenant',
                element: <Navigate to={`${ROUTES.ADMIN.DASHBOARD}?create=1`} replace />,
              },

              // 404 catch-all
              {
                path: '*',
                element: withSuspense(PageNotFound),
                handle: { title: 'Page Not Found' },
              },
            ],
          },
        ],
      },
    ],
  },
];
