import {
  DevelopmentArea,
  Report901aForm908Status,
  Report901aIssueSeverity,
  Report901aRowKind,
} from '../../../../gql/graphql.js';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import {
  FALLBACK_MIN_YEAR,
  includeYears,
  listYearsLatestFirst,
} from '../../../../hooks/use-business-year-range.js';

/** The first tax year the form (and the server's report) covers */
export const MIN_FORM_901A_YEAR = 2011;

/** The form's table has four lines for individual markets (rows 2-5) */
export const FORM_901A_MARKET_SLOTS = 4;

/**
 * Latest first, from the current year back to the business's first year (`useBusinessYearRange`),
 * but never before the first year of the form. The selected year stays listed even outside that
 * range, so the select never renders blank.
 */
export function selectableForm901aYears(
  today: Date = new Date(),
  {
    firstYear = FALLBACK_MIN_YEAR,
    selectedYear,
  }: { firstYear?: number; selectedYear?: number } = {},
): number[] {
  const current = today.getFullYear();
  const minYear = Math.min(Math.max(firstYear, MIN_FORM_901A_YEAR), current);
  return listYearsLatestFirst(includeYears({ minYear, maxYear: current }, [selectedYear]));
}

/**
 * The tax year the page shows: the URL's `?year=` when it is a year the form covers, otherwise the
 * year the annual audit is closing — the previous one.
 */
export function resolveForm901aYear(yearParam: string | null, today: Date = new Date()): number {
  const current = today.getFullYear();
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    const year = Number.parseInt(yearParam, 10);
    if (year >= MIN_FORM_901A_YEAR && year <= current) {
      return year;
    }
  }
  return Math.max(MIN_FORM_901A_YEAR, current - 1);
}

/** The PDF's default name: the browser names a printed page after its title */
export function form901aFileName(year: number): string {
  return `form-901a-${year}`;
}

/** Whole shekels with thousands separators, no currency sign (the column header says ש״ח) */
export function formatFormAmount(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = formatStringifyAmount(Math.abs(rounded), 0);
  return rounded < 0 ? `−${formatted}` : formatted;
}

/** A share in percent with 2 decimals */
export function formatFormPercent(percent: number): string {
  return `${formatStringifyAmount(percent, 2)}%`;
}

/** `YYYY-MM-DD` as `D/M/YYYY`; anything else is returned as it came */
export function formatFormDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) {
    return date;
  }
  return `${day}/${month}/${year}`;
}

/** A tick box as the printed form shows it */
export function checkbox(checked: boolean | null | undefined): '☑' | '☐' {
  return checked ? '☑' : '☐';
}

export type FormRowInput = {
  id: string;
  kind: Report901aRowKind;
  marketName?: string | null;
  marketCode?: string | null;
  revenue: { raw: number };
  sharePercent: number;
  markOnForm?: boolean | null;
};

/** One filled line of the markets table */
export type FormLine = {
  id: string;
  /** The form's row number; null for a market beyond the four lines the form has */
  number: number | null;
  label: string;
  /**
   * Whether the line has a √ box, and if it is ticked: null for a box the server could not decide
   * (unknown population), to be ticked by hand
   */
  box: { checked: boolean | null } | null;
  revenue: number;
  sharePercent: number;
};

/** A line of the table that is left blank (a market slot with no market) */
export type BlankLine = { id: string; number: number; label: null };

export type FormTable = {
  /** Row 1 */
  israel: FormLine;
  /** Rows 2-5, blank slots padded; more than four markets are all kept (the extra ones unnumbered) */
  markets: (FormLine | BlankLine)[];
  /** How many markets there are beyond the form's four lines */
  extraMarkets: number;
  /** Row 6 */
  otherMarkets: FormLine;
  /** Row 7; the share is left out (null) when there is no revenue to take a share of */
  total: { revenue: number; sharePercent: number | null };
};

const EMPTY_ROW = {
  revenue: { raw: 0 },
  sharePercent: 0,
  markOnForm: null,
};

/** The label of a market line: its name, or its code when the name is missing */
function marketLabel(row: FormRowInput): string {
  return row.marketName?.trim() || row.marketCode || '';
}

/**
 * Lays the server's rows out as the form's seven lines. Israel and the other markets are always
 * there (as zero when the server sent none); the individual markets fill rows 2-5 in the order sent
 * and the free lines stay blank. A market beyond the fourth is never dropped: it follows row 5 with
 * no row number.
 */
