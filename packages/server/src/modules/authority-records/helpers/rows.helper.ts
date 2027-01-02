/**
 * The rows of a snapshot, as the helpers see them: plain values, amounts as numbers in shekels.
 *
 * Amounts are signed from the side of the business. A positive amount is one the business owes
 * the authority (a charge, a fine, interest); a negative one is in its favour (a payment it
 * made, a refund it is owed, a relief).
 */
import { createHash } from 'node:crypto';

export interface BalanceLineRow {
  taxYear: number | null;
  topicCode: string | null;
  topicLabel: string | null;
  charge: number | null;
  interestAndLinkage: number | null;
  fines: number | null;
  reliefs: number | null;
  payments: number | null;
  balance: number;
}

/** What a movement is, whatever the authority's own code for it. */
export const AUTHORITY_EVENT_MEANINGS = [
  'CHARGE',
  'CREDIT',
  'PAYMENT',
  'REFUND',
  'OFFSET',
  'FINE',
  'INTEREST',
  'ADJUSTMENT',
  'OTHER',
] as const;
export type AuthorityEventMeaning = (typeof AUTHORITY_EVENT_MEANINGS)[number];

export interface EventRow {
  registrationDate: string | null;
  valueDate: string | null;
  /** the reporting period the movement belongs to, as `YYYY-MM` or `YYYY` */
  period: string | null;
  taxYear: number | null;
  topicCode: string | null;
  topicLabel: string | null;
  eventCode: string | null;
  eventLabel: string | null;
  meaning: AuthorityEventMeaning;
  amount: number;
  reference: string | null;
  details: Record<string, unknown> | null;
}

export type AuthorityFilingVersion = 'ORIGINAL' | 'AMENDED' | 'SET_BY_AUTHORITY';

export interface FilingRow {
  form: string;
  periodFrom: string | null;
  periodTo: string | null;
  taxYear: number | null;
  required: boolean | null;
  filed: boolean | null;
  transmittedAt: string | null;
  filedAt: string | null;
  version: AuthorityFilingVersion;
  assessmentType: string | null;
  daysLate: number | null;
  /** the figures of the report, by field name */
  figures: Record<string, number>;
  amountDue: number | null;
  reference: string | null;
}

export interface NoticeRow {
  noticeType: string;
  period: string | null;
  taxYear: number | null;
  amount: number | null;
  state: string | null;
  issuedAt: string | null;
  dueAt: string | null;
  reference: string | null;
  details: Record<string, unknown> | null;
}

export interface FactRow {
  key: string;
  value: string;
  validFrom: string | null;
}

/** The totals printed on the exported page. A view's check holds its rows against them. */
export interface PrintedTotals {
  /** the total balance of a balance view, or the balance a list of movements ends at */
  balance?: number | null;
  /** the balance a list of movements starts from; nothing means zero */
  openingBalance?: number | null;
}

export interface SnapshotRows {
  asOfDate: string;
  printedTotals: PrintedTotals | null;
  balanceLines: BalanceLineRow[];
  events: EventRow[];
  filings: FilingRow[];
  notices: NoticeRow[];
  facts: FactRow[];
}

export const EMPTY_ROWS = {
  balanceLines: [],
  events: [],
  filings: [],
  notices: [],
  facts: [],
} as const satisfies Omit<SnapshotRows, 'asOfDate' | 'printedTotals'>;

export const round2 = (value: number): number => Math.round(value * 100) / 100 || 0;

const hash = (parts: ReadonlyArray<string | number | null>): string =>
  createHash('sha256')
    .update(parts.map(part => (part == null ? '' : String(part))).join('\u001f'))
    .digest('hex')
    .slice(0, 32);

/**
 * Gives every movement of one export the key it is known by across exports. Two exports that
 * overlap carry the same movement twice, and the key is what makes it count once. It is built
 * from what identifies the movement at the authority: the value date, the code, the amount, the
 * period and the reference.
 *
 * Two payments of the same amount on the same day are two movements, so the key also carries
 * the place of the row among the rows that look the same.
 */
export function eventFingerprints(events: readonly EventRow[]): string[] {
  const seen = new Map<string, number>();
  return events.map(event => {
    const base = hash([
      event.valueDate,
      event.eventCode,
      round2(event.amount).toFixed(2),
      event.period,
      event.taxYear,
      event.topicCode,
      event.reference,
    ]);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return occurrence === 0 ? base : hash([base, occurrence]);
  });
}

/** The same for letters: type, period, date of issue, amount and reference. */
export function noticeFingerprints(notices: readonly NoticeRow[]): string[] {
  const seen = new Map<string, number>();
  return notices.map(notice => {
    const base = hash([
      notice.noticeType,
      notice.period,
      notice.taxYear,
      notice.issuedAt,
      notice.amount == null ? null : round2(notice.amount).toFixed(2),
      notice.reference,
    ]);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return occurrence === 0 ? base : hash([base, occurrence]);
  });
}

/** What a filing row is the report of: the form and the period. Versions of it share the key. */
export function filingKey(
  filing: Pick<FilingRow, 'form' | 'periodFrom' | 'periodTo' | 'taxYear'>,
): string {
  return [filing.form, filing.periodFrom ?? '', filing.periodTo ?? '', filing.taxYear ?? ''].join(
    '|',
  );
}
