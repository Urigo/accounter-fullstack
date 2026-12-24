import type {
  AccountantStatus,
  Shaam6111Data,
  VatReportFilter,
} from '../../__generated__/types.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { IGetChargesByIdsResult } from '../charges/types.js';
import type { IGetLedgerRecordsByDatesResult } from '../ledger/types.js';
import type { DepreciationReportData } from './helpers/depreciation-report-data.helper.js';
import type { Shaam6111Issue } from './helpers/shaam6111-computation.helper.js';
import type {
  IncompleteVatReportDocument,
  RawVatReportRecord,
} from './helpers/vat-report.helper.js';

export type { currency } from './__generated__/balance-report.types.js';
export type * from './__generated__/types.js';
export type * from './__generated__/dynamic-report.types.js';
export type * from './__generated__/dynamic-report-comments.types.js';
export type * from './__generated__/balance-report.types.js';
export type * from './__generated__/vat-report.types.js';
export type * from './__generated__/annual-revenue-report.types.js';
export type {
  IGetShaam6111SettingsUpToYearQuery,
  IGetShaam6111SettingsUpToYearResult,
  IUpsertShaam6111SettingsQuery,
} from './__generated__/shaam6111-settings.types.js';

/**
 * Stamp stored per leaf in `dynamic_report_template_snapshots.leaf_approvals`. A report-level
 * sign-off: it shares the `AccountantStatus` values but never reads or writes
 * `charges.accountant_status`.
 */
export type LeafApproval = {
  status: AccountantStatus;
  /**
   * Id of the user who set the status. Null when system-stamped, and also on a user stamp whose
   * caller had no user id to record.
   */
  setBy: string | null;
  /** ISO timestamp, server clock. */
  setAt: string;
  system: boolean;
};

/**
 * `leaf_approvals` jsonb shape: counted report leaves only, keyed by entity id.
 * An absent entry means UNAPPROVED and never touched.
 */
export type LeafApprovals = Record<string, LeafApproval>;

/** `BalanceReportTotals`: USD sums, and the sums of each currency on its own */
export type BalanceReportTotalsProto = {
  income: number;
  /** Zero or negative */
  expense: number;
  byCurrency: Map<string, { income: number; expense: number }>;
  transactionsCount: number;
  unconvertedCount: number;
};

/** One period's sums, before the bank balance is added to it */
export type BalanceReportPeriodSums = {
  key: string;
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  totals: BalanceReportTotalsProto;
  cumulativeNet: number;
};

/** `BalanceReportAccountBalance`: what one bank account held at the end of a day */
export type BalanceReportAccountBalanceProto = {
  accountId: string;
  usd: number;
  /** Currencies whose balance is not zero */
  byCurrency: Map<string, number>;
  /** The newest day the account reported a balance on, up to the day asked for */
  asOfDate: TimelessDateString;
};

/** `BalanceReportBankBalance`: what the bank accounts held at the end of a day */
export type BalanceReportBankBalanceProto = {
  /** The accounts that reported a balance by then; they add up to the rest */
  accounts: BalanceReportAccountBalanceProto[];
  usd: number;
  /** Currencies whose balance is not zero */
  byCurrency: Map<string, number>;
  /** The newest day any of the accounts reported a balance on, up to the day asked for */
  asOfDate: TimelessDateString;
  /** Currencies with a balance and no exchange rate: `usd` leaves them out */
  unconvertedCurrencies: string[];
};

export type BalanceReportPeriodProto = BalanceReportPeriodSums & {
  /** The balance at the period's end. Read once for the whole report, when first asked for. */
  bankBalance: () => Promise<BalanceReportBankBalanceProto | null>;
};

export type BalanceReportProto = {
  periods: BalanceReportPeriodProto[];
  total: BalanceReportTotalsProto;
  openingBankBalance: () => Promise<BalanceReportBankBalanceProto | null>;
};

/** `DepreciationReportResult`, as the `depreciationReport` query returns it (raw amounts) */
export type DepreciationReportResultProto = DepreciationReportData;

export type CommentaryProto = {
  amount: number;
  records: CommentaryRecordProto[];
};

export type CommentaryRecordProto = {
  sortCode: number;
  amount: number;
  records: CommentarySubRecordProto[];
};

export type CommentarySubRecordProto = {
  financialEntityId: string;
  amount: number;
  ledgerRecords: IGetLedgerRecordsByDatesResult[];
};

export type ProfitAndLossReportYearProto = {
  year: number;
  revenue: CommentaryProto;
  costOfSales: CommentaryProto;
  grossProfit: number;

  researchAndDevelopmentExpenses: CommentaryProto;
  marketingExpenses: CommentaryProto;
  managementAndGeneralExpenses: CommentaryProto;
  operatingProfit: number;

  financialExpenses: CommentaryProto;
  otherIncome: CommentaryProto;

  profitBeforeTax: number;
  tax: number;
  netProfit: number;
};

export type TaxReportYearProto = {
  year: number;
  profitBeforeTax: CommentaryProto;
  researchAndDevelopmentExpensesByRecords: CommentaryProto;
  researchAndDevelopmentExpensesForTax: number;
  fines: CommentaryProto;
  untaxableGifts: CommentaryProto;
  businessTripsExcessExpensesAmount: number;
  salaryExcessExpensesAmount: number;
  reserves: CommentaryProto;
  nontaxableLinkage: CommentaryProto;
  /** The unrealized securities fair value gain or loss, taken out of taxable income */
  securitiesFairValue: CommentaryProto;

  taxableIncome: number;
  taxRate: number;
  specialTaxableIncome: CommentaryProto;
  specialTaxRate: number;
  annualTaxExpense: number;
  taxableLoss: number;
  taxableIncomeLoss: number;
  specialTaxableIncomeLoss: number;
  capitalLossOffset: number;
  capitalLoss: number;
  foreignTaxCredit: number;
  mixedRateLoss: boolean;
};

/** The records `getVatRecords` builds for one month. */
export type VatReportRecords = {
  income: RawVatReportRecord[];
  expenses: RawVatReportRecord[];
  missingInfo: IGetChargesByIdsResult[];
  differentMonthDoc: IGetChargesByIdsResult[];
  businessTrips: IGetChargesByIdsResult[];
  /**
   * VAT-relevant documents left out of `income`/`expenses` because they lack an amount, currency
   * or date, or cannot be computed (no VAT or exchange rate, and the like). Always filled, for the
   * whole month whatever the options or the `chargesType` filter, so callers whose output must
   * cover the month (PCN874, ledger) can refuse or flag it (#4946, #4979).
   */
  incompleteDocuments: IncompleteVatReportDocument[];
};

/**
 * Parent of the `VatReportResult` field resolvers. Carries the filters the report was requested
 * with, so `summary` can tell whether `income`/`expenses` cover the whole month.
 */
export type VatReportResultProto = VatReportRecords & {
  filters?: VatReportFilter | null;
};

export type Shaam6111ReportProto = {
  reportData: Shaam6111Data;
  businessId: string;
  /** Diagnostics found while computing the report (mapping gaps, missing header data) */
  issues: Shaam6111Issue[];
  /** The year's manual tax-adjustment amounts, by line code */
  taxAdjustmentOverrides: Record<string, number>;
};
