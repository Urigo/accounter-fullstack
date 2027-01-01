import { language, t } from '../i18n/index.js';
import { ROUTES } from '../router/routes.js';

/** One thing a business files or pays every month. */
export type MonthlyDeadline = {
  /** stable key: the kind and the month it is for */
  id: string;
  /** what is filed or paid and for which month, as the deadlines menu lists it */
  title: string;
  /** what is filed or paid, for the header itself */
  shortTitle: string;
  /** the reported month, or the month the salaries are for, `YYYY-MM` */
  period: string;
  /** the last day to file or pay, at local midnight */
  dueDate: Date;
  /** where in the app it is prepared */
  href: string;
};

type DeadlineKind = {
  key: string;
  shortTitle: string;
  dueDay: number;
  /** `next`: due in the month after the period. `same`: due within the period itself. */
  dueMonth: 'same' | 'next';
  /** Only for businesses that pay workers through Deel */
  deelOnly?: boolean;
  /** Only while the contracts of clients are billed monthly; kept after its day until it is done */
  clientDocuments?: boolean;
  href: (period: string) => string;
};

/**
 * What an Israeli business files and pays each month:
 *
 * - The documents that bill clients by their contracts for the month: dated, and so due, on the 1st
 *   of the next month. The app knows when they were issued, so this one goes away when it is done,
 *   and stays when its day has passed and it was not.
 * - Salaries of Israeli employees: the 1st of the next month. A target rather than the legal limit,
 *   which is the 9th.
 * - Form 102 (income tax withheld from salaries) and the Bituach Leumi report and payment: the 15th
 *   of the next month.
 * - The detailed VAT report (PCN874) of a monthly reporter: the 23rd of the next month.
 * - Salaries paid through Deel: the 23rd of the month itself. Not a statutory date: the transfer
 *   has to reach Deel in time for it to pay the workers by the end of the month.
 *
 * Weekends and holidays are not applied. For a filing the authorities usually allow the next
 * working day, so the date shown is never later than the real one; a salary payment that lands on
 * one has to be made before it, which the menu says. Bi-monthly VAT reporters are not modelled: for
 * them every other VAT date shown has nothing due.
 */
const MONTHLY_DEADLINES: DeadlineKind[] = [
  // First, so that it comes before the salaries of the same day
  {
    key: 'client-documents',
    shortTitle: t('Client documents'),
    dueDay: 1,
    dueMonth: 'next',
    clientDocuments: true,
    href: period => ROUTES.DOCUMENTS.ISSUE_DOCUMENTS_FOR(period),
  },
  {
    key: 'israeli-salaries',
    shortTitle: t('Israeli salaries'),
    dueDay: 1,
    dueMonth: 'next',
    href: period => ROUTES.PAYROLL.MONTH(period),
  },
  {
    key: 'payroll',
    shortTitle: t('Form 102 & Bituach Leumi'),
    dueDay: 15,
    dueMonth: 'next',
    href: period => ROUTES.PAYROLL.MONTH(period),
  },
  {
    key: 'vat',
    shortTitle: t('VAT report'),
    dueDay: 23,
    dueMonth: 'next',
    href: period => ROUTES.REPORTS.VAT_MONTHLY_MONTH(period),
  },
  {
    key: 'deel-salaries',
    shortTitle: t('Deel salaries'),
    dueDay: 23,
    dueMonth: 'same',
    deelOnly: true,
    href: () => ROUTES.WORKERS.ALL,
  },
];

// Plain Intl and string math rather than date-fns' format: this module is in the header, and so in
// the first bundle every screen loads.
const monthLabel = new Intl.DateTimeFormat(language === 'he' ? 'he-IL' : 'en-US', {
  month: 'short',
  year: 'numeric',
});
const dayMonthLabel = new Intl.DateTimeFormat(language === 'he' ? 'he-IL' : 'en-GB', {
  day: 'numeric',
  month: 'short',
});

/** "15 Dec" */
export function formatDayMonth(date: Date): string {
  return dayMonthLabel.format(date);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The next `count` deadlines on or after `today`, earliest first. One due today is included.
 * Deel salaries are listed only with `paysThroughDeel`, and the documents of clients only with
 * `clientDocuments`: last month's while some are `outstanding`, even after their day, and the
 * months after while contracts are billed at all (`due`).
 */
export function upcomingDeadlines(
  today: Date,
  count = 3,
  {
    paysThroughDeel = false,
    clientDocuments,
  }: {
    paysThroughDeel?: boolean;
    clientDocuments?: { outstanding: number; due: number };
  } = {},
): MonthlyDeadline[] {
  const day = startOfDay(today);
  const deadlines: MonthlyDeadline[] = [];
  // Most deadlines of last month fall in this month, and those of this month in the next one:
  // three periods always cover at least the next month of deadlines.
  for (const offset of [-1, 0, 1]) {
    const month = new Date(day.getFullYear(), day.getMonth() + offset, 1);
    const period = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    const periodLabel = monthLabel.format(month);
    for (const kind of MONTHLY_DEADLINES) {
      if (kind.deelOnly && !paysThroughDeel) {
        continue;
      }
      const dueMonth = month.getMonth() + (kind.dueMonth === 'next' ? 1 : 0);
      const dueDate = new Date(month.getFullYear(), dueMonth, kind.dueDay);
      const toIssue =
        kind.clientDocuments && offset === -1 ? (clientDocuments?.outstanding ?? 0) : 0;
      if (kind.clientDocuments) {
        if (!(offset === -1 ? toIssue : clientDocuments?.due)) {
          continue;
        }
      } else if (dueDate < day) {
        continue;
      }
      deadlines.push({
        id: `${kind.key}-${period}`,
        title: toIssue
          ? t('{shortTitle} for {periodLabel}: {count} to issue', {
              shortTitle: kind.shortTitle,
              periodLabel,
              count: toIssue,
            })
          : t('{shortTitle} for {periodLabel}', { shortTitle: kind.shortTitle, periodLabel }),
        shortTitle: kind.shortTitle,
        period,
        dueDate,
        href: kind.href(period),
      });
    }
  }
  return deadlines
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
    .slice(0, Math.max(0, count));
}

/** Whole days from `today` to `dueDate`: 0 on the day itself, negative after it. */
export function daysUntil(dueDate: Date, today: Date): number {
  const ms = startOfDay(dueDate).getTime() - startOfDay(today).getTime();
  return Math.round(ms / 86_400_000);
}

/** "today", "tomorrow", "in N days", or for one that has passed "yesterday" or "N days ago" */
export function describeDaysUntil(days: number): string {
  if (days < -1) return t('{days} days ago', { days: -days });
  if (days === -1) return t('yesterday');
  if (days === 0) return t('today');
  if (days === 1) return t('tomorrow');
  return t('in {days} days', { days });
}
