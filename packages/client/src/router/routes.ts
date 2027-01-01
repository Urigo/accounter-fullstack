/**
 * Type-safe route definitions for the application
 *
 * Usage:
 * - navigate(ROUTES.CHARGES.DETAIL('charge-123'))
 * - <Link to={ROUTES.REPORTS.TAX(2024)}>Tax Report</Link>
 */

import type { z } from 'zod';
import { BUSINESSES_FILTER_PARAM } from '@/components/businesses/businesses-filters/constants.js';
import type { BusinessesPageFilter } from '@/components/businesses/businesses-filters/schema.js';
import { editAccountSearch } from '@/components/financial-accounts/account-link-params.js';
import type { DynamicReportFiltersType } from '@/components/reports/dynamic-report/index.js';
import type { TrialBalanceReportFilters } from '@/components/reports/trial-balance-report/trial-balance-report-filters.js';
import { DEPRECIATION_REPORT_FILTERS_QUERY_PARAM } from '@/components/screens/reports/depreciation-report/depreciation-report-filters-utils.js';
import { TAX_CATEGORIES_USED_IN_YEAR_PARAM } from '@/components/tax-categories/table-state.js';
import type { ChargeFilter } from '@/gql/graphql.js';
import type { DepreciationReportFilter } from '@/gql/schema-types.js';
import { isObjectEmpty } from '@/helpers/form.js';
import { t } from '../i18n/index.js';

export function encodeFilters(filter?: Record<string, unknown> | null): string | null {
  return !filter || isObjectEmpty(filter) ? null : encodeURIComponent(JSON.stringify(filter));
}

function isUnsetFilterValue(value: unknown): boolean {
  return value == null || value === '' || (Array.isArray(value) && value.length === 0);
}

/**
 * The canonical form of a filter: top-level keys sorted, unset values (nullish, blank, empty
 * lists) dropped. `encodeFilters` output depends on key order, so filters should go through this
 * before they are stored — two equal filters then encode to the same URL string, and don't push
 * an extra history entry or re-run a query.
 */
export function normalizeFilter<T extends object>(filter: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(filter)
      .filter(([, value]) => !isUnsetFilterValue(value))
      // Object keys are unique, so no two compare equal.
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  ) as Partial<T>;
}

/** Whether two filters are the same, regardless of key order or unset values. */
export function areFiltersEqual<T extends object>(a: T, b: T): boolean {
  return JSON.stringify(normalizeFilter(a)) === JSON.stringify(normalizeFilter(b));
}

/**
 * Reads a filter back from its `encodeFilters` URL parameter.
 *
 * The parameter is untrusted (a stale or hand-edited link), so anything that doesn't parse —
 * malformed JSON, a wrong shape — falls back to no filter rather than to an error page. Unset
 * values are dropped before validation, so a `null` doesn't fail an `.optional()` field.
 */
export function decodeFilters<T extends object>(
  param: string | null | undefined,
  schema: z.ZodType<T>,
  normalize: (filter: T) => Partial<T> = normalizeFilter,
): Partial<T> {
  if (!param) {
    return {};
  }
  try {
    const raw: unknown = JSON.parse(decodeURIComponent(param));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {};
    }
    const parsed = schema.safeParse(normalizeFilter(raw));
    return parsed.success ? normalize(parsed.data) : {};
  } catch {
    return {};
  }
}

export function getAllChargesParams(filter?: ChargeFilter | null, page?: number): string {
  const params = new URLSearchParams();
  if (page) {
    params.append('page', String(page));
  }

  const chargesFilters = encodeFilters(filter);
  if (chargesFilters) {
    // Add it as a single encoded parameter
    params.append('chargesFilters', chargesFilters);
  }

  const queryParams = params.size > 0 ? `?${params}` : '/';
  return queryParams;
}

function getDynamicReportParams(filter?: DynamicReportFiltersType | null): string {
  const params = new URLSearchParams();
  if (filter?.fromDate) params.set('from', filter.fromDate);
  if (filter?.toDate) params.set('to', filter.toDate);
  if (filter?.ownerIds?.[0]) params.set('owner', filter.ownerIds[0]);
  if (filter?.isShowZeroedAccounts) params.set('zeroed', '1');
  if (filter?.templateName) params.set('template', filter?.templateName);
  return params.size > 0 ? `?${params}` : '';
}

function getDepreciationReportParams(filter?: DepreciationReportFilter | null): string {
  const params = new URLSearchParams();
  const encoded = encodeFilters(filter);
  if (encoded) {
    params.append(DEPRECIATION_REPORT_FILTERS_QUERY_PARAM, encoded);
  }
  return params.size > 0 ? `?${params}` : '';
}

