import { RECONCILIATION_TOLERANCE, type ReconciliationLine } from './reconciliation.helper.js';

/** An expense charge that still owes an employee, as a refund suggestion starts from. */
export interface ReimbursementCandidate {
  employee_id: string | null;
  open_amount: number | null;
  date: Date | string | null;
}

/** How many months before the salary's month an expense may be and still be suggested. */
export const SUGGESTION_WINDOW_MONTHS = 12;

/**
 * What a salary charge paid its employees beyond their nets and the refunds already linked to it:
 * the room left for expense refunds. An employee paid by a transfer of their own has a gap of
 * their own (a transfer the records do not expect at all is a gap in full); the employees paid by
 * a salary batch share the batch's gap.
 */
export function refundGapsOf(
  lines: readonly ReconciliationLine[],
  employeeIds: ReadonlySet<string>,
): { perEmployee: Map<string, number>; batch: number } {
  const perEmployee = new Map<string, number>();
  let batch = 0;
  for (const line of lines) {
    const toEmployee = !!line.counterpartyId && employeeIds.has(line.counterpartyId);
    if (line.kind === 'UNEXPECTED' && toEmployee) {
      perEmployee.set(line.counterpartyId!, line.difference);
    } else if (line.kind === 'NET_SALARY') {
      if (toEmployee) {
        perEmployee.set(line.counterpartyId!, line.difference);
      } else {
        batch += line.difference;
      }
    }
  }
  return { perEmployee, batch };
}

function monthsBefore(month: string, count: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const index = year * 12 + (monthNumber - 1) - count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

function dayOf(date: Date | string | null): string | null {
  if (!date) {
    return null;
  }
  if (typeof date === 'string') {
    return date.slice(0, 10);
  }
  // a date column comes as local midnight: read it in local time, not as UTC
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The expenses a salary charge may have refunded: those of an employee whom the charge paid more
 * than their net (after the refunds already linked), no larger than that extra, and from the
 * year before the salary's month. Without this, every expense any employee was ever owed shows up
 * on every salary charge.
 *
 * `lines` reconcile the charge's salary records, or for a charge without records its month's
 * calculated payroll; null when neither exists, and then the amounts are not narrowed.
 * `salaryMonth` is the salary's month (YYYY-MM); without it the date window is not applied.
 */
export function narrowReimbursementSuggestions<T extends ReimbursementCandidate>(params: {
  candidates: readonly T[];
  lines: readonly ReconciliationLine[] | null;
  employeeIds: ReadonlySet<string>;
  salaryMonth: string | null;
}): T[] {
  const gaps = params.lines ? refundGapsOf(params.lines, params.employeeIds) : null;
  const earliest = params.salaryMonth
    ? monthsBefore(params.salaryMonth, SUGGESTION_WINDOW_MONTHS)
    : null;
  return params.candidates.filter(candidate => {
    if (!candidate.employee_id) {
      return false;
    }
    if (gaps) {
      const gap = gaps.perEmployee.get(candidate.employee_id) ?? gaps.batch;
      if (gap <= RECONCILIATION_TOLERANCE) {
        return false;
      }
      if ((candidate.open_amount ?? 0) > gap + RECONCILIATION_TOLERANCE) {
        return false;
      }
    }
    const day = dayOf(candidate.date);
    return !earliest || !day || day >= earliest;
  });
}
