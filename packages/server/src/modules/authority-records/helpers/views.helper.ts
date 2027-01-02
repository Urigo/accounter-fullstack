/**
 * The catalogue of what an authority's systems can show about a business.
 *
 * A "view" is one screen or report that can be exported: the VAT account status by year, query
 * 137 of the income tax collection system, the assessment notice of a year. Each view belongs to
 * one kind of account, and its rows go to one or two of the row tables. A snapshot is one capture
 * of one view on one date.
 *
 * The catalogue is code and not data, because every view has its own check (see
 * `checks.helper.ts`) and its own place in the comparison.
 */

/** A file a business has at an authority. */
export const AUTHORITY_ACCOUNT_KINDS = [
  'VAT',
  'INCOME_TAX',
  'WITHHOLDING',
  'NATIONAL_INSURANCE',
  'COMPANY_RECORD',
] as const;
export type AuthorityAccountKind = (typeof AUTHORITY_ACCOUNT_KINDS)[number];

export type Authority = 'TAX_AUTHORITY' | 'NATIONAL_INSURANCE_INSTITUTE' | 'COMPANIES_REGISTRAR';

export const AUTHORITY_OF_ACCOUNT: Record<AuthorityAccountKind, Authority> = {
  VAT: 'TAX_AUTHORITY',
  INCOME_TAX: 'TAX_AUTHORITY',
  WITHHOLDING: 'TAX_AUTHORITY',
  NATIONAL_INSURANCE: 'NATIONAL_INSURANCE_INSTITUTE',
  COMPANY_RECORD: 'COMPANIES_REGISTRAR',
};

/** The row tables a view's rows can go to. */
export type AuthorityRowTarget = 'BALANCE_LINES' | 'EVENTS' | 'FILINGS' | 'NOTICES' | 'FACTS';

/**
 * STATE: the view shows the whole picture as of its date, so the newest confirmed snapshot
 * replaces the one before it (a balance summary).
 * CUMULATIVE: each export adds to the earlier ones, and rows that appear twice count once
 * (movements since the last export, letters, the reports of a year).
 */
export type AuthorityViewMode = 'STATE' | 'CUMULATIVE';

export const AUTHORITY_VIEW_KEYS = [
  'VAT_BALANCE_BY_TOPIC',
  'VAT_BALANCE_BY_YEAR',
  'VAT_DETAILED_MOVEMENTS',
  'VAT_REPORT_DATA',
  'VAT_REPORT_COLLECTION',
  'VAT_DEALER_DETAILS',
  'INCOME_TAX_ACCOUNT_STATUS',
  'INCOME_TAX_YEAR_MOVEMENTS',
  'INCOME_TAX_ADVANCES',
  'INCOME_TAX_PAYMENTS',
  'INCOME_TAX_ANNUAL_REPORTS',
  'INCOME_TAX_FILED_1214',
  'INCOME_TAX_ASSESSMENT_NOTICE',
  'INCOME_TAX_FILED_6111',
  'INCOME_TAX_LETTERS',
  'INCOME_TAX_FILE_DETAILS',
  'WITHHOLDING_ACCOUNT_STATUS',
  'WITHHOLDING_PERIOD_REPORTS',
  'WITHHOLDING_REPORTING_CHARACTERISTICS',
  'WITHHOLDING_FILE_DETAILS',
  'WITHHOLDING_ANNUAL_REPORTS',
  'WITHHOLDING_DIVIDENDS',
  'WITHHOLDING_FOREIGN_TRANSFER_CERTIFICATES',
  'NATIONAL_INSURANCE_ACCOUNT_STATUS',
  'NATIONAL_INSURANCE_PERIOD_REPORTS',
  'COMPANY_REGISTRY_RECORD',
] as const;
export type AuthorityViewKey = (typeof AUTHORITY_VIEW_KEYS)[number];

/** How a view gets into Accounter. */
export type AuthorityViewSource = 'REPRESENTATIVE_EXPORT' | 'OPEN_DATA';

