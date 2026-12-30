import type {
  AccountantStatus,
  BalanceReportOwnAccountKind,
  BalanceReportShareBy,
  Shaam6111Data,
  TaxReportComponentKind,
  TaxReportLine,
  VatReportFilter,
} from '../../__generated__/types.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { IGetChargesByIdsResult } from '../charges/types.js';
import type { IGetLedgerRecordsByDatesResult } from '../ledger/types.js';
import type { IGetNormalizedBalanceTransactionsResult } from './__generated__/balance-report.types.js';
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
export type * from './__generated__/saved-report-views.types.js';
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

/** `BalanceReportDay` */
export type BalanceReportDayProto = {
  date: TimelessDateString;
  bankBalance: BalanceReportBankBalanceProto;
};

export type BalanceReportPeriodProto = BalanceReportPeriodSums & {
  /** The balance at the period's end. Read once for the whole report, when first asked for. */
  bankBalance: () => Promise<BalanceReportBankBalanceProto | null>;
};

/** `BalanceReportShare`: a counterparty or a tag, null for the transactions without one */
export type BalanceReportShareProto = {
  by: BalanceReportShareBy;
  id: string | null;
  usd: number;
  transactionsCount: number;
};

/** `BalanceReportOwnAccountMove`: what went to (negative) or came from one own account */
export type BalanceReportOwnAccountMoveProto = { businessId: string; usd: number };

/** `BalanceReportOwnAccountMoves`: a sum in USD per counterparty of one kind, the largest first */
export type BalanceReportOwnAccountMovesProto = {
  kind: BalanceReportOwnAccountKind;
  usd: number;
  counterparties: BalanceReportOwnAccountMoveProto[];
};

/** `BalanceReportBankBalanceChange`, in USD: the closing balance is the sum of all the others */
export type BalanceReportBankBalanceChangeProto = {
  opening: number;
  net: number;
  moves: BalanceReportOwnAccountMovesProto[];
  otherAccounts: number;
  timing: number;
  other: number;
  closing: number;
};

export type BalanceReportProto = {
  periods: BalanceReportPeriodProto[];
  total: BalanceReportTotalsProto;
  /** What the report counts */
  transactions: IGetNormalizedBalanceTransactionsResult[];
  openingBankBalance: () => Promise<BalanceReportBankBalanceProto | null>;
  dailyBankBalances: () => Promise<BalanceReportDayProto[]>;
  bankBalanceChange: () => Promise<BalanceReportBankBalanceChangeProto | null>;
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

/** One of the amounts that add up to a line of the tax report */
export type TaxReportComponentProto = {
  kind: TaxReportComponentKind;
  amount: number;
  /** `amount` has the sign opposite to the one its `kind` has as a line or by its name */
  reversed?: boolean;
  /** What tells components of one kind apart: a business trip or a tax category */
  name?: string;
  /** The year the amount comes from, when it is not the reported one alone */
  year?: number;
  /** When the amount is a rate of another amount: that amount and the rate, as a fraction */
  base?: number;
  rate?: number;
};

export type TaxReportLineExplanationProto = {
  line: TaxReportLine;
  components: TaxReportComponentProto[];
};

export type TaxReportYearProto = {
  year: number;
  profitBeforeTax: CommentaryProto;
  researchAndDevelopmentExpensesByRecords: CommentaryProto;
  researchAndDevelopmentExpensesForTax: number;
  fines: CommentaryProto;
  untaxableGifts: CommentaryProto;
  businessTripsExcessExpensesAmount: number;
  /** Problems that make the year's figures unreliable, each a whole sentence. */
  warnings: string[];
  salaryExcessExpensesAmount: number;
  reserves: CommentaryProto;
  nontaxableLinkage: CommentaryProto;
  /** Added back; they earn `donationsTaxCredit` */
  donations: CommentaryProto;
  /** What charges of earlier tax years took off the profit (positive) or added to it (negative) */
  priorPeriodAdjustments: CommentaryProto;
  /** The unrealized securities fair value gain or loss, taken out of taxable income */
  securitiesFairValue: CommentaryProto;

  /** Taxable income with the income taxed apart, before the split by tax rate */
  adjustedProfit: number;
  taxableIncome: number;
  taxRate: number;
  specialTaxableIncome: CommentaryProto;
  specialTaxRate: number;
  /** The section 46 credit for the donations, which `annualTaxExpense` is after */
  donationsTaxCredit: number;
  /** The donations that earned no credit in the year */
  uncreditedDonations: number;
  annualTaxExpense: number;
  taxableLoss: number;
  taxableIncomeLoss: number;
  specialTaxableIncomeLoss: number;
  capitalLossOffset: number;
  capitalLoss: number;
  foreignTaxCredit: number;
  mixedRateLoss: boolean;
  /** What the lines with no ledger records of their own are made of */
  explanations: TaxReportLineExplanationProto[];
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
  /** The registered name the form shows (the company identity's name) */
  companyName: string;
  /** Diagnostics found while computing the report (mapping gaps, missing header data) */
  issues: Shaam6111Issue[];
  /** The year's manual tax-adjustment amounts, by line code */
  taxAdjustmentOverrides: Record<string, number>;
};
