import { GraphQLError } from 'graphql';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  daysBetween,
  daysInYear,
  readServicePeriods,
  type AmbiguousPeriod,
  type ServicePeriod,
} from './service-period.helper.js';

/**
 * The cut-off and accruals step of the annual audit (step 3a): the four balance-sheet accounts that
 * carry the cut-off, year on year, and the bills dated after year end that may belong to the year.
 *
 * Accrual basis: an expense or an income belongs to the period in which the service was received or
 * given, whatever the document date. A document dated after year end for a service in the year is
 * accrued in the year; a payment in advance for a later period is a prepaid expense, or deferred
 * income. The ledger already books a charge's closing-year share to the matching accrual account
 * once the charge's spread (years of relevance) names the closing year.
 */

/** The step's id. A letter id, between the opening balance (3) and the financial charges (4). */
export const CUTOFF_STEP_ID = '3a';

/** How many months after year end are searched for bills that may belong to the year. */
export const DEFAULT_CUTOFF_MONTHS_AFTER_YEAR_END = 2;
/** A change of more than this share of last year's balance is a swing (0.5 = 50%)... */
export const DEFAULT_SWING_RATIO = 0.5;
/** ...when it is also more than this amount, in the local currency. */
export const DEFAULT_SWING_MINIMUM_AMOUNT = 10_000;

export type AccrualAccountRole =
  'EXPENSES_TO_PAY' | 'EXPENSES_IN_ADVANCE' | 'INCOME_TO_COLLECT' | 'INCOME_IN_ADVANCE';

export const ACCRUAL_ACCOUNT_ROLES: readonly AccrualAccountRole[] = [
  'EXPENSES_TO_PAY',
  'EXPENSES_IN_ADVANCE',
  'INCOME_TO_COLLECT',
  'INCOME_IN_ADVANCE',
];

/**
 * Accrued expenses and deferred income are liabilities (credit balances); prepaid expenses and
 * accrued income are assets (debit balances). Each balance is shown with its normal side positive.
 */
const CREDIT_NORMAL_ROLES: ReadonlySet<AccrualAccountRole> = new Set([
  'EXPENSES_TO_PAY',
  'INCOME_IN_ADVANCE',
]);

export interface CutoffLedgerRecord {
  charge_id: string;
  invoice_date: TimelessDateString;
  credit_entity1: string | null;
  credit_entity2: string | null;
  debit_entity1: string | null;
  debit_entity2: string | null;
  credit_local_amount1: string | null;
  credit_local_amount2: string | null;
  debit_local_amount1: string | null;
  debit_local_amount2: string | null;
}

export interface AccrualChargeBalance {
  chargeId: string;
  closingAmount: number;
  priorAmount: number;
}