export interface AuthorityViewDefinition {
  key: AuthorityViewKey;
  accountKind: AuthorityAccountKind;
  targets: readonly AuthorityRowTarget[];
  mode: AuthorityViewMode;
  /** what the view is called, for a person who has to find it */
  title: string;
  /** the system and the query or screen it is exported from */
  location: string;
  /** how it leaves the authority's system */
  exportFormat: string;
  source: AuthorityViewSource;
  /**
   * Days after which the newest confirmed snapshot is too old and a new export is due. Null for
   * a view that is only exported when something happens (a dividend, a new assessment).
   */
  maxAgeDays: number | null;
  /** the first export covers every year since the file was opened */
  needsHistory: boolean;
  /**
   * False while nobody has seen a real export of this view: its fields are taken from the name
   * of the query, and the first export has to confirm them.
   */
  shapeConfirmed: boolean;
}

/** A quarter, with a few days for the export to be made. */
const QUARTER = 100;
const YEAR = 380;

const EXPORT: AuthorityViewSource = 'REPRESENTATIVE_EXPORT';

export const AUTHORITY_VIEWS: readonly AuthorityViewDefinition[] = [
  {
    key: 'VAT_BALANCE_BY_TOPIC',
    accountKind: 'VAT',
    targets: ['BALANCE_LINES'],
    mode: 'STATE',
    title: 'VAT balance summary, by topic',
    location: 'VAT system, account status, balance summary for the dealer, by-topic tab',
    exportFormat: 'Browser print to PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'VAT_BALANCE_BY_YEAR',
    accountKind: 'VAT',
    targets: ['BALANCE_LINES'],
    mode: 'STATE',
    title: 'VAT balance summary, by year',
    location: 'VAT system, account status, balance summary for the dealer, by-year tab',
    exportFormat: 'Browser print to PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'VAT_DETAILED_MOVEMENTS',
    accountKind: 'VAT',
    targets: ['EVENTS'],
    mode: 'CUMULATIVE',
    title: 'VAT detailed movements',
    location: 'VAT system, account status, debit and credit movements, from the last export on',
    exportFormat: 'PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: true,
    shapeConfirmed: true,
  },
  {
    key: 'VAT_REPORT_DATA',
    accountKind: 'VAT',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'VAT reports by period, report details',
    location: 'VAT system, dealer details, reports summary (ESNA), report details',
    exportFormat: 'PDF, one per year',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: true,
    shapeConfirmed: true,
  },
  {
    key: 'VAT_REPORT_COLLECTION',
    accountKind: 'VAT',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'VAT reports by period, collection',
    location: 'VAT system, dealer details, reports summary (ESNA), collection',
    exportFormat: 'PDF, one per year',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: true,
    shapeConfirmed: true,
  },
  {
    key: 'VAT_DEALER_DETAILS',
    accountKind: 'VAT',
    targets: ['FACTS'],
    mode: 'STATE',
    title: 'VAT dealer details and reporting characteristics',
    location: 'VAT system, dealer details, all tabs',
    exportFormat: 'Print button',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'INCOME_TAX_ACCOUNT_STATUS',
    accountKind: 'INCOME_TAX',
    targets: ['BALANCE_LINES'],
    mode: 'STATE',
    title: 'Income tax account status (query 137), summary',
    location: 'Income tax collection system, query 137',
    exportFormat: 'Browser save as PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'INCOME_TAX_YEAR_MOVEMENTS',
    accountKind: 'INCOME_TAX',
    targets: ['EVENTS'],
    mode: 'CUMULATIVE',
    title: 'Income tax account status (query 137), one year, history view',
    location:
      'Income tax collection system, query 137, click the year. For each year with a balance or a new event',
    exportFormat: 'Browser save as PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: true,
    shapeConfirmed: true,
  },
  {
    key: 'INCOME_TAX_ADVANCES',
    accountKind: 'INCOME_TAX',
    targets: ['FILINGS', 'FACTS'],
    mode: 'CUMULATIVE',
    title: 'Income tax advances (query 134)',
    location: 'Income tax collection system, query 134',
    exportFormat: 'Excel download',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: false,
  },
  {
    key: 'INCOME_TAX_PAYMENTS',
    accountKind: 'INCOME_TAX',
    targets: ['EVENTS'],
    mode: 'CUMULATIVE',
    title: 'Income tax detail of payments (query 170)',
    location: 'Income tax collection system, query 170',
    exportFormat: 'Browser save as PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: false,
  },
  {
    key: 'INCOME_TAX_ANNUAL_REPORTS',
    accountKind: 'INCOME_TAX',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'Annual reports of the file (query 157)',
    location: 'Income tax collection system, query 157',
    exportFormat: 'Browser save as PDF',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: true,
    shapeConfirmed: false,
  },
  {
    key: 'INCOME_TAX_FILED_1214',
    accountKind: 'INCOME_TAX',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'The filed annual report (form 1214) with its list of documents',
    location: 'Annual report system (1214), display file of a filed report',
    exportFormat: 'PDF',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: true,
    shapeConfirmed: true,
  },
  {
    key: 'INCOME_TAX_ASSESSMENT_NOTICE',
    accountKind: 'INCOME_TAX',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'Assessment notice of a year',
    location: 'Annual report system (1214), display assessment notice',
    exportFormat: 'PDF',
    source: EXPORT,
    maxAgeDays: null,
    needsHistory: true,
    shapeConfirmed: true,
  },
  {
    key: 'INCOME_TAX_FILED_6111',
    accountKind: 'INCOME_TAX',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'The transmitted financial statements (form 6111), full version',
    location: 'Financial statements system (6111)',
    exportFormat: 'PDF',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: true,
    shapeConfirmed: true,
  },
  {
    key: 'INCOME_TAX_LETTERS',
    accountKind: 'INCOME_TAX',
    targets: ['NOTICES'],
    mode: 'CUMULATIVE',
    title: 'Letters the Tax Authority issued (query 116)',
    location: 'Income tax collection system, query 116',
    exportFormat: 'Browser save as PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'INCOME_TAX_FILE_DETAILS',
    accountKind: 'INCOME_TAX',
    targets: ['FACTS'],
    mode: 'STATE',
    title: 'Income tax file details (query 181)',
    location: 'Income tax collection system, query 181, all tabs',
    exportFormat: 'Browser save as PDF',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'WITHHOLDING_ACCOUNT_STATUS',
    accountKind: 'WITHHOLDING',
    targets: ['BALANCE_LINES'],
    mode: 'STATE',
    title: 'Withholding account status (query 137)',
    location: 'Withholding system, query 137',
    exportFormat: 'PDF',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'WITHHOLDING_PERIOD_REPORTS',
    accountKind: 'WITHHOLDING',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'Withholding reports of a year (query 161)',
    location: 'Withholding system, query 161',
    exportFormat: 'Print',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: true,
    shapeConfirmed: false,
  },
  {
    key: 'WITHHOLDING_REPORTING_CHARACTERISTICS',
    accountKind: 'WITHHOLDING',
    targets: ['FACTS'],
    mode: 'STATE',
    title: 'Withholding reporting characteristics (query 134)',
    location: 'Withholding system, query 134',
    exportFormat: 'Print',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: false,
    shapeConfirmed: false,
  },
  {
    key: 'WITHHOLDING_FILE_DETAILS',
    accountKind: 'WITHHOLDING',
    targets: ['FACTS'],
    mode: 'STATE',
    title: 'Withholding file details',
    location: 'Withholding system, file details',
    exportFormat: 'Print',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'WITHHOLDING_ANNUAL_REPORTS',
    accountKind: 'WITHHOLDING',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'Annual withholding reports (query 151) and the tracking of forms 126 and 856',
    location: 'Withholding system, query 151',
    exportFormat: 'Print',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: false,
    shapeConfirmed: false,
  },
  {
    key: 'WITHHOLDING_DIVIDENDS',
    accountKind: 'WITHHOLDING',
    targets: ['EVENTS'],
    mode: 'CUMULATIVE',
    title: 'Withholding on dividends (query 478)',
    location: 'Withholding system, query 478',
    exportFormat: 'Print',
    source: EXPORT,
    maxAgeDays: null,
    needsHistory: false,
    shapeConfirmed: false,
  },
  {
    key: 'WITHHOLDING_FOREIGN_TRANSFER_CERTIFICATES',
    accountKind: 'WITHHOLDING',
    targets: ['NOTICES'],
    mode: 'CUMULATIVE',
    title: 'Certificates for transfers abroad, for the year',
    location: "Representatives' portal, certificates",
    exportFormat: 'Print',
    source: EXPORT,
    maxAgeDays: YEAR,
    needsHistory: false,
    shapeConfirmed: true,
  },
  {
    key: 'NATIONAL_INSURANCE_ACCOUNT_STATUS',
    accountKind: 'NATIONAL_INSURANCE',
    targets: ['BALANCE_LINES'],
    mode: 'STATE',
    title: 'National Insurance employer account statement',
    location: "National Insurance, the representatives' system or the employers' site",
    exportFormat: 'Not known yet',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: false,
  },
  {
    key: 'NATIONAL_INSURANCE_PERIOD_REPORTS',
    accountKind: 'NATIONAL_INSURANCE',
    targets: ['FILINGS'],
    mode: 'CUMULATIVE',
    title: 'National Insurance monthly employer reports (form 102)',
    location: "National Insurance, the representatives' system or the employers' site",
    exportFormat: 'Not known yet',
    source: EXPORT,
    maxAgeDays: QUARTER,
    needsHistory: false,
    shapeConfirmed: false,
  },
  {
    key: 'COMPANY_REGISTRY_RECORD',
    accountKind: 'COMPANY_RECORD',
    targets: ['FACTS'],
    mode: 'STATE',
    title: 'Companies Registrar record',
    location: 'Open data of the Companies Registrar, fetched by Accounter',
    exportFormat: 'Fetched automatically',
    source: 'OPEN_DATA',
    maxAgeDays: 35,
    needsHistory: false,
    shapeConfirmed: true,
  },
];

