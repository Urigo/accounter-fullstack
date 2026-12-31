import {
  NetSuitePayableProblem,
  NetSuitePayableType,
  NetSuitePaymentMethod,
} from '../../../gql/schema-types.js';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { t } from '../../../i18n/index.js';
import type { NetsuitePaymentsQuery$data } from '../../../relay/__generated__/NetsuitePaymentsQuery.graphql.js';

/** What can be paid together, and how much of it: the rules of the server, for the screen. */

export type Payable = NetsuitePaymentsQuery$data['netSuiteOpenPayables'][number];

/** What a person changed before paying; what is not here stays as NetSuite has it */
export type PayableEdit = {
  /** How much of what is owed to settle, before tax is withheld */
  gross?: number;
  withholdingRate?: number;
};

export type PayableKind = 'all' | 'vendors' | 'employees';

export const PAYABLE_TYPE_LABELS: Record<NetSuitePayableType, string> = {
  [NetSuitePayableType.Bill]: t('Bill'),
  [NetSuitePayableType.ExpenseReport]: t('Expense report'),
  [NetSuitePayableType.JournalEntry]: t('Journal entry'),
};

/** What stands in the way of paying it with a bank file, in words */
export function problemText(problem: NetSuitePayableProblem, payable: Payable): string {
  switch (problem) {
    case NetSuitePayableProblem.InAnotherBatch:
      return t('Already in {batch}', { batch: payable.batchName ?? '' });
    case NetSuitePayableProblem.AlreadyPaid:
      return t('Already paid back');
    case NetSuitePayableProblem.OtherCurrency:
      return t('Not in shekels');
    case NetSuitePayableProblem.OtherMethod:
      return t('NetSuite says: {method}', { method: payable.paymentMethod ?? '' });
    case NetSuitePayableProblem.NoBankAccount:
      return t('No bank details');
    case NetSuitePayableProblem.NoTaxId:
      return t('No valid ID or company number');
    case NetSuitePayableProblem.CertificateUnreadable:
      return t('Withholding certificate not seen');
  }
}

/** What NetSuite says that only needs a second look, so it stops nobody from paying */
const NO_OBSTACLE: ReadonlySet<NetSuitePayableProblem> = new Set([
  NetSuitePayableProblem.OtherMethod,
  NetSuitePayableProblem.CertificateUnreadable,
]);

/** What the rate of withheld tax goes by; null when NetSuite has neither a certificate nor a group */
export function withholdingSource(
  { certificateUntil, group }: Payable['withholding'],
  payOn: TimelessDateString,
): { text: string; hasEnded: boolean } | null {
  if (certificateUntil) {
    const date = formatTimelessDate(certificateUntil as TimelessDateString);
    return certificateUntil < payOn
      ? { text: t('Certificate ended {date}', { date }), hasEnded: true }
      : { text: t('Certificate until {date}', { date }), hasEnded: false };
  }
  return group ? { text: t('Group {name}', { name: group }), hasEnded: false } : null;
}

/** Whether it can be in a batch at all: not when another one has it */
export function isPayable(payable: Pick<Payable, 'problems'>): boolean {
  return !payable.problems.includes(NetSuitePayableProblem.InAnotherBatch);
}

/** Whether the employee has the money already, and only NetSuite does not know */
export function isPaidBack(payable: Pick<Payable, 'problems'>): boolean {
  return payable.problems.includes(NetSuitePayableProblem.AlreadyPaid);
}

/** Whether a bank file can pay it */
export function fitsBankFile(payable: Pick<Payable, 'problems'>): boolean {
  return payable.problems.every(problem => NO_OBSTACLE.has(problem));
}

/** What is paid of it, and the tax that is kept, to the agora like the server */
export function toPay(
  payable: Pick<Payable, 'open' | 'withholding'>,
  edit: PayableEdit | undefined,
): { gross: number; rate: number; withheld: number; amount: number } {
  const gross = edit?.gross ?? payable.open;
  const rate = edit?.withholdingRate ?? payable.withholding.rate;
  const withheld = round((gross * rate) / 100);
  return { gross, rate, withheld, amount: round(gross - withheld) };
}

function round(amount: number): number {
  return Math.round((amount + Number.EPSILON * Math.sign(amount)) * 100) / 100;
}

/** Why an edited line cannot be paid, and which field to correct; null when it can */
export function editProblem(
  payable: Pick<Payable, 'open'>,
  edit: PayableEdit | undefined,
): { field: keyof PayableEdit; text: string } | null {
  if (edit?.gross !== undefined && !(edit.gross > 0 && edit.gross <= payable.open)) {
    return { field: 'gross', text: t('Above 0, and at most what is still owed') };
  }
  if (
    edit?.withholdingRate !== undefined &&
    !(edit.withholdingRate >= 0 && edit.withholdingRate < 100)
  ) {
    return { field: 'withholdingRate', text: t('From 0 to below 100 percent') };
  }
  return null;
}

export function ofKind(payables: readonly Payable[], kind: PayableKind): Payable[] {
  return payables.filter(
    ({ isEmployee }) => kind === 'all' || isEmployee === (kind === 'employees'),
  );
}

/** Finds by who is owed, the number of the bill and what is written on it */
export function matchesSearch(payable: Payable, search: string): boolean {
  const wanted = search.trim().toLowerCase();
  return (
    !wanted ||
    [payable.entityName, payable.legalName, payable.number, payable.memo].some(text =>
      text?.toLowerCase().includes(wanted),
    )
  );
}

/** `masav-2026-12-30`, and `masav-2026-12-30-2` when that name was already used */
export function newBatchName(
  method: NetSuitePaymentMethod,
  date: TimelessDateString,
  names: readonly string[],
): string {
  const base = `${method === NetSuitePaymentMethod.Masav ? 'masav' : 'payment'}-${date}`;
  const used = new Set(names);
  if (!used.has(base)) {
    return base;
  }
  let count = 2;
  while (used.has(`${base}-${count}`)) {
    count += 1;
  }
  return `${base}-${count}`;
}
