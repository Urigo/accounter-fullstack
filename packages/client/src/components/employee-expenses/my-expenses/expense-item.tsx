import type { ReactElement, ReactNode } from 'react';
import type { Currency, EmployeeExpenseStatus, FlightClass } from '../../../gql/schema-types.js';
import { FLIGHT_CLASS_LABELS, nightsLabel } from '../../../helpers/business-trips.js';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { inOneLine, t } from '../../../i18n/index.js';
import { ExpenseStatusBadge, ReceiptThumbnail } from '../expense-parts.js';

/** What a line of the list shows of an expense. */
export type ListedExpense = {
  readonly id: string;
  readonly employeeName: string;
  readonly type: { readonly id: string; readonly name: string };
  readonly date: string;
  readonly amount: {
    readonly raw: number;
    readonly currency: Currency;
    readonly formatted: string;
  };
  readonly merchant: string | null | undefined;
  readonly description: string | null | undefined;
  readonly nights: number | null | undefined;
  readonly flightClass: FlightClass | null | undefined;
  readonly rentalDays: number | null | undefined;
  readonly receiptUrl: string | null | undefined;
  readonly receiptImageUrl: string | null | undefined;
  readonly status: EmployeeExpenseStatus;
  readonly waitsForManager: boolean;
  readonly rejectionReason: string | null | undefined;
  readonly paidAt: string | null | undefined;
  readonly possibleDuplicate: boolean;
};

/** What else is known about an expense that the trip's tax ceilings depend on. */
function detailOf(expense: ListedExpense): string | null {
  if (expense.nights) {
    return nightsLabel(expense.nights);
  }
  if (expense.flightClass) {
    return FLIGHT_CLASS_LABELS[expense.flightClass];
  }
  if (expense.rentalDays) {
    return expense.rentalDays === 1
      ? t('1 day of rental')
      : t('{count} days of rental', { count: expense.rentalDays });
  }
  return null;
}

/** One expense, for a phone's width first: the receipt, what and when, the amount and its status. */
export function ExpenseItem({
  expense,
  showEmployee = false,
  onOpen,
  actions,
}: {
  expense: ListedExpense;
  showEmployee?: boolean;
  /** Opens it to be corrected; left out when it cannot be */
  onOpen?: () => void;
  actions?: ReactNode;
}): ReactElement {
  const facts = [
    formatTimelessDate(expense.date as TimelessDateString),
    expense.merchant,
    detailOf(expense),
  ].filter(Boolean);
  const title = showEmployee
    ? t('{type}, {name}', { type: expense.type.name, name: expense.employeeName })
    : expense.type.name;

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <ReceiptThumbnail expense={expense} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex items-baseline justify-between gap-3 text-base font-medium">
          {onOpen ? (
            <button
              type="button"
              className="min-w-0 text-start break-words hover:underline"
              onClick={onOpen}
            >
              {title}
            </button>
          ) : (
            <p className="min-w-0 break-words">{title}</p>
          )}
          <bdi dir="ltr" className="shrink-0 tabular-nums">
            {expense.amount.formatted}
          </bdi>
        </div>
        <p className="text-hc-fg-2">{inOneLine(facts)}</p>
        {expense.description && <p className="break-words">{expense.description}</p>}
        {expense.rejectionReason && (
          <p className="text-red-700">
            {t('Sent back: {reason}', { reason: expense.rejectionReason })}
          </p>
        )}
        {expense.possibleDuplicate && (
          <p className="text-amber-800">
            {t(
              'Maybe entered twice: another expense has the same receipt, or the same day and amount.',
            )}
          </p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
          <ExpenseStatusBadge expense={expense} />
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      </div>
    </li>
  );
}