const VIEW_BY_KEY = new Map(AUTHORITY_VIEWS.map(view => [view.key, view]));

export function isAuthorityViewKey(key: string): key is AuthorityViewKey {
  return VIEW_BY_KEY.has(key as AuthorityViewKey);
}

export function getAuthorityView(key: string): AuthorityViewDefinition {
  const view = VIEW_BY_KEY.get(key as AuthorityViewKey);
  if (!view) {
    throw new Error(`Unknown authority view "${key}"`);
  }
  return view;
}

export function viewsOfAccount(kind: AuthorityAccountKind): AuthorityViewDefinition[] {
  return AUTHORITY_VIEWS.filter(view => view.accountKind === kind);
}

/** The forms a filing row can be of. */
export const AUTHORITY_FILING_FORMS = [
  'VAT_PERIODIC',
  'INCOME_TAX_ADVANCE',
  'ANNUAL_REPORT_1214',
  'ASSESSMENT',
  'FINANCIAL_STATEMENTS_6111',
  'WITHHOLDING_102',
  'WITHHOLDING_126',
  'WITHHOLDING_856',
  'NATIONAL_INSURANCE_102',
] as const;
export type AuthorityFilingForm = (typeof AUTHORITY_FILING_FORMS)[number];

/** The forms each filings view may hold. */
export const FORMS_OF_VIEW: Partial<Record<AuthorityViewKey, readonly AuthorityFilingForm[]>> = {
  VAT_REPORT_DATA: ['VAT_PERIODIC'],
  VAT_REPORT_COLLECTION: ['VAT_PERIODIC'],
  INCOME_TAX_ADVANCES: ['INCOME_TAX_ADVANCE'],
  INCOME_TAX_ANNUAL_REPORTS: ['ANNUAL_REPORT_1214'],
  INCOME_TAX_FILED_1214: ['ANNUAL_REPORT_1214'],
  INCOME_TAX_ASSESSMENT_NOTICE: ['ASSESSMENT'],
  INCOME_TAX_FILED_6111: ['FINANCIAL_STATEMENTS_6111'],
  WITHHOLDING_PERIOD_REPORTS: ['WITHHOLDING_102'],
  WITHHOLDING_ANNUAL_REPORTS: ['WITHHOLDING_126', 'WITHHOLDING_856'],
  NATIONAL_INSURANCE_PERIOD_REPORTS: ['NATIONAL_INSURANCE_102'],
};