export function buildFormTable(rows: readonly FormRowInput[], total: number): FormTable {
  const israelRow = rows.find(row => row.kind === Report901aRowKind.Israel);
  const otherRow = rows.find(row => row.kind === Report901aRowKind.OtherMarkets);
  const marketRows = rows.filter(row => row.kind === Report901aRowKind.Market);

  const markets: FormTable['markets'] = marketRows.map((row, index) => ({
    id: row.id,
    number: index < FORM_901A_MARKET_SLOTS ? index + 2 : null,
    label: marketLabel(row),
    box: { checked: row.markOnForm ?? null },
    revenue: row.revenue.raw,
    sharePercent: row.sharePercent,
  }));
  for (let slot = markets.length; slot < FORM_901A_MARKET_SLOTS; slot++) {
    markets.push({ id: `blank-${slot + 2}`, number: slot + 2, label: null });
  }

  const israel = israelRow ?? { ...EMPTY_ROW, id: 'israel' };
  const other: Pick<FormRowInput, 'id' | 'revenue' | 'sharePercent' | 'markOnForm'> = otherRow ?? {
    ...EMPTY_ROW,
    id: 'other-markets',
  };

  return {
    israel: {
      id: israel.id,
      number: 1,
      label: 'ישראל',
      box: null,
      revenue: israel.revenue.raw,
      sharePercent: israel.sharePercent,
    },
    markets,
    extraMarkets: Math.max(0, marketRows.length - FORM_901A_MARKET_SLOTS),
    otherMarkets: {
      id: other.id,
      number: 6,
      label: 'שווקים אחרים',
      // the form has a box on this line too; ticked only when the server says so
      box: { checked: other.markOnForm ?? null },
      revenue: other.revenue.raw,
      sharePercent: other.sharePercent,
    },
    total: { revenue: total, sharePercent: total === 0 ? null : 100 },
  };
}

export type HeaderBoxes = {
  /** The "form 908 filed" boxes: not obliged / yes, with the filing date */
  form908: { notRequired: boolean; filed: boolean; filedOn: string | null };
  /** The development area boxes: A / other */
  developmentArea: { areaA: boolean; other: boolean };
};

/**
 * The header's tick boxes. Form 908 follows the server's status: "not obliged" or "filed" (with its
 * date), and neither box for a status the books cannot tell (the issues say so). A missing
 * development area leaves both of its boxes empty, and a distributed one ticks both.
 */
export function headerBoxes(header: {
  form908Status: Report901aForm908Status;
  form908FiledOn?: string | null;
  developmentArea?: DevelopmentArea | null;
}): HeaderBoxes {
  const filed = header.form908Status === Report901aForm908Status.Filed;
  return {
    form908: {
      notRequired: header.form908Status === Report901aForm908Status.NotRequired,
      filed,
      filedOn: filed ? (header.form908FiledOn ?? null) : null,
    },
    developmentArea: {
      // a distributed enterprise (מפעל מבוזר) has sites in both: both boxes are ticked
      areaA:
        header.developmentArea === DevelopmentArea.AreaA ||
        header.developmentArea === DevelopmentArea.Distributed,
      other:
        header.developmentArea === DevelopmentArea.Other ||
        header.developmentArea === DevelopmentArea.Distributed,
    },
  };
}

export type IssueInput = {
  id: string;
  code: string;
  severity: Report901aIssueSeverity;
  message: string;
};

export type IssueGroup<T extends IssueInput = IssueInput> = {
  severity: Report901aIssueSeverity;
  issues: T[];
};

const SEVERITY_ORDER = [
  Report901aIssueSeverity.Error,
  Report901aIssueSeverity.Warning,
  Report901aIssueSeverity.Info,
];

export const SEVERITY_LABELS: Record<Report901aIssueSeverity, string> = {
  [Report901aIssueSeverity.Error]: 'Errors',
  [Report901aIssueSeverity.Warning]: 'Warnings',
  [Report901aIssueSeverity.Info]: 'For information',
};

/** The issues grouped by severity, errors first; empty groups are left out */
export function groupIssues<T extends IssueInput>(issues: readonly T[]): IssueGroup<T>[] {
  return SEVERITY_ORDER.map(severity => ({
    severity,
    issues: issues.filter(issue => issue.severity === severity),
  })).filter(group => group.issues.length > 0);
}

export function countErrors(issues: readonly IssueInput[]): number {
  return issues.filter(issue => issue.severity === Report901aIssueSeverity.Error).length;
}
