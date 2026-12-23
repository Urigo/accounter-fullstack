import { language, t } from '../i18n/index.js';
import { ROUTES } from '../router/routes.js';

/** One statutory filing a business makes each month, for the month before. */
export type FilingDeadline = {
  /** stable key: the kind and the reported month */
  id: string;
  /** what is filed and for which month, as the deadlines menu lists it */
  title: string;
  /** what is filed, for the header itself */
  shortTitle: string;
  /** the reported month, `YYYY-MM` */
  period: string;
  /** the last day to file, at local midnight */
  dueDate: Date;
  /** where in the app the filing is prepared */
  href: string;
};

type FilingKind = {
  key: string;
  shortTitle: string;
  /** day of the month after the reported one */
  dueDay: number;
  href: (period: string) => string;
};

/**
 * Israeli monthly filings and their statutory days, in the month after the reported one:
 *
 * - Form 102 (income tax withheld from salaries) and the Bituach Leumi report and payment: the 15th.
 * - The detailed VAT report (PCN874) of a monthly reporter: the 23rd.
 *
 * The dates are the statutory ones. When one falls on a weekend or a holiday the authorities
 * usually allow the next working day. That is not applied here, so a date shown is never later
 * than the real one. Bi-monthly VAT reporters are not modelled: for them every other VAT date
 * shown has nothing due.
 */
const MONTHLY_FILINGS: FilingKind[] = [
  {
    key: 'payroll',
    shortTitle: t('Form 102 & Bituach Leumi'),
    dueDay: 15,
    href: period => ROUTES.PAYROLL.MONTH(period),
  },
  {
    key: 'vat',
    shortTitle: t('VAT report'),
    dueDay: 23,
    href: period => ROUTES.REPORTS.VAT_MONTHLY_MONTH(period),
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
 * The next `count` filings due on or after `today`, earliest first. A filing due today is
 * included.
 */
export function upcomingFilingDeadlines(today: Date, count = 3): FilingDeadline[] {
  const day = startOfDay(today);
  const deadlines: FilingDeadline[] = [];
  // Filings for last month are due this month, those for this month next month: two reported
  // months always cover at least the next month of deadlines.
  for (const offset of [-1, 0, 1]) {
    const reported = new Date(day.getFullYear(), day.getMonth() + offset, 1);
    const period = `${reported.getFullYear()}-${String(reported.getMonth() + 1).padStart(2, '0')}`;
    const periodLabel = monthLabel.format(reported);
    for (const kind of MONTHLY_FILINGS) {
      const dueDate = new Date(reported.getFullYear(), reported.getMonth() + 1, kind.dueDay);
      if (dueDate < day) {
        continue;
      }
      deadlines.push({
        id: `${kind.key}-${period}`,
        title: t('{shortTitle} for {periodLabel}', { shortTitle: kind.shortTitle, periodLabel }),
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

/** Whole days from `today` to `dueDate`: 0 on the day itself. */
export function daysUntil(dueDate: Date, today: Date): number {
  const ms = startOfDay(dueDate).getTime() - startOfDay(today).getTime();
  return Math.round(ms / 86_400_000);
}

/** "today", "tomorrow" or "in N days" */
export function describeDaysUntil(days: number): string {
  if (days <= 0) return t('today');
  if (days === 1) return t('tomorrow');
  return t('in {days} days', { days });
}
