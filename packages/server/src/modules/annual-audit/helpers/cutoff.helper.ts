import type { TimelessDateString } from '../../../shared/types/index.js';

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

/** Document types that book an income or an expense, as the ledger reads them. */
export const CUTOFF_DOCUMENT_TYPES = [
  'INVOICE',
  'INVOICE_RECEIPT',
  'CREDIT_INVOICE',
  'RECEIPT',
] as const;
export type CutoffDocumentType = (typeof CUTOFF_DOCUMENT_TYPES)[number];

/** The invoice-like types: when a charge has one, its receipts do not date the charge. */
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

export interface CutoffBill {
  chargeId: string;
  /** the document that dates the charge: its earliest invoice, or its earliest receipt */
  document: CutoffDocument;
  /** EXPENSE when the business is the debtor of the document, INCOME when it is the creditor */
  direction: 'EXPENSE' | 'INCOME';
  counterpartyId: string | null;
  /** the document's total, VAT included */
  totalAmount: number;
  /** the total less VAT: the share the ledger spreads across years */
  netAmount: number;
  /** a service or billing period the description or remarks state, when any */
  servicePeriodHint: string | null;
  /** the charge's years of relevance as stored, YYYY-MM-DD */
  spreadYears: TimelessDateString[];
  /** true when the charge's spread already books a share in the closing year */
  accrued: boolean;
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

/** The accepted range of the months argument, and a value clamped into it. */
export function clampCutoffMonths(months?: number | null): number {
  if (months == null || !Number.isFinite(months)) return DEFAULT_CUTOFF_MONTHS_AFTER_YEAR_END;
  return Math.min(12, Math.max(1, Math.trunc(months)));
}

function datingDocument(documents: readonly CutoffDocument[]): CutoffDocument | null {
  const dated = documents.filter(
    doc => !!doc.date && (CUTOFF_DOCUMENT_TYPES as readonly string[]).includes(doc.type),
  );
  const invoices = dated.filter(doc => INVOICE_TYPES.has(doc.type));
  const candidates = invoices.length ? invoices : dated;
  if (!candidates.length) return null;
  return [...candidates].sort(
    (a, b) => a.date!.localeCompare(b.date!) || a.id.localeCompare(b.id),
  )[0];
}

/**
 * The charges dated in the first months after year end: one bill per charge whose dating document
 * (its earliest invoice, or its earliest receipt when it has no invoice) falls inside the window. A
 * charge with an invoice dated in the year or earlier is already booked in the year and is left out,
 * as is one whose documents do not name the business on either side.
 */
export function selectCutoffBills(params: {
  ownerId: string;
  year: number;
  months: number;
  /** every document of each candidate charge, by charge id */
  documentsByCharge: ReadonlyMap<string, readonly CutoffDocument[]>;
  /** each candidate charge's stored years of relevance */
  spreadByCharge: ReadonlyMap<string, readonly TimelessDateString[]>;
}): CutoffBill[] {
  const { ownerId, year, months, documentsByCharge, spreadByCharge } = params;
  const windowStart = cutoffWindowStart(year);
  const windowEnd = cutoffWindowEnd(year, months);

  const bills: CutoffBill[] = [];
  for (const [chargeId, documents] of documentsByCharge) {
    const document = datingDocument(documents);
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

    const spreadYears = [...(spreadByCharge.get(chargeId) ?? [])];
    const totalAmount = Number(document.total_amount ?? 0);
    const vatAmount = Number(document.vat_amount ?? 0);
    bills.push({
      chargeId,
      document,
      direction,
      counterpartyId,
      totalAmount,
      netAmount: round2(totalAmount - vatAmount),
      servicePeriodHint: extractServicePeriodHint(document.description, document.remarks),
      spreadYears,
      accrued: spreadYears.some(date => date.startsWith(`${year}-`)),
    });
  }

  return bills.sort(
    (a, b) =>
      a.document.date!.localeCompare(b.document.date!) || a.chargeId.localeCompare(b.chargeId),
  );
}

const MONTH_NAMES =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE = String.raw`\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}`;

const PERIOD_PATTERNS: readonly RegExp[] = [
  // "billing period December 1 to December 31", "service period: 01/12/2025 - 31/12/2025"
  /(?:billing|service|subscription|invoice|usage)\s+period[^\n.;]*/i,
  // "period: 12/2025", "for the period ..."
  /\bperiod\b[^\n.;]*/i,
  // Hebrew: "תקופת החיוב", "עבור חודש"
  /(?:תקופ[הת]|עבור\s+חודש|לחודש|חודש)[^\n.;]*/,
  // a date range: "01/12/2025 - 31/12/2025", "2025-12-01 to 2025-12-31"
  new RegExp(String.raw`(?:${DATE})\s*(?:-|–|to|until|עד)\s*(?:${DATE})`, 'i'),
  // a month range or "for December 2025"
  new RegExp(
    String.raw`\b(?:${MONTH_NAMES})\b\.?\s*\d{0,2},?\s*(?:\d{4})?\s*(?:-|–|to|until)\s*\b(?:${MONTH_NAMES})\b[^\n.;]*`,
    'i',
  ),
  new RegExp(String.raw`\bfor\s+(?:the\s+month\s+of\s+)?(?:${MONTH_NAMES})\b\.?\s*\d{4}`, 'i'),
];

const MAX_HINT_LENGTH = 120;

/**
 * A service or billing period stated in a document's description or remarks, as written: the first
 * phrase that names a period, a date range or a month. Null when neither text states one. Reads only
 * what is stored; it does not run OCR.
 */
export function extractServicePeriodHint(
  ...texts: readonly (string | null | undefined)[]
): string | null {
  for (const text of texts) {
    if (!text) continue;
    for (const pattern of PERIOD_PATTERNS) {
      const match = text.match(pattern);
      if (match) {
        const hint = match[0].trim().replace(/\s+/g, ' ');
        return hint.length > MAX_HINT_LENGTH ? `${hint.slice(0, MAX_HINT_LENGTH - 1)}…` : hint;
      }
    }
  }
  return null;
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

export interface CutoffEvidence {
  bills: Record<string, CutoffBillReview>;
  swings: Partial<Record<AccrualAccountRole, CutoffSwingReview>>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Reads the step's evidence, dropping whatever does not have the expected shape. */
export function readCutoffEvidence(evidence: unknown): CutoffEvidence {
  const result: CutoffEvidence = { bills: {}, swings: {} };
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
  return result;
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
 * COMPLETED when every bill is accrued or dismissed and every flagged swing is acknowledged;
 * IN_PROGRESS when some of them are; PENDING when none is; BLOCKED when an accrual account is not
 * set in the admin context (the ledger cannot accrue without it).
 */
export function deriveCutoffStatus(params: {
  accountsConfigured: boolean;
  bills: readonly { accrued: boolean; dismissed: boolean }[];
  swings: readonly { flagged: boolean; acknowledged: boolean }[];
}): CutoffStatus {
  if (!params.accountsConfigured) return 'BLOCKED';
  const open = [
    ...params.bills.map(bill => bill.accrued || bill.dismissed),
    ...params.swings.filter(swing => swing.flagged).map(swing => swing.acknowledged),
  ];
  const resolved = open.filter(Boolean).length;
  if (resolved === open.length) return 'COMPLETED';
  return resolved > 0 ? 'IN_PROGRESS' : 'PENDING';
}
