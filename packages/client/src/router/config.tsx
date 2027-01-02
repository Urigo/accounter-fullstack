import { Suspense, type ComponentType, type ReactElement } from 'react';
import { Navigate, type Params, type RouteObject } from 'react-router';
import { ErrorBoundary } from '../components/error-boundary.js';
import { PUBLIC_PAGES, publicPath } from '../components/landing/public-pages.js';
import { PageSkeleton, ReportSkeleton, TableSkeleton } from '../components/layout/page-skeleton.js';
import type { TaxCategoryScreenData } from '../components/screens/tax-categories/tax-category.js';
import { parseYearSearchParam } from '../helpers/search-params.js';
import { t } from '../i18n/index.js';
import {
  businessLedgerBreadcrumb,
  businessTabBreadcrumb,
  taxCategoryTabBreadcrumb,
} from './entity-tab-breadcrumbs.js';
import {
  LandingRoute,
  ProtectedRoute,
  PublicOnlyGuard,
  SignedInRoute,
} from './guards/auth-guards.js';
import { DashboardLayoutRoute } from './layouts/dashboard-layout.js';
import { RootLayout } from './layouts/root-layout.js';
import { lazyScreen, ScreenFallbackContext } from './lazy-screen.js';
import {
  allChargesLoader,
  authoritiesLoader,
  balanceReportLoader,
  businessLedgerLoader,
  businessLoader,
  chargeLoader,
  chartsRedirectLoader,
  contractsLoader,
  expenseSettingsLoader,
  expensesLoader,
  financialStatementsLoader,
  issueDocumentsLoader,
  loadAllChargesScreen,
  loadBusinessScreen,
  loadTaxCategoryScreen,
  myExpensesLoader,
  myPayrollLoader,
  netSuiteBankFeedLoader,
  netSuiteDocumentsLoader,
  netSuitePaymentsLoader,
  netSuiteSettingsLoader,
  netSuiteTravelReportLoader,
  payrollAuditLoader,
  payrollMonthLoader,
  pensionsLoader,
  rootLoader,
  salariesLoader,
  shouldRevalidateAllCharges,
  shouldRevalidateBalanceReport,
  shouldRevalidateEntityScreen,
  shouldRevalidateFinancialStatements,
  shouldRevalidateRoot,
  shouldRevalidateVatMonthlyReport,
  taxCategoryLoader,
  travellerReportLoader,
  vatMonthlyReportLoader,
  workerLoader,
  workersLoader,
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
const TravellerReport = lazyScreen(() =>
  import('../components/business-trips/traveller-report/index.js').then(m => ({
    default: m.TravellerReport,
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
const TaxAdjustmentDocument = lazyScreen(() =>
  import('../components/screens/reports/tax-adjustment-document/index.js').then(m => ({
    default: m.TaxAdjustmentDocument,
  })),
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
const Authorities = lazyScreen(() =>
  import('../components/authorities/index.js').then(m => ({ default: m.Authorities })),
);
const Form1214Signature = lazyScreen(() =>
  import('../components/screens/reports/form-1214-signature/index.js').then(m => ({
    default: m.Form1214Signature,
  })),
);
const Form1214Report = lazyScreen(() =>
  import('../components/screens/reports/form-1214-report/index.js').then(m => ({
    default: m.Form1214Report,
  })),
);
const Forms1322Report = lazyScreen(() =>
  import('../components/screens/reports/forms-1322-report/index.js').then(m => ({
    default: m.Forms1322Report,
  })),
);
const Form1323Report = lazyScreen(() =>
  import('../components/screens/reports/form-1323-report/index.js').then(m => ({
    default: m.Form1323Report,
  })),
);
const Form1344Report = lazyScreen(() =>
  import('../components/screens/reports/form-1344-report/index.js').then(m => ({
    default: m.Form1344Report,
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
const FinancialStatements = lazyScreen(() =>
  import('../components/screens/reports/financial-statements/index.js').then(m => ({
    default: m.FinancialStatements,
  })),
);
const BalanceReport = lazyScreen(() =>
  import('../components/screens/reports/balance-report/index.js').then(m => ({
    default: m.BalanceReport,
  })),
);
const BackupScreen = lazyScreen(() =>
  import('../components/screens/backup/index.js').then(m => ({ default: m.BackupScreen })),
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

// Employee expenses
const Expenses = lazyScreen(() =>
  import('../components/employee-expenses/expenses/index.js').then(m => ({ default: m.Expenses })),
);
const ExpenseSettings = lazyScreen(() =>
  import('../components/employee-expenses/expense-settings/index.js').then(m => ({
    default: m.ExpenseSettings,
  })),
);
const MyExpenses = lazyScreen(() =>
  import('../components/employee-expenses/my-expenses/index.js').then(m => ({
    default: m.MyExpenses,
  })),
);

// NetSuite
const NetSuiteDocuments = lazyScreen(() =>
  import('../components/netsuite/netsuite-documents/index.js').then(m => ({
    default: m.NetSuiteDocuments,
  })),
);
const NetSuitePayments = lazyScreen(() =>
  import('../components/netsuite/netsuite-payments/index.js').then(m => ({
    default: m.NetSuitePayments,
  })),
);
const NetSuiteTravelReport = lazyScreen(() =>
  import('../components/netsuite/netsuite-travel-report/index.js').then(m => ({
    default: m.NetSuiteTravelReport,
  })),
);
const NetSuiteBankFeed = lazyScreen(() =>
  import('../components/netsuite/netsuite-bank-feed/index.js').then(m => ({
    default: m.NetSuiteBankFeed,
  })),
);
const NetSuiteSettings = lazyScreen(() =>
  import('../components/netsuite/netsuite-settings/index.js').then(m => ({
    default: m.NetSuiteSettings,
  })),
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
const SignInPage = lazyScreen(() =>
  import('../components/sign-in/sign-in-page.js').then(m => ({ default: m.SignInPage })),
);
const EmailLinkPage = lazyScreen(() =>
  import('../components/sign-in/email-link-page.js').then(m => ({ default: m.EmailLinkPage })),
);
const SignedInPage = lazyScreen(() =>
  import('../components/sign-in/signed-in-page.js').then(m => ({ default: m.SignedInPage })),
);
const ConnectPage = lazyScreen(() =>
  import('../components/sign-in/connect-page.js').then(m => ({ default: m.ConnectPage })),
);
const AccountScreen = lazyScreen(() =>
  import('../components/screens/account/index.js').then(m => ({ default: m.AccountScreen })),
);
const AcceptInvitationPage = lazyScreen(() =>
  import('../components/screens/accept-invitation.js').then(m => ({
    default: m.AcceptInvitationPage,
  })),
);
const WelcomePage = lazyScreen(() =>
  import('../components/screens/welcome.js').then(m => ({ default: m.WelcomePage })),
);
const WelcomeAccountPage = lazyScreen(() =>
  import('../components/screens/welcome-account.js').then(m => ({
    default: m.WelcomeAccountPage,
  })),
);

// Public landing page
/** Exported for `index.tsx`, which loads it before it draws over the landing page in the HTML. */
export const LandingPage = lazyScreen(() =>
  import('../components/landing/index.js').then(m => ({ default: m.LandingPage })),
);

/** Exported for `index.tsx`, as the landing page is. */
export const TopicPage = lazyScreen(() =>
  import('../components/landing/topic-page.js').then(m => ({ default: m.TopicPage })),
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
      // Public landing page. Owns `/` (Hebrew) and `/en` (English) for logged-out visitors;
      // `LandingRoute` sends anyone with a session on to ROUTES.APP_HOME instead. The page reads
      // its language from the address and sets the document's title itself.
      {
        index: true,
        element: (
          <LandingRoute>{withSuspense(LandingPage, <div className="min-h-screen" />)}</LandingRoute>
        ),
        handle: { ownsDocumentTitle: true },
      },
      {
        path: ROUTES.HOME_EN,
        element: (
          <LandingRoute>{withSuspense(LandingPage, <div className="min-h-screen" />)}</LandingRoute>
        ),
        handle: { ownsDocumentTitle: true },
      },

      // One page per tax filing, in each language, for anyone: a signed-in person reads it too.
      ...PUBLIC_PAGES.filter(page => page.topic).map(page => ({
        path: publicPath(page),
        element: withSuspense(TopicPage, <div className="min-h-screen" />),
        handle: { ownsDocumentTitle: true },
      })),

      // Public routes (login, error pages)
      {
        path: ROUTES.LOGIN,
        element: <PublicOnlyGuard>{withSuspense(SignInPage)}</PublicOnlyGuard>,
        handle: {
          title: t('Login'),
        },
      },
      {
        path: ROUTES.SIGN_IN_EMAIL,
        element: withSuspense(EmailLinkPage),
        handle: { title: t('Login') },
      },
      {
        path: ROUTES.SIGNED_IN,
        element: withSuspense(SignedInPage),
        handle: { title: t('Login') },
      },
      {
        path: ROUTES.CONNECT(),
        element: withSuspense(ConnectPage),
        handle: { title: t('Connect an app') },
      },
      {
        path: ROUTES.ACCEPT_INVITATION(),
        element: withSuspense(AcceptInvitationPage),
        handle: {
          title: t('Accept Invitation'),
        },
      },
      // Authenticated but not linked to a business: outside the dashboard shell,
      // so it must not sit under ProtectedRoute (its guard redirects here).
      {
        path: ROUTES.WELCOME,
        element: withSuspense(WelcomePage),
        handle: {
          title: t('Welcome'),
        },
      },
      {
        path: ROUTES.WELCOME_ACCOUNT,
        element: <SignedInRoute>{withSuspense(WelcomeAccountPage)}</SignedInRoute>,
        handle: {
          title: t('Your account'),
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
                handle: { breadcrumb: t('Charges') },
                children: [
                  {
                    index: true,
                    // Starts the list query without waiting for the screen; see the loader.
                    loader: allChargesLoader,
                    shouldRevalidate: shouldRevalidateAllCharges,
                    element: withSuspense(AllCharges, <TableSkeleton />),
                    handle: { title: t('All Charges') },
                  },
                  {
                    path: 'missing-info',
                    element: withSuspense(MissingInfoCharges, <TableSkeleton />),
                    handle: {
                      title: t('Missing Info Charges'),
                      breadcrumb: t('Missing Info'),
                    },
                  },
                  {
                    path: 'ledger-validation',
                    element: withSuspense(ChargesLedgerValidation, <TableSkeleton />),
                    handle: {
                      title: t('Ledger Validation'),
                      breadcrumb: t('Ledger Validation'),
                    },
                  },
                  {
                    path: 'discussions',
                    element: withSuspense(Discussions, <PageSkeleton />),
                    handle: {
                      title: t('Discussions'),
                      breadcrumb: t('Discussions'),
                    },
                  },
                  {
                    path: 'matching',
                    element: withSuspense(ChargeMatchingReviewScreen, <PageSkeleton />),
                    handle: {
                      title: t('Charge Matching'),
                      breadcrumb: t('Matching'),
                    },
                  },
                  {
                    path: 'manual-automations',
                    element: withSuspense(ManualAutomations, <PageSkeleton />),
                    handle: {
                      title: t('Manual Automations'),
                      breadcrumb: t('Manual Automations'),
                    },
                  },
                  {
                    path: ':chargeId',
                    loader: chargeLoader,
                    element: withSuspense(Charge),
                    handle: {
                      title: t('Charge Details'),
                      breadcrumb: t('Details'),
                    },
                  },
                ],
              },

              // Businesses section
              {
                path: 'businesses',
                handle: { breadcrumb: t('Businesses') },
                children: [
                  {
                    index: true,
                    element: withSuspense(Businesses, <TableSkeleton />),
                    handle: { title: t('All Businesses') },
                  },
                  {
                    path: 'ledger',
                    element: withSuspense(BusinessLedgerRecordsSummary, <TableSkeleton />),
                    handle: {
                      title: t('Business Ledger Records Summary'),
                      breadcrumb: t('Ledger'),
                    },
                  },
                  {
                    path: ':businessId',
                    loader: businessLoader,
                    // The data depends on the path alone; `?tab=` clicks must not re-fetch it.
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(BusinessScreen),
                    handle: {
                      title: t('Business Details'),
                      breadcrumb: businessTabBreadcrumb,
                    },
                  },
                  {
                    path: ':businessId/ledger',
                    loader: businessLedgerLoader,
                    // The name depends on the path alone; a filter change must not re-fetch it.
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(BusinessLedgerRecordsSingle, <TableSkeleton />),
                    handle: {
                      title: t('Business Ledger'),
                      breadcrumb: businessLedgerBreadcrumb,
                    },
                  },
                  {
                    path: ':businessId/auth-management',
                    element: withSuspense(AuthManagement),
                    handle: {
                      title: t('Access Management'),
                      breadcrumb: t('Access Management'),
                    },
                  },
                  {
                    path: 'transfer-beneficiaries',
                    element: withSuspense(TransferBeneficiaries, <TableSkeleton />),
                    handle: {
                      title: t('Transfer Beneficiaries'),
                      breadcrumb: t('Transfer Beneficiaries'),
                    },
                  },
                  {
                    path: 'contracts',
                    element: withSuspense(ContractsScreen, <TableSkeleton />),
                    loader: contractsLoader,
                    // The search string holds only filters, which the page applies itself.
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    handle: {
                      title: t('Clients Contracts'),
                      breadcrumb: t('Contracts'),
                    },
                  },
                ],
              },

              // Business Trips section
              {
                path: 'business-trips',
                handle: { breadcrumb: t('Business Trips') },
                children: [
                  {
                    index: true,
                    element: withSuspense(BusinessTrips, <TableSkeleton />),
                    handle: { title: t('Business Trips') },
                  },
                  {
                    path: ':businessTripId',
                    element: withSuspense(BusinessTrip),
                    handle: {
                      title: t('Business Trip Details'),
                      breadcrumb: t('Details'),
                    },
                  },
                  {
                    path: ':businessTripId/travellers/:attendeeId',
                    loader: travellerReportLoader,
                    element: withSuspense(TravellerReport),
                    handle: {
                      title: t('Report of a trip abroad'),
                      breadcrumb: t('Report of a trip abroad'),
                    },
                  },
                ],
              },

              // The chart screens the balance report replaced: old links open it on their dates
              { path: 'charts', loader: chartsRedirectLoader },
              { path: 'charts/monthly-income-expense', loader: chartsRedirectLoader },

              // Documents section
              {
                path: 'documents',
                handle: { breadcrumb: t('Documents') },
                children: [
                  {
                    index: true,
                    element: withSuspense(DocumentsReport, <TableSkeleton />),
                    handle: { title: t('All Documents') },
                  },
                  {
                    path: 'issue-document',
                    element: withSuspense(IssueDocumentScreen),
                    handle: {
                      title: t('Issue Document'),
                      breadcrumb: t('Issue Document'),
                    },
                  },
                  {
                    path: 'issue-documents',
                    element: withSuspense(IssueDocuments, <TableSkeleton />),
                    loader: issueDocumentsLoader,
                    handle: {
                      title: t('Issue Monthly Documents'),
                      breadcrumb: t('Issue Monthly Documents'),
                    },
                  },
                  {
                    path: 'receipts-to-issue',
                    element: withSuspense(ReceiptsToIssue, <PageSkeleton />),
                    handle: {
                      title: t('Receipts to Issue'),
                      breadcrumb: t('Receipts to Issue'),
                    },
                  },
                ],
              },

              // Reports section
              {
                path: 'reports',
                handle: { breadcrumb: t('Reports') },
                children: [
                  {
                    path: 'trial-balance',
                    element: withSuspense(TrialBalanceReport, <ReportSkeleton />),
                    handle: {
                      title: t('Trial Balance Report'),
                      breadcrumb: t('Trial Balance'),
                    },
                  },
                  {
                    path: 'dynamic-report',
                    handle: { breadcrumb: t('Dynamic Report') },
                    children: [
                      {
                        index: true,
                        element: withSuspense(DynamicReport, <ReportSkeleton />),
                        handle: { title: t('Dynamic Report') },
                      },
                      {
                        path: ':templateName',
                        element: withSuspense(DynamicReport, <ReportSkeleton />),
                        handle: {
                          title: t('Dynamic Report'),
                          breadcrumb: (data: { templateName?: string }) =>
                            data?.templateName || t('Template'),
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
                      title: t('VAT Monthly Report'),
                      breadcrumb: t('VAT Monthly'),
                    },
                  },
                  {
                    path: 'profit-and-loss',
                    handle: { breadcrumb: t('Profit & Loss') },
                    children: [
                      {
                        index: true,
                        element: withSuspense(ProfitAndLossReport, <ReportSkeleton />),
                        handle: {
                          title: t('Profit & Loss Report'),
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
                    handle: { breadcrumb: t('Tax') },
                    children: [
                      {
                        index: true,
                        element: withSuspense(TaxReport, <ReportSkeleton />),
                        handle: {
                          title: t('Tax Report'),
                          // the year the report shows: the current one when the URL names none
                          breadcrumb: (_params: Params, { searchParams }: BreadcrumbContext) =>
                            String(
                              parseYearSearchParam(searchParams.get(REPORT_YEAR_PARAM)) ??
                                new Date().getFullYear(),
                            ),
                        },
                      },
                      {
                        // the report as the document that is signed; ranks above `:year`
                        path: 'document',
                        element: withSuspense(TaxAdjustmentDocument, <ReportSkeleton />),
                        handle: {
                          title: t('Tax Adjustment Report'),
                          breadcrumb: t('Signed document'),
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
                      title: t('Depreciation Report'),
                      breadcrumb: t('Depreciation'),
                    },
                  },
                  {
                    path: 'annual-revenue',
                    element: withSuspense(AnnualRevenueReport, <ReportSkeleton />),
                    handle: {
                      title: t('Annual Revenue Report'),
                      breadcrumb: t('Annual Revenue'),
                    },
                  },
                  {
                    path: 'shaam-6111',
                    element: withSuspense(Shaam6111Report, <ReportSkeleton />),
                    handle: {
                      title: t('Shaam 6111 Report'),
                      breadcrumb: t('Shaam 6111'),
                    },
                  },
                  {
                    path: 'authorities',
                    loader: authoritiesLoader,
                    element: withSuspense(Authorities, <ReportSkeleton />),
                    handle: {
                      title: t('Authorities'),
                      breadcrumb: t('Authorities'),
                    },
                  },
                  {
                    path: '1214',
                    handle: { breadcrumb: t('Form 1214') },
                    children: [
                      {
                        index: true,
                        element: withSuspense(Form1214Report, <ReportSkeleton />),
                        handle: { title: t('Form 1214 Report') },
                      },
                      {
                        path: 'signature',
                        element: withSuspense(Form1214Signature, <ReportSkeleton />),
                        handle: {
                          title: t('Form 1214 for signature'),
                          breadcrumb: t('Form for signature'),
                        },
                      },
                    ],
                  },
                  {
                    path: '1322',
                    element: withSuspense(Forms1322Report, <ReportSkeleton />),
                    handle: {
                      title: t('Forms 1322 and 1325'),
                      breadcrumb: t('Forms 1322 and 1325'),
                    },
                  },
                  {
                    path: '1323',
                    element: withSuspense(Form1323Report, <ReportSkeleton />),
                    handle: {
                      title: t('Form 1323'),
                      breadcrumb: t('Form 1323'),
                    },
                  },
                  {
                    path: '1344',
                    element: withSuspense(Form1344Report, <ReportSkeleton />),
                    handle: {
                      title: t('Form 1344'),
                      breadcrumb: t('Form 1344'),
                    },
                  },
                  {
                    path: '901a',
                    element: withSuspense(Form901aReport, <ReportSkeleton />),
                    handle: {
                      title: t('Form 901א'),
                      breadcrumb: t('Form 901א'),
                    },
                  },
                  {
                    path: '973',
                    element: withSuspense(Form973Report, <ReportSkeleton />),
                    handle: {
                      title: t('Form 973'),
                      breadcrumb: t('Form 973'),
                    },
                  },
                  {
                    path: 'financial-statements',
                    // Starts the settings' query without waiting for the screen; see the loader.
                    loader: financialStatementsLoader,
                    shouldRevalidate: shouldRevalidateFinancialStatements,
                    element: withSuspense(FinancialStatements, <ReportSkeleton />),
                    handle: {
                      title: t('Financial Statements'),
                      breadcrumb: t('Financial Statements'),
                    },
                  },
                  {
                    path: 'irs-codes',
                    element: withSuspense(IrsCodesReport, <ReportSkeleton />),
                    handle: {
                      title: t('IRS Codes Report'),
                      breadcrumb: t('IRS Codes'),
                    },
                  },
                  {
                    path: 'yearly-ledger',
                    element: withSuspense(YearlyLedgerReport, <ReportSkeleton />),
                    handle: {
                      title: t('Yearly Ledger Report'),
                      breadcrumb: t('Yearly Ledger'),
                    },
                  },
                  {
                    path: 'corporate-tax-ruling-compliance',
                    handle: { breadcrumb: t('Tax Ruling') },
                    children: [
                      {
                        index: true,
                        element: withSuspense(
                          CorporateTaxRulingComplianceReport,
                          <ReportSkeleton />,
                        ),
                        handle: { title: t('Corporate Tax Ruling Compliance Report') },
                      },
                      {
                        path: ':year',
                        element: withSuspense(
                          CorporateTaxRulingComplianceReport,
                          <ReportSkeleton />,
                        ),
                        handle: {
                          title: t('Corporate Tax Ruling Compliance Report'),
                          breadcrumb: (data: { year?: string }) => data?.year || t('Year'),
                        },
                      },
                    ],
                  },
                  {
                    path: 'balance',
                    // Starts the report's query without waiting for the screen; see the loader.
                    loader: balanceReportLoader,
                    shouldRevalidate: shouldRevalidateBalanceReport,
                    element: withSuspense(BalanceReport, <ReportSkeleton />),
                    handle: {
                      title: t('Balance Report'),
                      breadcrumb: t('Balance'),
                    },
                  },
                  {
                    path: 'cpi-calculator',
                    element: withSuspense(PriceIndexCalculator),
                    handle: {
                      title: t('CPI Linkage Calculator'),
                      breadcrumb: t('CPI Calculator'),
                    },
                  },
                  {
                    path: 'securities-semi-annual',
                    element: withSuspense(SecuritiesSemiAnnualReport, <ReportSkeleton />),
                    handle: {
                      title: t('Securities Semi-Annual Report'),
                      breadcrumb: t('Securities Semi-Annual'),
                    },
                  },
                  {
                    path: 'validate-reports',
                    element: withSuspense(ValidateReportsScreen),
                    handle: {
                      title: t('Validate Reports'),
                      breadcrumb: t('Validate'),
                    },
                  },
                ],
              },

              // Workflows section
              {
                path: 'workflows',
                handle: { breadcrumb: t('Workflows') },
                children: [
                  {
                    path: 'annual-audit',
                    handle: {
                      breadcrumb: t('Annual Audit'),
                    },
                    children: [
                      {
                        index: true,
                        element: withSuspense(AnnualAudit),
                        handle: { title: t('Annual Audit') },
                      },
                      {
                        path: ':year',
                        element: withSuspense(AnnualAudit),
                        handle: {
                          title: (data: { year?: string }) =>
                            data?.year
                              ? t('{year} Annual Audit', { year: data.year })
                              : t('Annual Audit'),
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
                handle: { title: t('Bank Deposits'), breadcrumb: t('Bank Deposits') },
              },
              {
                path: 'accountant-approvals',
                element: withSuspense(AccountantApprovals, <TableSkeleton />),
                handle: { title: t('Accountant Approvals'), breadcrumb: t('Accountant Approvals') },
              },
              {
                path: 'salaries',
                loader: salariesLoader,
                shouldRevalidate: shouldRevalidateEntityScreen,
                element: withSuspense(Salaries, <TableSkeleton />),
                handle: { title: t('Salaries'), breadcrumb: t('Salaries') },
              },
              // People and payroll
              {
                path: 'workers',
                handle: { breadcrumb: t('Workers') },
                children: [
                  {
                    index: true,
                    loader: workersLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(Workers, <TableSkeleton />),
                    handle: { title: t('Workers') },
                  },
                  {
                    path: ':workerId',
                    loader: workerLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(WorkerScreen, <TableSkeleton />),
                    handle: { title: t('Worker'), breadcrumb: t('Worker') },
                  },
                ],
              },
              {
                path: 'payroll',
                handle: { breadcrumb: t('Payroll') },
                children: [
                  {
                    index: true,
                    loader: payrollMonthLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(PayrollScreen, <TableSkeleton />),
                    handle: { title: t('Payroll') },
                  },
                  {
                    path: 'audit',
                    loader: payrollAuditLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(PayrollAuditScreen, <TableSkeleton />),
                    handle: { title: t('Payroll Audit'), breadcrumb: t('Audit') },
                  },
                  {
                    path: ':month',
                    loader: payrollMonthLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(PayrollScreen, <TableSkeleton />),
                    handle: {
                      title: t('Payroll'),
                      breadcrumb: (params: Params) => params.month ?? t('Month'),
                    },
                  },
                ],
              },
              {
                path: 'pensions',
                loader: pensionsLoader,
                shouldRevalidate: shouldRevalidateEntityScreen,
                element: withSuspense(Pensions, <TableSkeleton />),
                handle: { title: t('Pensions'), breadcrumb: t('Pensions') },
              },
              {
                path: 'me/payroll',
                loader: myPayrollLoader,
                shouldRevalidate: shouldRevalidateEntityScreen,
                element: withSuspense(MyPayroll, <TableSkeleton />),
                handle: { title: t('My Payroll'), breadcrumb: t('My Payroll') },
              },
              {
                path: 'me/expenses',
                loader: myExpensesLoader,
                shouldRevalidate: shouldRevalidateEntityScreen,
                element: withSuspense(MyExpenses, <TableSkeleton />),
                handle: { title: t('My Expenses'), breadcrumb: t('My Expenses') },
              },
              {
                path: 'expenses',
                handle: { breadcrumb: t('Employee expenses') },
                children: [
                  {
                    index: true,
                    loader: expensesLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(Expenses, <TableSkeleton />),
                    handle: { title: t('Employee expenses') },
                  },
                  {
                    path: 'settings',
                    loader: expenseSettingsLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(ExpenseSettings, <TableSkeleton />),
                    handle: {
                      title: t('Settings of employee expenses'),
                      breadcrumb: t('Settings'),
                    },
                  },
                ],
              },
              {
                path: 'netsuite',
                handle: { breadcrumb: 'NetSuite' },
                children: [
                  {
                    index: true,
                    loader: netSuiteDocumentsLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(NetSuiteDocuments, <TableSkeleton />),
                    handle: { title: t('Expenses and trips in NetSuite') },
                  },
                  {
                    path: 'payments',
                    loader: netSuitePaymentsLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(NetSuitePayments, <TableSkeleton />),
                    handle: { title: t('Pay open bills'), breadcrumb: t('Pay open bills') },
                  },
                  {
                    path: 'travel-report',
                    loader: netSuiteTravelReportLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(NetSuiteTravelReport, <TableSkeleton />),
                    handle: { title: t('Travel report'), breadcrumb: t('Travel report') },
                  },
                  {
                    path: 'bank-feed',
                    loader: netSuiteBankFeedLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(NetSuiteBankFeed, <TableSkeleton />),
                    handle: { title: t('Bank feed'), breadcrumb: t('Bank feed') },
                  },
                  {
                    path: 'settings',
                    loader: netSuiteSettingsLoader,
                    shouldRevalidate: shouldRevalidateEntityScreen,
                    element: withSuspense(NetSuiteSettings, <TableSkeleton />),
                    handle: { title: t('NetSuite Settings'), breadcrumb: t('Settings') },
                  },
                ],
              },
              {
                path: 'securities',
                handle: { breadcrumb: t('Securities') },
                children: [
                  {
                    index: true,
                    element: withSuspense(Securities, <TableSkeleton />),
                    handle: { title: t('Securities') },
                  },
                  {
                    path: 'year-end-prices',
                    element: withSuspense(SecuritiesYearEndPrices, <TableSkeleton />),
                    handle: { title: t('Year-End Prices'), breadcrumb: t('Year-End Prices') },
                  },
                ],
              },
              {
                path: 'tags',
                element: withSuspense(TagsManager),
                handle: { title: t('Tags'), breadcrumb: t('Tags') },
              },
              {
                path: 'tax-categories',
                handle: { breadcrumb: t('Tax Categories') },
                children: [
                  {
                    index: true,
                    element: withSuspense(TaxCategories),
                    handle: { title: t('Tax Categories') },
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
                        data?.financialEntity?.name ?? t('Tax Category'),
                      breadcrumb: taxCategoryTabBreadcrumb,
                    },
                  },
                  {
                    path: ':taxCategoryId/ledger',
                    element: withSuspense(TaxCategoryLedger, <TableSkeleton />),
                    handle: {
                      title: t('Tax Category Ledger'),
                      breadcrumb: t('Ledger'),
                    },
                  },
                ],
              },
              {
                path: 'sort-codes',
                element: withSuspense(SortCodes),
                handle: { title: t('Sort Codes'), breadcrumb: t('Sort Codes') },
              },
              {
                path: 'classification',
                element: withSuspense(Classification),
                handle: { title: t('Classification'), breadcrumb: t('Classification') },
              },
              {
                path: 'admin',
                element: withSuspense(AdminDashboardScreen, <TableSkeleton />),
                handle: { title: t('Super Admin'), breadcrumb: t('Super Admin') },
              },
              {
                path: 'admin/agent-feedback',
                element: withSuspense(AgentFeedbackScreen, <TableSkeleton />),
                handle: { title: t('Agent Feedback'), breadcrumb: t('Agent Feedback') },
              },
              {
                // The create-tenant form now opens over the dashboard; old links still land on it.
                path: 'admin/create-tenant',
                element: <Navigate to={`${ROUTES.ADMIN.DASHBOARD}?create=1`} replace />,
              },

              {
                path: ROUTES.BACKUP.slice(1),
                element: withSuspense(BackupScreen),
                handle: { title: t('Backup'), breadcrumb: t('Backup') },
              },
              {
                path: ROUTES.ACCOUNT.slice(1),
                element: withSuspense(AccountScreen),
                handle: { title: t('Your account'), breadcrumb: t('Your account') },
              },

              // 404 catch-all
              {
                path: '*',
                element: withSuspense(PageNotFound),
                handle: { title: t('Page Not Found') },
              },
            ],
          },
        ],
      },
    ],
  },
];
