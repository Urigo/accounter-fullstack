import {
  EmployeeExpenseScope,
  EmployeeExpenseStatus,
  type Currency,
} from '../../gql/schema-types.js';
import { formatAmountWithCurrency, joinAmounts } from '../../helpers/currency.js';
import {
  formatTimelessDate,
  formatTimelessDateString,
  type TimelessDateString,
} from '../../helpers/dates.js';
import { t } from '../../i18n/index.js';

export const SCOPE_LABELS: Record<EmployeeExpenseScope, string> = {
  [EmployeeExpenseScope.Both]: t('Office and trips'),
  [EmployeeExpenseScope.Local]: t('Office only'),
  [EmployeeExpenseScope.Trip]: t('Trips only'),
};

/** What the status of an expense is told from. */
export type StatusOf = {
  readonly status: EmployeeExpenseStatus;
  readonly waitsForManager: boolean;
  readonly paidAt?: string | null;
};

/** What a status means to whoever reads the list; a sent expense waits for one of two people. */
export function statusLabel(expense: StatusOf): string {
  switch (expense.status) {
    case EmployeeExpenseStatus.Draft:
      return t('Not sent');
    case EmployeeExpenseStatus.Submitted:
      return expense.waitsForManager ? t('Waiting for the manager') : t('Waiting for approval');
    case EmployeeExpenseStatus.Rejected:
      return t('Sent back');
    case EmployeeExpenseStatus.Approved:
      return t('Approved');
    case EmployeeExpenseStatus.Paid:
      return expense.paidAt
        ? t('Paid back on {date}', {
            date: formatTimelessDate(expense.paidAt as TimelessDateString),
          })
        : t('Paid back');
  }
}

type Money = { readonly raw: number; readonly currency: Currency };

/** The sums, one for each currency: `€ 120.00 + $ 30.00`. */
export function formatTotals(amounts: readonly Money[]): string {
  const totals = new Map<Currency, number>();
  for (const { raw, currency } of amounts) {
    totals.set(currency, (totals.get(currency) ?? 0) + raw);
  }
  return joinAmounts(
    [...totals].map(([currency, total]) => formatAmountWithCurrency(total, currency)),
  );
}

/** The day of a moment, the way the days of the expenses are written. */
export function formatDayOf(time: string): string {
  return formatTimelessDate(formatTimelessDateString(new Date(time)));
}

/** `01/05/26 – 05/05/26`; one date alone when that is all there is. */
export function formatDates(from: string | null, to: string | null): string {
  return [from, to]
    .filter(date => date !== null)
    .map(date => formatTimelessDate(date as TimelessDateString))
    .join(' – ');
}
