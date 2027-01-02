/**
 * The reports of a year, period by period: what the authority holds for each against what the
 * books say the report should be.
 */
import type { CurrentFiling } from './current-rows.helper.js';
import {
  compareAmounts,
  subjectKeys,
  type Difference,
  type StoredResolution,
} from './differences.helper.js';
import { round2 } from './rows.helper.js';

export type ReportingFrequency = 'MONTHLY' | 'BI_MONTHLY';

export interface ReportingPeriod {
  /** first day of the period */
  from: string;
  /** last day of the period */
  to: string;
  /** the months of the period, as `YYYY-MM` */
  months: string[];
}

const pad = (value: number): string => String(value).padStart(2, '0');

const lastDayOfMonth = (year: number, month: number): string =>
  `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;

/** The reporting periods of a calendar year. */
export function periodsOfYear(year: number, frequency: ReportingFrequency): ReportingPeriod[] {
  const length = frequency === 'MONTHLY' ? 1 : 2;
  const periods: ReportingPeriod[] = [];
  for (let first = 1; first <= 12; first += length) {
    const last = first + length - 1;
    const months: string[] = [];
    for (let month = first; month <= last; month++) months.push(`${year}-${pad(month)}`);
    periods.push({ from: `${year}-${pad(first)}-01`, to: lastDayOfMonth(year, last), months });
  }
  return periods;
}

/**
 * How often the business reports, read off the reports the authority holds: a report that spans
 * two months means bi-monthly. Null when no report tells.
 */
export function inferFrequency(
  filings: ReadonlyArray<Pick<CurrentFiling, 'periodFrom' | 'periodTo'>>,
): ReportingFrequency | null {
  let monthly = false;
  // The newest reports first: a business that moved from bi-monthly to monthly reports monthly.
  const sorted = [...filings].sort((a, b) =>
    (b.periodFrom ?? '').localeCompare(a.periodFrom ?? ''),
  );
  for (const filing of sorted) {
    if (!filing.periodFrom || !filing.periodTo) continue;
    const spansTwoMonths = filing.periodFrom.slice(0, 7) !== filing.periodTo.slice(0, 7);
    if (spansTwoMonths) return monthly ? 'MONTHLY' : 'BI_MONTHLY';
    monthly = true;
  }
  return monthly ? 'MONTHLY' : null;
}

/** What the books say a period's report should be. */
export interface BooksPeriodFigure {
  /** null when the books have no figure for the period; `note` then says why */
  amountDue: number | null;
  figures: Record<string, number>;
  /** a whole English sentence, or null */
  note: string | null;
}

export type PeriodFlag =
  /** the period has not ended, so no report is expected yet */
  | 'NOT_ENDED'
  /** the period ended and the authority's reports of the year do not show it */
  | 'NOT_AT_AUTHORITY'
  /** the authority expects a report for the period and has none */
  | 'NOT_FILED'
  | 'FILED_LATE'
  | 'AMENDED'
  | 'SET_BY_AUTHORITY';

export interface PeriodComparison {
  period: ReportingPeriod;
  filing: CurrentFiling | null;
  books: BooksPeriodFigure | null;
  difference: Difference;
  flags: PeriodFlag[];
}

/** Adds up the months of a period. One month without a figure leaves the period without one. */
export function booksOfPeriod(
  period: ReportingPeriod,
  booksByMonth: ReadonlyMap<string, BooksPeriodFigure>,
): BooksPeriodFigure | null {
  const months = period.months.map(month => booksByMonth.get(month));
  if (months.every(month => month === undefined)) return null;
  const figures: Record<string, number> = {};
  let amountDue: number | null = 0;
  let note: string | null = null;
  for (const month of months) {
    if (!month || month.amountDue == null) {
      amountDue = null;
      note ??= month?.note ?? null;
      continue;
    }
    note ??= month.note;
    if (amountDue != null) amountDue = round2(amountDue + month.amountDue);
    for (const [name, value] of Object.entries(month.figures)) {
      figures[name] = round2((figures[name] ?? 0) + value);
    }
  }
  return { amountDue, figures: amountDue == null ? {} : figures, note };
}

export function comparePeriods({
  form,
  year,
  frequency,
  filings,
  booksByMonth,
  resolutions,
  today,
}: {
  form: string;
  year: number;
  frequency: ReportingFrequency;
  /** the reports of the account as they stand, of any year */
  filings: readonly CurrentFiling[];
  booksByMonth: ReadonlyMap<string, BooksPeriodFigure>;
  resolutions: ReadonlyMap<string, StoredResolution>;
  today: string;
}): PeriodComparison[] {
  const ofForm = filings.filter(filing => filing.form === form);
  const ofYear = ofForm.filter(
    filing => filing.taxYear === year || filing.periodFrom?.startsWith(`${year}-`),
  );
  // The authority's reports of this year were loaded, so a period it does not show is missing.
  const yearWasLoaded = ofYear.length > 0;

  return periodsOfYear(year, frequency).map(period => {
    const filing =
      ofYear.find(candidate => candidate.periodFrom === period.from) ??
      ofYear.find(
        candidate =>
          candidate.periodTo === period.to ||
          (!!candidate.periodFrom &&
            candidate.periodFrom >= period.from &&
            candidate.periodFrom <= period.to),
      ) ??
      null;
    const books = booksOfPeriod(period, booksByMonth);
    const ended = period.to < today;
    const flags: PeriodFlag[] = [];
    const subjectKey = subjectKeys.period(form, period.from);

    let authority: number | null = filing?.amountDue ?? null;
    if (filing) {
      if (filing.filed === false && filing.required !== false) flags.push('NOT_FILED');
      if ((filing.daysLate ?? 0) > 0) flags.push('FILED_LATE');
      if (filing.version === 'AMENDED') flags.push('AMENDED');
      if (filing.version === 'SET_BY_AUTHORITY') flags.push('SET_BY_AUTHORITY');
    } else if (!ended) {
      flags.push('NOT_ENDED');
    } else if (yearWasLoaded) {
      flags.push('NOT_AT_AUTHORITY');
      // Nothing was reported, so the authority holds nothing for the period.
      authority = 0;
    }

    return {
      period,
      filing,
      books,
      difference: compareAmounts({
        subjectKey,
        authority,
        books: ended || filing ? (books?.amountDue ?? null) : null,
        resolution: resolutions.get(subjectKey),
      }),
      flags,
    };
  });
}
