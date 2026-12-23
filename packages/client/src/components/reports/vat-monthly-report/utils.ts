import { format, subMonths } from 'date-fns';
import type { Pcn874RecordType } from '../../../gql/graphql.js';
import type { TimelessDateString } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';

/**
 * The month the VAT report opens on by default: the previous month. The current month is still
 * ongoing, so its report is incomplete - the previous month is the one users actually work on.
 * Anchored to the 15th, matching how `monthDate` is represented throughout the report filters.
 */
export function getDefaultVatReportMonth(): TimelessDateString {
  return format(subMonths(new Date(), 1), 'yyyy-MM-15') as TimelessDateString;
}

/** The URL parameter that holds the report's filter. */
/** The old URL form: the whole filter as JSON in one parameter. Still read, then replaced. */
export const VAT_REPORT_FILTER_PARAM = 'vatMonthlyReportFilters';

/** `?business=`: a business of the user other than the admin business. */
export const VAT_REPORT_BUSINESS_PARAM = 'business';
/** `?type=income` / `?type=expense`: one side of the report only. */
export const VAT_REPORT_TYPE_PARAM = 'type';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `2026-10` from any day of the month. */
export function vatReportMonth(monthDate: string): string {
  return monthDate.slice(0, 7);
}

/** The month before (`-1`) or after (`1`) `month` (`yyyy-MM`). */
export function shiftVatReportMonth(month: string, by: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * The report of one month: `/reports/vat-monthly/2026-10`, with `?business=` only for a business
 * other than the admin business and `?type=` only when one side is asked for.
 */
export function vatReportHref(
  filter: Pick<VatReportFilter, 'monthDate' | 'financialEntityId' | 'chargesType'>,
  adminBusinessId: string | undefined,
): string {
  const params = new URLSearchParams();
  if (filter.financialEntityId && filter.financialEntityId !== adminBusinessId) {
    params.set(VAT_REPORT_BUSINESS_PARAM, filter.financialEntityId);
  }
  if (filter.chargesType && filter.chargesType !== 'ALL') {
    params.set(VAT_REPORT_TYPE_PARAM, filter.chargesType.toLowerCase());
  }
  const query = params.toString();
  return `/reports/vat-monthly/${vatReportMonth(filter.monthDate)}${query ? `?${query}` : ''}`;
}

/**
 * The report a URL asks for: the month from the path (the previous month when there is none), the
 * business from `?business=` or the admin business, and the side from `?type=`.
 */
export function readVatReportFilterFromUrl(
  month: string | undefined,
  searchParams: URLSearchParams,
  adminBusinessId: string | undefined,
): VatReportFilter {
  const type = searchParams.get(VAT_REPORT_TYPE_PARAM)?.toUpperCase();
  return {
    monthDate: (month && MONTH_PATTERN.test(month)
      ? `${month}-01`
      : getDefaultVatReportMonth()) as TimelessDateString,
    financialEntityId: searchParams.get(VAT_REPORT_BUSINESS_PARAM) ?? adminBusinessId ?? '',
    ...(type === 'INCOME' || type === 'EXPENSE' ? { chargesType: type } : {}),
  };
}

/**
 * Where an old link (`?vatMonthlyReportFilters=<json>`) now points, or null for any other URL.
 */
export function legacyVatReportHref(
  searchParams: URLSearchParams,
  adminBusinessId: string | undefined,
): string | null {
  const param = searchParams.get(VAT_REPORT_FILTER_PARAM);
  if (!param) {
    return null;
  }
  const filter = readVatReportFilter(param, adminBusinessId);
  return vatReportHref(
    { ...filter, financialEntityId: filter.financialEntityId || adminBusinessId || '' },
    adminBusinessId,
  );
}

/** What the search box and the "only not approved" switch keep. */
export type VatReportRowFilter = {
  search: string;
  onlyNotApproved: boolean;
};

/** Whether a row passes the filter: any of `texts` contains the search, case ignored. */
export function matchesVatReportRowFilter(
  filter: VatReportRowFilter,
  accountantApproval: string | null | undefined,
  texts: ReadonlyArray<string | null | undefined>,
): boolean {
  if (filter.onlyNotApproved && accountantApproval === 'APPROVED') {
    return false;
  }
  const search = filter.search.trim().toLowerCase();
  return !search || texts.some(text => text?.toLowerCase().includes(search));
}

/**
 * The filter the report opens on: the one in the URL (`VAT_REPORT_FILTER_PARAM`, as
 * `URLSearchParams.get` returns it), else the user's admin business and the previous month. The
 * route loader and the screen both read it here, so they ask for the same report.
 */
export function readVatReportFilter(
  param: string | null,
  adminBusinessId: string | undefined,
): VatReportFilter {
  if (param) {
    try {
      return JSON.parse(decodeURIComponent(param)) as VatReportFilter;
    } catch {
      // A broken parameter opens the default report.
    }
  }
  return { financialEntityId: adminBusinessId ?? '', monthDate: getDefaultVatReportMonth() };
}

/**
 * The report query's variables for a filter. One function for the route loader and the screen, so
 * the screen joins the loader's request instead of sending its own.
 */
export function vatReportVariables(filter: VatReportFilter): {
  filters: {
    monthDate: VatReportFilter['monthDate'];
    financialEntityId: string;
    chargesType?: NonNullable<VatReportFilter['chargesType']>;
  };
} {
  return {
    filters: {
      monthDate: filter.monthDate,
      financialEntityId: filter.financialEntityId,
      ...(filter.chargesType ? { chargesType: filter.chargesType } : {}),
    },
  };
}

export function getRecordTypeName(recordType: Pcn874RecordType): string {
  switch (recordType) {
    case 'C':
    case 'M':
      return t('Self Invoice');
    case 'H':
      return t('Single Doc By Law');
    case 'I':
      return t('Palestinian Customer');
    case 'K':
      return t('Petty Cash');
    case 'L1':
      return t('Unidentified Customer');
    case 'L2':
      return t('Unidentified Zero or Exempt');
    case 'P':
      return t('Palestinian Supplier');
    case 'R':
      return t('Import');
    case 'S1':
    case 'T':
      return t('Regular');
    case 'S2':
      return t('Zero or Exempt');
    case 'Y':
      return t('Export');
    default:
      return t('Unknown');
  }
}
