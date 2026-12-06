import { lazy, Suspense, type ReactElement } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';
import { ErrorBoundary } from '../components/error-boundary.js';
import { PageSkeleton, ReportSkeleton, TableSkeleton } from '../components/layout/page-skeleton.js';
import type { TaxCategoryScreenQuery } from '../gql/graphql.js';
import { businessTabBreadcrumb, taxCategoryTabBreadcrumb } from './entity-tab-breadcrumbs.js';
import { LandingRoute, ProtectedRoute, PublicOnlyGuard } from './guards/auth-guards.js';
import { DashboardLayoutRoute } from './layouts/dashboard-layout.js';
import { RootLayout } from './layouts/root-layout.js';
import {
  allChargesLoader,
  businessLoader,
  chargeLoader,
  loadAllChargesScreen,
  shouldRevalidateAllCharges,
  shouldRevalidateEntityScreen,
  taxCategoryLoader,
} from './loaders/index.js';
import { ROUTES } from './routes.js';

/**
 * Lazy load page components for code splitting
 * Components use named exports, so we need to extract them
 */

// Charges
const AllCharges = lazy(() => loadAllChargesScreen().then(m => ({ default: m.AllCharges })));
const MissingInfoCharges = lazy(() =>
  import('../components/screens/charges/missing-info-charges.js').then(m => ({
    default: m.MissingInfoCharges,
  })),
);
const Charge = lazy(() =>
  import('../components/screens/charges/charge.js').then(m => ({ default: m.Charge })),
);
const ChargesLedgerValidation = lazy(() =>
  import('../components/charges-ledger-validation.js').then(m => ({
    default: m.ChargesLedgerValidation,
  })),
);
const ChargeMatchingReviewScreen = lazy(() =>
  import('../components/charge-matching/index.js').then(m => ({
    default: m.ChargeMatchingReviewScreen,
  })),
);
const ManualAutomations = lazy(() =>
  import('../components/manual-automations/index.js').then(m => ({ default: m.ManualAutomations })),
);

// Businesses
const Businesses = lazy(() =>
  import('../components/businesses/index.js').then(m => ({ default: m.Businesses })),
);
const BusinessScreen = lazy(() =>
  import('../components/screens/businesses/business.js').then(m => ({ default: m.BusinessScreen })),
);
const BusinessLedgerRecordsSummary = lazy(() =>
  import('../components/business-ledger/index.js').then(m => ({
    default: m.BusinessLedgerRecordsSummery,
  })),
);
const BusinessLedgerRecordsSingle = lazy(() =>
  import('../components/business-ledger/business-ledger-single.js').then(m => ({
    default: m.BusinessLedgerRecordsSingle,
  })),
);
const ContractsScreen = lazy(() =>
  import('../components/screens/businesses/clients/contracts/contracts.js').then(m => ({
    default: m.ContractsScreen,
  })),
);
const AuthManagement = lazy(() =>
  import('../components/admin-settings/auth-management/index.js').then(m => ({
    default: m.AuthManagement,
  })),
);

const AdminDashboardScreen = lazy(() =>
  import('../components/screens/admin/admin-dashboard.js').then(m => ({
    default: m.AdminDashboardScreen,
  })),
);

// Business Trips
const BusinessTrips = lazy(() =>
  import('../components/business-trips/index.js').then(m => ({ default: m.BusinessTrips })),
);
const BusinessTrip = lazy(() =>
  import('../components/business-trips/business-trip.js').then(m => ({ default: m.BusinessTrip })),
);

// Charts
const ChartPage = lazy(() =>
  import('../components/charts/index.js').then(m => ({ default: m.ChartPage })),
);
const MonthlyIncomeExpenseChart = lazy(() =>
  import('../components/charts/monthly-income-expense/index.js').then(m => ({
    default: m.MonthlyIncomeExpenseChart,
  })),
);

// Documents
const DocumentsReport = lazy(() =>
  import('../components/screens/documents/all-documents/index.js').then(m => ({
    default: m.DocumentsReport,
  })),
);
const IssueDocumentScreen = lazy(() =>
  import('../components/screens/documents/issue-document.js').then(m => ({
    default: m.IssueDocumentScreen,
  })),
);
const IssueDocuments = lazy(() =>
  import('../components/screens/documents/issue-documents/index.js').then(m => ({
    default: m.IssueDocuments,
  })),
);