/**
 * The search params of the yearly reports that compare a report year with reference years (the
 * tax report and the profit and loss report): `?year=2024&referenceYear=2022&referenceYear=2023`
 */
export const REPORT_YEAR_PARAM = 'year';
export const REPORT_REFERENCE_YEAR_PARAM = 'referenceYear';

export function getReportYearsSearchParams(
  year?: number,
  referenceYears: readonly number[] = [],
): URLSearchParams {
  const params = new URLSearchParams();
  if (year) {
    params.set(REPORT_YEAR_PARAM, String(year));
  }
  for (const referenceYear of referenceYears) {
    if (referenceYear !== year) {
      params.append(REPORT_REFERENCE_YEAR_PARAM, String(referenceYear));
    }
  }
  return params;
}

function getReportYearsHref(
  path: string,
  year?: number,
  referenceYears?: readonly number[],
): string {
  const params = getReportYearsSearchParams(year, referenceYears);
  return params.size > 0 ? `${path}?${params}` : path;
}

function getTrialBalanceReportHref(filter?: TrialBalanceReportFilters | null): string {
  const params = new URLSearchParams();

  const trialBalanceReportFilters = encodeFilters(filter);
  if (trialBalanceReportFilters) {
    // Add it as a single encoded parameter
    params.append('trialBalanceReportFilters', trialBalanceReportFilters);
  }

  const queryParams = params.size > 0 ? `?${params}` : '';
  return queryParams;
}

/** The `?tab=` values of the tax category page */
export const TAX_CATEGORY_TABS = ['details', 'charges', 'ledger', 'balance', 'businesses'] as const;
export type TaxCategoryTab = (typeof TAX_CATEGORY_TABS)[number];

/** The tab the tax category page shows for a missing or unknown `?tab=` */
export const TAX_CATEGORY_DEFAULT_TAB: TaxCategoryTab = 'details';

/** What the tax category page's tabs and its breadcrumb call each tab */
export const TAX_CATEGORY_TAB_LABELS: Record<TaxCategoryTab, string> = {
  details: t('Details'),
  charges: t('Charges'),
  ledger: t('Ledger'),
  balance: t('Balance'),
  businesses: t('Businesses'),
};

/** The `?tab=` values of the business page */
export const BUSINESS_TABS = [
  'contact',
  'config',
  'charges',
  'transactions',
  'documents',
  'ledger',
  'balance',
  'charts',
  'security',
  'contracts',
  'integrations',
  'accounts',
  'admin',
  'admin-config',
] as const;
export type BusinessTab = (typeof BUSINESS_TABS)[number];

/** The tab the business page shows for a missing, unknown or disabled `?tab=` */
export const BUSINESS_DEFAULT_TAB: BusinessTab = 'contact';

/** What the business page's tabs and its breadcrumb call each tab */
export const BUSINESS_TAB_LABELS: Record<BusinessTab, string> = {
  contact: t('Contact'),
  config: t('Config'),
  charges: t('Charges'),
  transactions: t('Transactions'),
  documents: t('Documents'),
  ledger: t('Ledger'),
  balance: t('Balance'),
  charts: t('Charts'),
  security: t('Security'),
  contracts: t('Contracts'),
  integrations: t('Integrations'),
  accounts: t('Accounts'),
  admin: t('Admin'),
  'admin-config': t('Admin Config'),
};

/** The `?tab=` values of a worker's page */
export const WORKER_TABS = [
  'profile',
  'terms',
  'funds',
  'tax',
  'inputs',
  'leave',
  'payslips',
  'pension',
] as const;
export type WorkerTab = (typeof WORKER_TABS)[number];
export const WORKER_DEFAULT_TAB: WorkerTab = 'profile';
export const WORKER_TAB_LABELS: Record<WorkerTab, string> = {
  profile: t('Profile'),
  terms: t('Employment terms'),
  funds: t('Funds'),
  tax: t('Tax profile'),
  inputs: t('Monthly inputs'),
  leave: t('Leave balances'),
  payslips: t('Payslips'),
  pension: t('Pension'),
};

export type FinancialEntityTypename =
  'LtdFinancialEntity' | 'PersonalFinancialEntity' | 'TaxCategory';

/**
 * What it takes to link to a financial entity. `__typename` is required but may be `undefined` on
 * purpose: a query that forgets to select it is a type error, and an unknown type falls back to the
 * business page (which redirects a tax category to its own page).
 */
export type FinancialEntityRef = { id: string; __typename: FinancialEntityTypename | undefined };

