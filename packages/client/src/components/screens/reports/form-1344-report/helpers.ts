import type { Report1344Column } from '../../../../gql/schema-types.js';
import {
  FALLBACK_MIN_YEAR,
  includeYears,
  listYearsLatestFirst,
} from '../../../../hooks/use-business-year-range.js';

/** The first tax year the server fills the form for */
export const MIN_FORM_1344_YEAR = 2000;

/**
 * Latest first, from the current year back to the business's first year. The selected year stays
 * listed even outside that range, so the select never renders blank.
 */
export function selectableForm1344Years(
  today: Date = new Date(),
  {
    firstYear = FALLBACK_MIN_YEAR,
    selectedYear,
  }: { firstYear?: number; selectedYear?: number } = {},
): number[] {
  const current = today.getFullYear();
  const minYear = Math.min(Math.max(firstYear, MIN_FORM_1344_YEAR), current);
  return listYearsLatestFirst(includeYears({ minYear, maxYear: current }, [selectedYear]));
}

/**
 * The tax year the page shows: the URL's `?year=` when the form covers it, otherwise the year the
 * annual audit is closing, the previous one.
 */
export function resolveForm1344Year(yearParam: string | null, today: Date = new Date()): number {
  const current = today.getFullYear();
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    const year = Number(yearParam);
    if (year >= MIN_FORM_1344_YEAR && year <= current) {
      return year;
    }
  }
  return current - 1;
}

/** The PDF's default name: the browser names a printed page after its title */
export function form1344FileName(year: number): string {
  return `form-1344-${year}`;
}

/** What the paper form prints over each column and under it; the form is Hebrew in both languages */
export const FORM_1344_COLUMN_LABELS: Record<
  Report1344Column,
  {
    label: string;
    /** The footnote the heading refers to */
    note?: number;
    /** The field of the individual's return (form 1301), where the column has one */
    field1301?: string;
  }
> = {
  BUSINESS: { label: 'הפסד מעסק', field1301: '079' },
  CAPITAL: {
    label: 'הפסדי הון למעט הפסדי הון מניירות ערך נסחרים שנוצרו עד 31.12.2005',
    field1301: '166',
  },
  SECURITIES_UNTIL_2005: {
    label: 'הפסדי הון מניירות ערך נסחרים שנוצרו עד 31.12.2005',
    field1301: '160',
  },
  REAL_SECURITIES: { label: '״הפסד ריאלי מניירות ערך״', note: 1 },
  BUILDING_RENTAL: { label: 'הפסד מהשכרת בניין', field1301: '179' },
  TECHNOLOGY_ENTERPRISE: { label: 'הפסד ממפעל טכנולוגי' },
  OTHER: { label: 'הפסד אחר המוגבל בקיזוז', note: 2 },
};

/** Printed on top of a form that has errors, screen and paper: such a form is not to be filed */
export const FORM_1344_INVALID_MARK = 'לא תקין – לא להגשה';

/** The rows' texts, by their number on the form */
export const FORM_1344_ROW_LABELS = {
  opening: 'הפסדים מועברים משנים קודמות',
  currentYear: 'הפסדים שנוצרו השנה',
  total: 'סה״כ הפסדים הניתנים לקיזוז',
  utilized: 'הפסדים שקוזזו בשנת המס בדוח התאמה לצורכי מס',
} as const;

/**
 * What a person typed into a cell, as whole shekels: thousands separators are fine, a sign is not
 * (the form shows losses as positive amounts). Half a shekel goes down, as the server and form 6111
 * round a loss. `null` when it is not an amount.
 */
export function parseLossAmount(text: string): number | null {
  const plain = text.replaceAll(/[\s,]/g, '');
  return /^\d{1,15}(\.\d+)?$/.test(plain) ? Math.ceil(Number(plain) - 0.5) || 0 : null;
}