// Reports
const TrialBalanceReport = lazy(() =>
  import('../components/reports/trial-balance-report/index.js').then(m => ({
    default: m.TrialBalanceReport,
  })),
);
const DynamicReport = lazy(() =>
  import('../components/reports/dynamic-report/index.js').then(m => ({
    default: m.DynamicReport,
  })),
);
const VatMonthlyReport = lazy(() =>
  import('../components/reports/vat-monthly-report/index.js').then(m => ({
    default: m.VatMonthlyReport,
  })),
);
const ProfitAndLossReport = lazy(() =>
  import('../components/reports/profit-and-loss-report/index.js').then(m => ({
    default: m.ProfitAndLossReport,
  })),
);
const TaxReport = lazy(() =>
  import('../components/reports/tax-report/index.js').then(m => ({ default: m.TaxReport })),
);
const DepreciationReport = lazy(() =>
  import('../components/screens/reports/depreciation-report/index.js').then(m => ({
    default: m.DepreciationReport,
  })),
);
const AnnualRevenueReport = lazy(() =>
  import('../components/screens/reports/annual-revenue/index.js').then(m => ({
    default: m.AnnualRevenueReport,
  })),
);
const Shaam6111Report = lazy(() =>
  import('../components/screens/reports/shaam-6111-report/index.js').then(m => ({
    default: m.Shaam6111Report,
  })),
);
const Form1214Report = lazy(() =>
  import('../components/screens/reports/form-1214-report/index.js').then(m => ({
    default: m.Form1214Report,
  })),
);
const IrsCodesReport = lazy(() =>
  import('../components/screens/reports/irs-codes-report/index.js').then(m => ({
    default: m.IrsCodesReport,
  })),
);
const YearlyLedgerReport = lazy(() =>
  import('../components/reports/yearly-ledger/index.js').then(m => ({
    default: m.YearlyLedgerReport,
  })),
);
const CorporateTaxRulingComplianceReport = lazy(() =>
  import('../components/reports/corporate-tax-ruling-compliance-report/index.js').then(m => ({
    default: m.CorporateTaxRulingComplianceReport,
  })),
);
const BalanceReport = lazy(() =>
  import('../components/screens/reports/balance-report/index.js').then(m => ({
    default: m.BalanceReport,
  })),
);
const PriceIndexCalculator = lazy(() =>
  import('../components/screens/price-index-calculator/index.js').then(m => ({
    default: m.PriceIndexCalculator,
  })),
);
const SecuritiesSemiAnnualReport = lazy(() =>
  import('../components/screens/reports/securities-semi-annual-report/index.js').then(m => ({
    default: m.SecuritiesSemiAnnualReport,
  })),
);
const ValidateReportsScreen = lazy(() =>
  import('../components/reports/validations/index.js').then(m => ({
    default: m.ValidateReportsScreen,
  })),
);
const AccountantApprovals = lazy(() =>
  import('../components/reports/accountant-approvals.js').then(m => ({
    default: m.AccountantApprovals,
  })),
);

// Workflows
const AnnualAudit = lazy(() =>
  import('../components/screens/operations/annual-audit/index.js').then(m => ({
    default: m.AnnualAuditFlow,
  })),
);

// Other
const Salaries = lazy(() =>
  import('../components/salaries/index.js').then(m => ({ default: m.Salaries })),
);
const Securities = lazy(() =>
  import('../components/screens/securities/index.js').then(m => ({ default: m.Securities })),
);
const TagsManager = lazy(() =>
  import('../components/tags/index.js').then(m => ({ default: m.TagsManager })),
);
const TaxCategories = lazy(() =>
  import('../components/tax-categories/index.js').then(m => ({ default: m.TaxCategories })),
);
const TaxCategoryScreen = lazy(() =>
  import('../components/screens/tax-categories/tax-category.js').then(m => ({
    default: m.TaxCategoryScreen,
  })),
);
const TaxCategoryLedger = lazy(() =>
  import('../components/screens/tax-categories/tax-category-ledger.js').then(m => ({
    default: m.TaxCategoryLedger,
  })),
);
const SortCodes = lazy(() =>
  import('../components/screens/sort-codes/index.js').then(m => ({ default: m.SortCodes })),
);
const DepositsScreen = lazy(() =>
  import('../components/screens/bank-deposits/index.js').then(m => ({
    default: m.DepositsScreen,
  })),
);
const PageNotFound = lazy(() =>
  import('../components/screens/page-not-found.js').then(m => ({ default: m.PageNotFound })),
);

// Auth
const LoginPage = lazy(() =>
  import('../components/login-page.js').then(m => ({ default: m.LoginPage })),
);

const AuthCallbackPage = lazy(() =>
  import('../components/screens/auth-callback.js').then(m => ({ default: m.AuthCallbackPage })),
);
const AcceptInvitationPage = lazy(() =>
  import('../components/screens/accept-invitation.js').then(m => ({
    default: m.AcceptInvitationPage,
  })),
);
const WelcomePage = lazy(() =>
  import('../components/screens/welcome.js').then(m => ({ default: m.WelcomePage })),
);

// Public landing page
const LandingPage = lazy(() =>
  import('../components/landing/index.js').then(m => ({ default: m.LandingPage })),
);

/**
 * Helper to wrap components with Suspense
 */
function withSuspense(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Component: React.LazyExoticComponent<React.ComponentType<any>>,
  fallback?: ReactElement,
) {
  return (
    <Suspense fallback={fallback || <PageSkeleton />}>
      <Component />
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
                    path: 'vat-monthly',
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
                        handle: { title: 'Profit & Loss Report' },
                      },
                      {
                        path: ':year',
                        element: withSuspense(ProfitAndLossReport, <ReportSkeleton />),
                        handle: {
                          title: 'Profit & Loss Report',
                          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- loader data type varies by route
                          breadcrumb: (data: any) => data?.year || 'Year',
                        },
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
                        handle: { title: 'Tax Report' },
                      },
                      {
                        path: ':year',
                        element: withSuspense(TaxReport, <ReportSkeleton />),
                        handle: {
                          title: 'Tax Report',
                          breadcrumb: (data: { year?: string }) => {
                            return data?.year || 'Year';
                          },
                        },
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
              {
                path: 'securities',
                element: withSuspense(Securities, <TableSkeleton />),
                handle: { title: 'Securities', breadcrumb: 'Securities' },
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
                      title: (data?: TaxCategoryScreenQuery) =>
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
                path: 'admin',
                element: withSuspense(AdminDashboardScreen, <TableSkeleton />),
                handle: { title: 'Super Admin', breadcrumb: 'Super Admin' },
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