export interface AccrualAccountBalance {
  role: AccrualAccountRole;
  taxCategoryId: string | null;
  closingBalance: number;
  priorBalance: number;
  /** what makes up each balance, by charge; charges with nothing at either date are left out */
  charges: AccrualChargeBalance[];
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** What one ledger record adds to an account: credit minus debit, in the local currency. */
function recordCreditMinusDebit(record: CutoffLedgerRecord, entityId: string): number {
  let amount = 0;
  if (record.credit_entity1 === entityId) amount += Number(record.credit_local_amount1 ?? 0);
  if (record.credit_entity2 === entityId) amount += Number(record.credit_local_amount2 ?? 0);
  if (record.debit_entity1 === entityId) amount -= Number(record.debit_local_amount1 ?? 0);
  if (record.debit_entity2 === entityId) amount -= Number(record.debit_local_amount2 ?? 0);
  return amount;
}

/**
 * The balance of each accrual account at the end of `year` and at the end of the year before, from
 * the ledger records dated (invoice date) up to each year end, with the charges behind each balance.
 */
export function computeAccrualBalances(
  records: readonly CutoffLedgerRecord[],
  accounts: readonly { role: AccrualAccountRole; taxCategoryId: string | null }[],
  year: number,
): AccrualAccountBalance[] {
  const closingDate = `${year}-12-31`;
  const priorDate = `${year - 1}-12-31`;

  return accounts.map(({ role, taxCategoryId }) => {
    if (!taxCategoryId) {
      return { role, taxCategoryId, closingBalance: 0, priorBalance: 0, charges: [] };
    }
    const sign = CREDIT_NORMAL_ROLES.has(role) ? 1 : -1;
    const byCharge = new Map<string, { closing: number; prior: number }>();
    for (const record of records) {
      if (record.invoice_date > closingDate) continue;
      const amount = sign * recordCreditMinusDebit(record, taxCategoryId);
      if (amount === 0) continue;
      const entry = byCharge.get(record.charge_id) ?? { closing: 0, prior: 0 };
      entry.closing += amount;
      if (record.invoice_date <= priorDate) entry.prior += amount;
      byCharge.set(record.charge_id, entry);
    }

    const charges: AccrualChargeBalance[] = [];
    let closingBalance = 0;
    let priorBalance = 0;
    for (const [chargeId, { closing, prior }] of byCharge) {
      closingBalance += closing;
      priorBalance += prior;
      const closingAmount = round2(closing);
      const priorAmount = round2(prior);
      if (closingAmount !== 0 || priorAmount !== 0) {
        charges.push({ chargeId, closingAmount, priorAmount });
      }
    }
    charges.sort(
      (a, b) =>
        Math.abs(b.closingAmount) - Math.abs(a.closingAmount) ||
        Math.abs(b.priorAmount) - Math.abs(a.priorAmount) ||
        a.chargeId.localeCompare(b.chargeId),
    );

    return {
      role,
      taxCategoryId,
      closingBalance: round2(closingBalance),
      priorBalance: round2(priorBalance),
      charges,
    };
  });
}

/**
 * The change from last year's balance as a share of it; null when last year's balance is zero
 * (any change from nothing is unbounded).
 */
export function swingRatio(priorBalance: number, closingBalance: number): number | null {
  if (priorBalance === 0) return null;
  return Math.abs(closingBalance - priorBalance) / Math.abs(priorBalance);
}

/**
 * A large swing: the balance moved by more than `minimumAmount`, and by more than `ratio` of last
 * year's balance (a move away from a zero balance counts as unbounded).
 */
export function isSwingFlagged(
  priorBalance: number,
  closingBalance: number,
  ratio = DEFAULT_SWING_RATIO,
  minimumAmount = DEFAULT_SWING_MINIMUM_AMOUNT,
): boolean {
  const change = Math.abs(closingBalance - priorBalance);
  if (change <= minimumAmount) return false;
  const share = swingRatio(priorBalance, closingBalance);
  return share === null || share > ratio;
}

// ─── Bills after year end ────────────────────────────────────────────────

/** A bill with no stated period, or a closing-year share, below it does not hold the step back. */
export const DEFAULT_MATERIALITY_AMOUNT = 5000;

/** The stored thresholds of the step, per business; each has the default above when unset. */
export interface CutoffSettings {
  swingRatio: number;
  swingMinimumAmount: number;
  monthsAfterYearEnd: number;
  materialityAmount: number;
}

export const DEFAULT_CUTOFF_SETTINGS: CutoffSettings = {
  swingRatio: DEFAULT_SWING_RATIO,
  swingMinimumAmount: DEFAULT_SWING_MINIMUM_AMOUNT,
  monthsAfterYearEnd: DEFAULT_CUTOFF_MONTHS_AFTER_YEAR_END,
  materialityAmount: DEFAULT_MATERIALITY_AMOUNT,
};

/** Document types that book an income or an expense, as the ledger reads them. */
export const CUTOFF_DOCUMENT_TYPES = [
  'INVOICE',
  'INVOICE_RECEIPT',
  'CREDIT_INVOICE',
  'RECEIPT',
] as const;
export type CutoffDocumentType = (typeof CUTOFF_DOCUMENT_TYPES)[number];

/** The invoice-like types: when a charge has one, its receipts do not book it. */
const INVOICE_TYPES: ReadonlySet<string> = new Set([
  'INVOICE',
  'INVOICE_RECEIPT',
  'CREDIT_INVOICE',
]);

export interface CutoffDocument {
  id: string;
  charge_id: string | null;
  owner_id: string;
  type: string;
  date: TimelessDateString | null;
  creditor_id: string | null;
  debtor_id: string | null;
  total_amount: number | null;
  vat_amount: number | null;
  currency_code: string | null;
  description: string | null;
  remarks: string | null;
}

/**
 * - CLOSING_YEAR: a document of the charge states a period inside the closing year or overlapping
 *   it. Under the accrual basis that share belongs to the closing year.
 * - AFTER_YEAR_END: every document states a period entirely after year end. Nothing to do.
 * - AMBIGUOUS_PERIOD: a document states a numeric range whose day-month order could not be decided,
 *   and the two readings place a different share in the closing year. The user picks the reading.
 * - UNREADABLE_PERIOD: a document states something shaped like a date range that reads as no
 *   valid range either way round. It blocks, whatever its amount, until accrued or dismissed.
 * - NO_PERIOD: some document states no period (or one entirely before the closing year), so the
 *   documents alone do not tell. It needs a look when it is material.
 */
export type CutoffBillClass =
  'CLOSING_YEAR' | 'AFTER_YEAR_END' | 'AMBIGUOUS_PERIOD' | 'UNREADABLE_PERIOD' | 'NO_PERIOD';

/**
 * - NONE: no period stated.
 * - SINGLE: one period: the closing-year share is prorated by its days.
 * - SEVERAL: several different periods (usage in arrears and a subscription in advance): the
 *   closing-year amount is for the user to confirm, unless every period falls on one side of year end.
 * - AMBIGUOUS: a numeric range could be read day first or month first.
 * - UNREADABLE: something shaped like a date range reads as no valid range.
 */
export type CutoffPeriodState = 'NONE' | 'SINGLE' | 'SEVERAL' | 'AMBIGUOUS' | 'UNREADABLE';

export interface CutoffBillDocument {
  document: CutoffDocument;
  /** the total less VAT, in the document currency: what the ledger spreads across years */
  netAmount: number;
  /** the periods stated with certainty, by this document or, when it states none, by the charge's other documents */
  periods: ServicePeriod[];
  /** the ranges whose date order could not be decided, with both readings */
  ambiguous: AmbiguousPeriod[];
  /** the phrases shaped like a date range that read as none */
  unreadable: string[];
  periodState: CutoffPeriodState;
  /** the one period of a SINGLE document; null otherwise */
  period: ServicePeriod | null;
  /** days of the single period inside the closing year; null without a single period */
  closingYearDays: number | null;
  periodDays: number | null;
  /**
   * the net amount's closing-year share: by days for a single period, the whole net amount when
   * every period falls in the year; null when no period touches the year or the share is not known
   */
  closingYearShare: number | null;
  /** true when a period touches the closing year; null when only an ambiguous reading would */
  touchesClosingYear: boolean | null;
  /** the document currency in the local currency, at the document date; null when unknown */
  localRate: number | null;
}

/** One reading of an ambiguous range, with the share it gives the closing year. */
export interface CutoffShareChoice {
  period: ServicePeriod;
  closingYearDays: number;
  periodDays: number;
  closingYearShare: number;
}

export interface CutoffProposal {
  /** the closing-year share, net of VAT, in the document currency; null when the user must give it */
  closingYearShare: number | null;
  /** true when the share is the whole charge: the spread then carries no amount */
  wholeCharge: boolean;
  /** the share in the local currency; null when it or a rate is unknown */
  localShare: number | null;
  /** true when the documents state several periods: the user confirms the closing-year amount */
  needsAmount: boolean;
  /** the readings of an ambiguous range, one of which the user picks; empty otherwise */
  choices: CutoffShareChoice[];
  /** why the proposal cannot be accepted here; null when it can */
  refusal: string | null;
}

export interface CutoffBill {
  chargeId: string;
  /** the document that dates the charge: its earliest invoice, or its earliest receipt */
  document: CutoffDocument;
  /** the documents the ledger books the charge from: its invoices, or its receipts if none */
  documents: CutoffBillDocument[];
  /** EXPENSE when the business is the debtor of the document, INCOME when it is the creditor */
  direction: 'EXPENSE' | 'INCOME';
  counterpartyId: string | null;
  /** the dating document's total, VAT included */
  totalAmount: number;
  /** the dating document's total less VAT */
  netAmount: number;
  billClass: CutoffBillClass;
  /** the charge's years of relevance as stored, YYYY-MM-DD */
  spreadYears: TimelessDateString[];
  /** true when the charge's spread already books a share in the closing year */
  accrued: boolean;
  /** the spread proposed for a CLOSING_YEAR or AMBIGUOUS_PERIOD bill; null otherwise */
  proposal: CutoffProposal | null;
  /** below the materiality amount: listed, but not holding the step back */
  belowMateriality: boolean;
  /** true when the step is not done until the bill is accrued or dismissed with its own note */
  blocking: boolean;
}

/**
 * Checks a change to the stored settings: each given value in its range. Throws a GraphQLError
 * that names the first value out of range.
 */
export function validateCutoffSettings(input: {
  swingRatio?: number | null;
  swingMinimumAmount?: number | null;
  monthsAfterYearEnd?: number | null;
  materialityAmount?: number | null;
}): Partial<CutoffSettings> {
  const patch: Partial<CutoffSettings> = {};
  const nonNegative = (name: string, value: number) => {
    if (!Number.isFinite(value) || value < 0) {
      throw new GraphQLError(`${name} must be a number of 0 or more`);
    }
    return value;
  };
  if (input.swingRatio != null) patch.swingRatio = nonNegative('swingRatio', input.swingRatio);
  if (input.swingMinimumAmount != null) {
    patch.swingMinimumAmount = nonNegative('swingMinimumAmount', input.swingMinimumAmount);
  }
  if (input.materialityAmount != null) {
    patch.materialityAmount = nonNegative('materialityAmount', input.materialityAmount);
  }
  if (input.monthsAfterYearEnd != null) {
    const months = input.monthsAfterYearEnd;
    if (!Number.isInteger(months) || months < 1 || months > 12) {
      throw new GraphQLError('monthsAfterYearEnd must be a whole number from 1 to 12');
    }
    patch.monthsAfterYearEnd = months;
  }
  return patch;
}

/** How a closing-year share of one period was worked out, in words and figures. */
export function periodCalculation(
  period: Pick<ServicePeriod, 'start' | 'end'>,
  closingYearDays: number,
  periodDays: number,
  netAmount: number,
  closingYearShare: number,
  currency: string | null,
): string {
  const net = formatFinancialAmount(netAmount, currency).formatted;
  const share = formatFinancialAmount(closingYearShare, currency).formatted;
  if (closingYearDays === periodDays) {
    return `the whole period ${period.start} to ${period.end} falls in the year: ${net}`;
  }
  return `${closingYearDays}/${periodDays} days of ${period.start} to ${period.end} × ${net} = ${share}`;
}

/** How a document's closing-year share was worked out; null when it has no known share. */
export function shareCalculation(
  doc: Pick<
    CutoffBillDocument,
    'period' | 'periodState' | 'closingYearDays' | 'periodDays' | 'closingYearShare' | 'netAmount'
  > & { document: Pick<CutoffDocument, 'currency_code'> },
): string | null {
  if (doc.closingYearShare === null) return null;
  const currency = doc.document.currency_code;
  if (doc.periodState === 'SEVERAL') {
    return `every stated period falls in the year: ${formatFinancialAmount(doc.netAmount, currency).formatted}`;
  }
  if (!doc.period) return null;
  return periodCalculation(
    doc.period,
    doc.closingYearDays!,
    doc.periodDays!,
    doc.netAmount,
    doc.closingYearShare,
    currency,
  );
}

/** The last day of the `months`-th month after the end of `year`. */
export function cutoffWindowEnd(year: number, months: number): TimelessDateString {
  const end = new Date(Date.UTC(year + 1, months, 0));
  return end.toISOString().slice(0, 10) as TimelessDateString;
}

/** The first day after the end of `year`. */
export function cutoffWindowStart(year: number): TimelessDateString {
  return `${year + 1}-01-01`;
}

/** The months searched, clamped to 1..12; the default when unset. */
export function clampCutoffMonths(months?: number | null): number {
  if (months == null || !Number.isFinite(months)) return DEFAULT_CUTOFF_MONTHS_AFTER_YEAR_END;
  return Math.min(12, Math.max(1, Math.trunc(months)));
}

function byDate(a: CutoffDocument, b: CutoffDocument) {
  return (a.date ?? '').localeCompare(b.date ?? '') || a.id.localeCompare(b.id);
}

/** The documents the ledger books a charge from: its invoices, or its receipts when it has none. */
export function bookingDocuments(documents: readonly CutoffDocument[]): CutoffDocument[] {
  const dated = documents.filter(
    doc => !!doc.date && (CUTOFF_DOCUMENT_TYPES as readonly string[]).includes(doc.type),
  );
  const invoices = dated.filter(doc => INVOICE_TYPES.has(doc.type));
  return [...(invoices.length ? invoices : dated)].sort(byDate);
}

function describeBillDocument(
  document: CutoffDocument,
  otherDocuments: readonly CutoffDocument[],
  year: number,
  localRate: number | null,
): CutoffBillDocument {
  const netAmount = round2(Number(document.total_amount ?? 0) - Number(document.vat_amount ?? 0));
  let stated = readServicePeriods(document.date!, document.description, document.remarks);
  if (!stated.periods.length && !stated.ambiguous.length && !stated.unreadable.length) {
    // a document that states nothing takes what the charge's other documents (its receipts) state
    const others = otherDocuments.map(doc =>
      readServicePeriods(doc.date ?? document.date!, doc.description, doc.remarks),
    );
    const unique = new Map<string, ServicePeriod>();
    for (const found of others) {
      for (const p of found.periods) unique.set(`${p.start}:${p.end}`, p);
    }
    stated = {
      periods: [...unique.values()],
      ambiguous: others.flatMap(o => o.ambiguous),
      unreadable: others.flatMap(o => o.unreadable),
    };
  }
  // an ambiguous range is read as its first reading when every reading gives the closing year the
  // same share of the period (none of it, or all of it): the order does not change the answer
  const closingShare = (reading: ServicePeriod) =>
    daysInYear(reading, year) / daysBetween(reading.start, reading.end);
  const ambiguous = stated.ambiguous.filter(a =>
    a.readings.some(
      reading => Math.abs(closingShare(reading) - closingShare(a.readings[0])) > 1e-9,
    ),
  );
  const periods = [
    ...stated.periods,
    ...stated.ambiguous.filter(a => !ambiguous.includes(a)).map(a => a.readings[0]),
  ];

  const base = {
    document,
    netAmount,
    periods,
    ambiguous,
    unreadable: stated.unreadable,
    period: null,
    closingYearDays: null,
    periodDays: null,
    closingYearShare: null,
    localRate,
  };
  const touching = periods.filter(p => daysInYear(p, year) > 0);

  if (ambiguous.length) {
    return {
      ...base,
      periodState: 'AMBIGUOUS',
      touchesClosingYear: touching.length ? true : null,
    };
  }
  if (stated.unreadable.length) {
    return {
      ...base,
      periodState: 'UNREADABLE',
      touchesClosingYear: touching.length ? true : null,
    };
  }
  if (!periods.length) {
    return { ...base, periodState: 'NONE', touchesClosingYear: false };
  }
  if (periods.length > 1) {
    const allInYear = periods.every(p => daysInYear(p, year) === daysBetween(p.start, p.end));
    return {
      ...base,
      periodState: 'SEVERAL',
      touchesClosingYear: touching.length > 0,
      closingYearShare: allInYear ? netAmount : null,
    };
  }
  const [period] = periods;
  const periodDays = daysBetween(period.start, period.end);
  const closingYearDays = daysInYear(period, year);
  return {
    ...base,
    periodState: 'SINGLE',
    period,
    periodDays,
    closingYearDays,
    closingYearShare:
      closingYearDays > 0 ? round2((netAmount * closingYearDays) / periodDays) : null,
    touchesClosingYear: closingYearDays > 0,
  };
}

function classify(documents: readonly CutoffBillDocument[], year: number): CutoffBillClass {
  if (documents.some(doc => doc.periodState === 'AMBIGUOUS')) return 'AMBIGUOUS_PERIOD';
  if (documents.some(doc => doc.periodState === 'UNREADABLE')) return 'UNREADABLE_PERIOD';
  if (documents.some(doc => doc.touchesClosingYear)) return 'CLOSING_YEAR';
  const yearEnd = `${year}-12-31`;
  if (
    documents.length &&
    documents.every(doc => doc.periods.length && doc.periods.every(p => p.start > yearEnd))
  ) {
    return 'AFTER_YEAR_END';
  }
  return 'NO_PERIOD';
}

const LOCKED_REFUSAL = (year: number, ledgerLock: string) =>
  `The ledger is locked up to ${ledgerLock}, so ${year} cannot take this share. Book it in the next open year as a prior-period correction.`;
const BATCH_REFUSAL = (year: number, count: number) =>
  `This charge holds ${count} documents and only part of it belongs to ${year}. The ledger cannot split a charge of several documents across years: move the ${year} documents to a charge of their own, then accrue that charge.`;

function refusalFor(
  documents: readonly CutoffBillDocument[],
  year: number,
  ledgerLock: TimelessDateString | null,
  wholeCharge: boolean,
): string | null {
  if (ledgerLock && `${year}-12-31` <= ledgerLock) return LOCKED_REFUSAL(year, ledgerLock);
  if (documents.length > 1 && !wholeCharge) return BATCH_REFUSAL(year, documents.length);
  return null;
}

function proposalFor(
  billClass: CutoffBillClass,
  documents: readonly CutoffBillDocument[],
  year: number,
  ledgerLock: TimelessDateString | null,
): CutoffProposal | null {
  if (billClass === 'AMBIGUOUS_PERIOD') {
    // one reading to pick, for a charge of one document with one ambiguous range and nothing else
    const [doc] = documents;
    const choices: CutoffShareChoice[] =
      documents.length === 1 && doc.ambiguous.length === 1 && !doc.periods.length
        ? doc.ambiguous[0].readings.map(period => {
            const periodDays = daysBetween(period.start, period.end);
            const closingYearDays = daysInYear(period, year);
            return {
              period,
              periodDays,
              closingYearDays,
              closingYearShare: round2((doc.netAmount * closingYearDays) / periodDays),
            };
          })
        : [];
    return {
      closingYearShare: null,
      wholeCharge: false,
      localShare: null,
      needsAmount: !choices.length,
      choices,
      refusal: refusalFor(documents, year, ledgerLock, false),
    };
  }
  if (billClass !== 'CLOSING_YEAR') return null;

  const touching = documents.filter(doc => doc.touchesClosingYear);
  const needsAmount = touching.some(doc => doc.closingYearShare === null);
  const closingYearShare = needsAmount
    ? null
    : round2(touching.reduce((sum, doc) => sum + doc.closingYearShare!, 0));
  const wholeCharge =
    !needsAmount &&
    touching.length === documents.length &&
    touching.every(doc => Math.abs(doc.closingYearShare! - doc.netAmount) < 0.005);
  const localShare =
    !needsAmount && touching.every(doc => doc.localRate !== null)
      ? round2(touching.reduce((sum, doc) => sum + doc.closingYearShare! * doc.localRate!, 0))
      : null;
  return {
    closingYearShare,
    wholeCharge,
    localShare,
    needsAmount,
    choices: [],
    refusal: refusalFor(documents, year, ledgerLock, wholeCharge),
  };
}

/** The net amount of the documents in the local currency; null when a rate is missing. */
function localNet(documents: readonly CutoffBillDocument[]): number | null {
  return documents.every(doc => doc.localRate !== null)
    ? documents.reduce((sum, doc) => sum + Math.abs(doc.netAmount) * doc.localRate!, 0)
    : null;
}

/**
 * The charges dated in the first months after year end, one bill per charge whose dating document
 * (its earliest invoice, or its earliest receipt when it has no invoice) falls inside the window. A
 * charge with an invoice dated in the year or earlier is already booked in the year and is left out,
 * as is one whose documents do not name the business on either side.
 *
 * Each bill is classed by the periods its documents state, every document of the charge read, and
 * blocks the step only where it matters: a known closing-year share at or above the materiality
 * amount, or, when the share is not known (no period, several periods, an ambiguous date order),
 * a net amount above it. A missing rate counts as material.
 */
export function selectCutoffBills(params: {
  ownerId: string;
  year: number;
  months: number;
  materialityAmount: number;
  ledgerLock?: TimelessDateString | null;
  /** every document of each candidate charge, by charge id */
  documentsByCharge: ReadonlyMap<string, readonly CutoffDocument[]>;
  /** each candidate charge's stored years of relevance */
  spreadByCharge: ReadonlyMap<string, readonly TimelessDateString[]>;
  /** the local-currency rate of each document, by document id; 1 for the local currency */
  localRateByDocument: ReadonlyMap<string, number | null>;
}): CutoffBill[] {
  const { ownerId, year, months, materialityAmount, documentsByCharge, spreadByCharge } = params;
  const windowStart = cutoffWindowStart(year);
  const windowEnd = cutoffWindowEnd(year, months);

  const bills: CutoffBill[] = [];
  for (const [chargeId, chargeDocuments] of documentsByCharge) {
    const booking = bookingDocuments(chargeDocuments);
    const document = booking[0];
    if (!document?.date || document.date < windowStart || document.date > windowEnd) continue;

    let direction: CutoffBill['direction'];
    let counterpartyId: string | null;
    if (document.debtor_id === ownerId) {
      direction = 'EXPENSE';
      counterpartyId = document.creditor_id;
    } else if (document.creditor_id === ownerId) {
      direction = 'INCOME';
      counterpartyId = document.debtor_id;
    } else {
      continue;
    }

    const others = chargeDocuments.filter(doc => !booking.includes(doc));
    const documents = booking.map(doc =>
      describeBillDocument(
        doc,
        booking.length === 1 ? others : [],
        year,
        params.localRateByDocument.get(doc.id) ?? null,
      ),
    );
    const billClass = classify(documents, year);
    const spreadYears = [...(spreadByCharge.get(chargeId) ?? [])];
    const accrued = spreadYears.some(date => date.startsWith(`${year}-`));
    const proposal = proposalFor(billClass, documents, year, params.ledgerLock ?? null);

    let belowMateriality = false;
    if (proposal?.localShare != null) {
      belowMateriality = proposal.localShare < materialityAmount;
    } else if (billClass !== 'AFTER_YEAR_END') {
      const net = localNet(documents);
      belowMateriality = net !== null && net <= materialityAmount;
    }
    // a range that could not be read is never let through on its amount
    if (billClass === 'UNREADABLE_PERIOD') belowMateriality = false;
    const blocking = !accrued && billClass !== 'AFTER_YEAR_END' && !belowMateriality;

    const totalAmount = Number(document.total_amount ?? 0);
    bills.push({
      chargeId,
      document,
      documents,
      direction,
      counterpartyId,
      totalAmount,
      netAmount: round2(totalAmount - Number(document.vat_amount ?? 0)),
      billClass,
      spreadYears,
      accrued,
      proposal,
      belowMateriality,
      blocking,
    });
  }

  return bills.sort(
    (a, b) =>
      a.document.date!.localeCompare(b.document.date!) || a.chargeId.localeCompare(b.chargeId),
  );
}

// ─── Review decisions (step evidence) ────────────────────────────────────

export interface CutoffBillReview {
  decision: 'DISMISSED';
  note: string;
  at: string;
}

export interface CutoffSwingReview {
  note: string;
  /** the balances that were acknowledged; a later change to either reopens the swing */
  closingBalance: number;
  priorBalance: number;
  at: string;
}

/** One note that dismisses every minor bill listed when it was saved. */
export interface CutoffMinorBillsReview {
  note: string;
  chargeIds: string[];
  at: string;
}

export interface CutoffEvidence {
  bills: Record<string, CutoffBillReview>;
  swings: Partial<Record<AccrualAccountRole, CutoffSwingReview>>;
  minorBills: CutoffMinorBillsReview | null;
}

/** The evidence key of the one note that dismisses the minor bills. */
export const MINOR_BILLS_KEY = 'all';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Reads the step's evidence, dropping whatever does not have the expected shape. */
export function readCutoffEvidence(evidence: unknown): CutoffEvidence {
  const result: CutoffEvidence = { bills: {}, swings: {}, minorBills: null };
  if (!isRecord(evidence)) return result;

  if (isRecord(evidence.bills)) {
    for (const [chargeId, value] of Object.entries(evidence.bills)) {
      if (isRecord(value) && value.decision === 'DISMISSED' && typeof value.note === 'string') {
        result.bills[chargeId] = {
          decision: 'DISMISSED',
          note: value.note,
          at: typeof value.at === 'string' ? value.at : '',
        };
      }
    }
  }
  if (isRecord(evidence.swings)) {
    for (const role of ACCRUAL_ACCOUNT_ROLES) {
      const value = evidence.swings[role];
      if (
        isRecord(value) &&
        typeof value.note === 'string' &&
        typeof value.closingBalance === 'number' &&
        typeof value.priorBalance === 'number'
      ) {
        result.swings[role] = {
          note: value.note,
          closingBalance: value.closingBalance,
          priorBalance: value.priorBalance,
          at: typeof value.at === 'string' ? value.at : '',
        };
      }
    }
  }
  const minor = isRecord(evidence.minorBills) ? evidence.minorBills[MINOR_BILLS_KEY] : undefined;
  if (
    isRecord(minor) &&
    typeof minor.note === 'string' &&
    Array.isArray(minor.chargeIds) &&
    minor.chargeIds.every(id => typeof id === 'string')
  ) {
    result.minorBills = {
      note: minor.note,
      chargeIds: minor.chargeIds as string[],
      at: typeof minor.at === 'string' ? minor.at : '',
    };
  }
  return result;
}

/**
 * The dismissal that covers a bill: its own note, or the one note of the minor bills when the bill
 * was minor and listed when that note was saved. A bill that has become material since needs its
 * own note.
 */
export function billDismissal(
  bill: Pick<CutoffBill, 'chargeId' | 'blocking'>,
  evidence: CutoffEvidence,
): { note: string; at: string; bulk: boolean } | null {
  const own = evidence.bills[bill.chargeId];
  if (own) return { note: own.note, at: own.at, bulk: false };
  const minor = evidence.minorBills;
  if (minor && !bill.blocking && minor.chargeIds.includes(bill.chargeId)) {
    return { note: minor.note, at: minor.at, bulk: true };
  }
  return null;
}

/** Whether a stored acknowledgement still covers the balances as they are now. */
export function isSwingAcknowledged(
  review: CutoffSwingReview | undefined,
  account: Pick<AccrualAccountBalance, 'closingBalance' | 'priorBalance'>,
): boolean {
  return (
    !!review &&
    Math.abs(review.closingBalance - account.closingBalance) < 0.005 &&
    Math.abs(review.priorBalance - account.priorBalance) < 0.005
  );
}

export type CutoffStatus = 'COMPLETED' | 'IN_PROGRESS' | 'PENDING' | 'BLOCKED';

/**
 * COMPLETED when every blocking bill is accrued or dismissed with its own note and every flagged
 * swing is acknowledged; IN_PROGRESS when some of them are; PENDING when none is; BLOCKED when an
 * accrual account is not set in the admin context (the ledger cannot accrue without it). Bills that
 * do not block (after year end, or below the materiality amount) never hold the step back.
 */
export function deriveCutoffStatus(params: {
  accountsConfigured: boolean;
  bills: readonly { blocking: boolean; accrued: boolean; dismissed: boolean }[];
  swings: readonly { flagged: boolean; acknowledged: boolean }[];
}): CutoffStatus {
  if (!params.accountsConfigured) return 'BLOCKED';
  const open = [
    ...params.bills.filter(bill => bill.blocking).map(bill => bill.accrued || bill.dismissed),
    ...params.swings.filter(swing => swing.flagged).map(swing => swing.acknowledged),
  ];
  const resolved = open.filter(Boolean).length;
  if (resolved === open.length) return 'COMPLETED';
  return resolved > 0 ? 'IN_PROGRESS' : 'PENDING';
}