/** A financial entity to link to, with the name to show for it. */
export type NamedFinancialEntityRef = FinancialEntityRef & { name: string };

/** The page of a financial entity: a tax category has its own, every other entity is a business. */
export function getFinancialEntityHref({ id, __typename }: FinancialEntityRef): string {
  return __typename === 'TaxCategory'
    ? ROUTES.TAX_CATEGORIES.DETAIL(id)
    : ROUTES.BUSINESSES.DETAIL(id);
}

export const ROUTES = {
  /** Public landing page. Logged-out visitors land here; see `LandingRoute`. */
  HOME: '/',
  /** The landing page in English. Keep in step with `LANDING_PATHS` in `landing-seo.ts`. */
  HOME_EN: '/en',
  /**
   * First screen inside the app shell. `HOME` is the marketing page now, so
   * anything that means "send the user into the app" points here instead.
   * Keep in sync with `CHARGES.ROOT`.
   */
  APP_HOME: '/charges',
  LOGIN: '/login',
  /** Takes the code of an account that asks for one. The server writes it too: `sign-in-plugin.ts`. */
  SECOND_STEP: '/login#second-step',
  /** Where an emailed sign-in link leads. The server writes the address: `email.provider.ts`. */
  SIGN_IN_EMAIL: '/sign-in/email',
  /** The end of a sign-in made in a tab of its own, for a page that waits in another. */
  SIGNED_IN: '/signed-in',
  /** How the signed-in person signs in, where they are signed in, and what acts for them. */
  ACCOUNT: '/account',
  /** Where an assistant sends the person to let it into their books. */
  CONNECT: (uid = ':uid') => `/connect/${uid}`,
  WELCOME: '/welcome',
  /** `ACCOUNT` for somebody who is in no business, and so has no app around it. */
  WELCOME_ACCOUNT: '/welcome/account',
  ACCEPT_INVITATION: (token = ':token') => `/accept-invitation/${token}`,
  /** Leads on to a file, after signing in. The server writes the address: `files-plugin.ts`. */
  FILE: (fileId = ':fileId') => `/files/${fileId}`,
  NETWORK_ERROR: '/network-error',

  CHARGES: {
    ROOT: '/charges',
    ALL: (filter?: ChargeFilter | null, page?: number) =>
      `/charges${getAllChargesParams(filter, page)}`,
    MISSING_INFO: '/charges/missing-info',
    LEDGER_VALIDATION: '/charges/ledger-validation',
    MATCHING: '/charges/matching',
    /** The Discussions page: the open issues, or with `tab` every discussion. */
    DISCUSSIONS: (tab?: 'open' | 'all') =>
      tab && tab !== 'open' ? `/charges/discussions?tab=${tab}` : '/charges/discussions',
    MANUAL_AUTOMATIONS: '/charges/manual-automations',
    DETAIL: (chargeId: string) => `/charges/${chargeId}`,
  },

  BUSINESSES: {
    ROOT: '/businesses',
    ALL: '/businesses',
    LEDGER: '/businesses/ledger',
    CONTRACTS: '/businesses/contracts',
    TRANSFER_BENEFICIARIES: '/businesses/transfer-beneficiaries',
    /** The directory opened with `filter` already applied */
    FILTERED: (filter: BusinessesPageFilter): string => {
      const encoded = encodeFilters(normalizeFilter(filter));
      // Like the other filter links, the page reads this param as an `encodeFilters` string, so
      // `URLSearchParams` encodes it a second time on purpose
      return encoded
        ? `/businesses?${new URLSearchParams({ [BUSINESSES_FILTER_PARAM]: encoded })}`
        : '/businesses';
    },
    DETAIL: (businessId: string) => `/businesses/${businessId}`,
    DETAIL_LEDGER: (businessId: string) => `/businesses/${businessId}/ledger`,
    DETAIL_TAB: (businessId: string, tab: string) => `/businesses/${businessId}?tab=${tab}`,
    /**
     * The owner's accounts tab, opening the account's edit dialog. With `currency`, the dialog
     * starts with a row for that currency, so only its tax category is left to choose.
     */
    EDIT_FINANCIAL_ACCOUNT: (businessId: string, accountId: string, currency?: string) =>
      `/businesses/${businessId}?${editAccountSearch(accountId, currency ? [currency] : [])}`,
    AUTH_MANAGEMENT: (businessId: string) => `/businesses/${businessId}/auth-management`,
  },

  BUSINESS_TRIPS: {
    ROOT: '/business-trips',
    ALL: '/business-trips',
    DETAIL: (businessTripId: string) => `/business-trips/${businessTripId}`,
    /** One traveller's part of a trip, as the report of a trip abroad states it. */
    TRAVELLER_REPORT: (businessTripId: string, attendeeId: string) =>
      `/business-trips/${businessTripId}/travellers/${attendeeId}`,
  },

  DOCUMENTS: {
    ROOT: '/documents',
    ALL: '/documents',
    ISSUE_DOCUMENT: '/documents/issue-document',
    ISSUE_DOCUMENTS: '/documents/issue-documents',
    /** What clients are billed for `month` (`yyyy-MM`) */
    ISSUE_DOCUMENTS_FOR: (month: string) => `/documents/issue-documents?month=${month}`,
    /** The income waiting for a receipt, oldest first; `openNext` opens the first one's preview */
    RECEIPTS_TO_ISSUE: (openNext?: boolean) =>
      openNext ? '/documents/receipts-to-issue?open=next' : '/documents/receipts-to-issue',
  },

  REPORTS: {
    ROOT: '/reports',
    TRIAL_BALANCE: (filter?: TrialBalanceReportFilters | null) =>
      `/reports/trial-balance${getTrialBalanceReportHref(filter)}`,
    DYNAMIC_REPORT: (filter?: DynamicReportFiltersType | null) =>
      `/reports/dynamic-report${getDynamicReportParams(filter)}`,
    VAT_MONTHLY: '/reports/vat-monthly',
    /** The VAT report of one month, `yyyy-MM` */
    VAT_MONTHLY_MONTH: (month: string) => `/reports/vat-monthly/${month}`,
    PROFIT_AND_LOSS: (year?: number, referenceYears?: readonly number[]) =>
      getReportYearsHref('/reports/profit-and-loss', year, referenceYears),
    TAX: (year?: number, referenceYears?: readonly number[]) =>
      getReportYearsHref('/reports/tax', year, referenceYears),
    /** The tax adjustment report as the document that is signed: covering letter and table */
    TAX_DOCUMENT: (year?: number) =>
      year ? `/reports/tax/document?year=${year}` : '/reports/tax/document',
    DEPRECIATION: (filter?: DepreciationReportFilter | null) =>
      `/reports/depreciation${getDepreciationReportParams(filter)}`,
    SHAAM_6111: '/reports/shaam-6111',
    FORM_1214: (year?: number) => (year ? `/reports/1214?year=${year}` : '/reports/1214'),
    /** The official form 1214 to sign, filled in from the transmission file */
    FORM_1214_SIGNATURE: (year: number) => `/reports/1214/signature?year=${year}`,
    /**
     * Forms 1322 and 1325, gains of traded securities (`components/screens/reports/forms-1322-report/`).
     * Like 1214, the year is a query parameter and the owner is the active business.
     */
    FORMS_1322: (year?: number) => (year ? `/reports/1322?year=${year}` : '/reports/1322'),
    /**
     * Form 1323, income from abroad (`components/screens/reports/form-1323-report/`).
     * Like 1214, the year is a query parameter and the owner is the active business.
     */
    FORM_1323: (year?: number) => (year ? `/reports/1323?year=${year}` : '/reports/1323'),
    /**
     * Form 1344, losses carried forward (`components/screens/reports/form-1344-report/`).
     * Like 1214, the year is a query parameter and the owner is the active business.
     */
    FORM_1344: (year?: number) => (year ? `/reports/1344?year=${year}` : '/reports/1344'),
    /**
     * Form 901א (`components/screens/reports/form-901a-report/`).
     * Like 1214 and SHAAM 6111, the year is a query parameter and the owner is the active business.
     */
    FORM_901A: (year?: number) => (year ? `/reports/901a?year=${year}` : '/reports/901a'),
    /**
     * Form 973 (`components/screens/reports/form-973-report/`).
     * Like 901א, the year is a query parameter and the owner is the active business.
     */
    FORM_973: (year?: number) => (year ? `/reports/973?year=${year}` : '/reports/973'),
    /**
     * The annual financial statements (`components/screens/reports/financial-statements/`).
     * Like 973, the year is a query parameter and the owner is the active business.
     */
    FINANCIAL_STATEMENTS: (year?: number) =>
      year ? `/reports/financial-statements?year=${year}` : '/reports/financial-statements',
    IRS_CODES: '/reports/irs-codes',
    YEARLY_LEDGER: '/reports/yearly-ledger',
    ANNUAL_REVENUE: '/reports/annual-revenue',
    CORPORATE_TAX_RULING_COMPLIANCE: (year?: number) =>
      year
        ? `/reports/corporate-tax-ruling-compliance/${year}`
        : '/reports/corporate-tax-ruling-compliance',
    BALANCE: '/reports/balance',
    CPI_CALCULATOR: '/reports/cpi-calculator',
    SECURITIES_SEMI_ANNUAL: '/reports/securities-semi-annual',
    VALIDATE_REPORTS: '/reports/validate-reports',
  },

  BANK_DEPOSITS: {
    ROOT: '/bank-deposits',
    ALL: '/bank-deposits',
  },

  WORKFLOWS: {
    ROOT: '/workflows',
    ANNUAL_AUDIT: (year?: number) =>
      year ? `/workflows/annual-audit/${year}` : '/workflows/annual-audit',
  },

  ACCOUNTANT_APPROVALS: '/accountant-approvals',

  /** A copy of everything a business has in Accounter, to download. */
  BACKUP: '/backup',
  SALARIES: '/salaries',

  /** Everyone the business pays, and each one's terms, funds, tax profile and payslips */
  WORKERS: {
    ALL: '/workers',
    DETAIL: (workerId: string, tab?: WorkerTab) =>
      `/workers/${workerId}${tab && tab !== WORKER_DEFAULT_TAB ? `?tab=${tab}` : ''}`,
  },
  PAYROLL: {
    ROOT: '/payroll',
    /** The review screen of one month (`YYYY-MM`) */
    MONTH: (month: string) => `/payroll/${month}`,
    AUDIT: (fromMonth?: string, toMonth?: string) => {
      const params = new URLSearchParams();
      if (fromMonth) params.set('from', fromMonth);
      if (toMonth) params.set('to', toMonth);
      return params.size > 0 ? `/payroll/audit?${params}` : '/payroll/audit';
    },
  },
  PENSIONS: (year?: number) => (year ? `/pensions?year=${year}` : '/pensions'),
  /** An employee's own payroll (self-service) */
  MY_PAYROLL: '/me/payroll',
  /** An employee's own expenses, and those of the people they manage */
  MY_EXPENSES: '/me/expenses',
  /** What employees paid for the business, for whoever keeps the books */
  EXPENSES: {
    ROOT: '/expenses',
    SETTINGS: '/expenses/settings',
  },
  /** A business that keeps its books in NetSuite */
  NETSUITE: {
    ROOT: '/netsuite',
    PAYMENTS: '/netsuite/payments',
    TRAVEL_REPORT: '/netsuite/travel-report',
    BANK_FEED: '/netsuite/bank-feed',
    SETTINGS: '/netsuite/settings',
  },
  SECURITIES: '/securities',
  /** The 31/12 prices of the Marketable securities held at the end of `year`, for fair value */
  SECURITIES_YEAR_END_PRICES: (year?: number) =>
    year ? `/securities/year-end-prices?year=${year}` : '/securities/year-end-prices',
  TAGS: '/tags',
  TAX_CATEGORIES: {
    ROOT: '/tax-categories',
    ALL: '/tax-categories',
    /** The directory narrowed to the tax categories in a ledger record of `year` */
    USED_IN_YEAR: (year: number) =>
      `/tax-categories?${new URLSearchParams({ [TAX_CATEGORIES_USED_IN_YEAR_PARAM]: String(year) })}`,
    DETAIL: (taxCategoryId: string, tab?: TaxCategoryTab) =>
      `/tax-categories/${taxCategoryId}${tab ? `?tab=${tab}` : ''}`,
    DETAIL_LEDGER: (taxCategoryId: string) => `/tax-categories/${taxCategoryId}/ledger`,
  },
  FINANCIAL_ENTITIES: {
    DETAIL: (entity: FinancialEntityRef) => getFinancialEntityHref(entity),
  },
  SORT_CODES: '/sort-codes',
  CLASSIFICATION: '/classification',

  ADMIN: {
    /** Super-admin only: every tenant on the platform, and creating new ones. */
    DASHBOARD: '/admin',
    /** Former home of the create-tenant form; redirects to the dashboard with the form open. */
    CREATE_TENANT: '/admin/create-tenant',
    /** Super-admin only: the feedback agents sent through the API, and its triage. */
    AGENT_FEEDBACK: '/admin/agent-feedback',
  },
} as const;

/**
 * Type helper to extract all valid route paths
 */
export type RoutePath = string;

/**
 * Helper to check if a path matches a route pattern
 */
export function matchesRoute(currentPath: string, routePattern: string): boolean {
  // Simple matcher - can be enhanced with path-to-regexp if needed
  const pattern = routePattern.replace(/:[^/]+/g, '[^/]+');
  const regex = new RegExp(`^${pattern}$`);
  return regex.test(currentPath);
}
