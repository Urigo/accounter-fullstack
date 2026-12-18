import { format, subMonths } from 'date-fns';
import type { Pcn874RecordType, VatReportFilter } from '../../../gql/graphql.js';
import type { TimelessDateString } from '../../../helpers/index.js';

/**
 * The month the VAT report opens on by default: the previous month. The current month is still
 * ongoing, so its report is incomplete - the previous month is the one users actually work on.
 * Anchored to the 15th, matching how `monthDate` is represented throughout the report filters.
 */
export function getDefaultVatReportMonth(): TimelessDateString {
  return format(subMonths(new Date(), 1), 'yyyy-MM-15') as TimelessDateString;
}

/** The URL parameter that holds the report's filter. */
export const VAT_REPORT_FILTER_PARAM = 'vatMonthlyReportFilters';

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
      return 'Self Invoice';
    case 'H':
      return 'Single Doc By Law';
    case 'I':
      return 'Palestinian Customer';
    case 'K':
      return 'Petty Cash';
    case 'L1':
      return 'Unidentified Customer';
    case 'L2':
      return 'Unidentified Zero or Exempt';
    case 'P':
      return 'Palestinian Supplier';
    case 'R':
      return 'Import';
    case 'S1':
    case 'T':
      return 'Regular';
    case 'S2':
      return 'Zero or Exempt';
    case 'Y':
      return 'Export';
    default:
      return 'Unknown';
  }
}
