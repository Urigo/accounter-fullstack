import type { TimelessDateString } from '../../../helpers/dates.js';
import type { NetsuiteTravelReportQuery$variables } from '../../../relay/__generated__/NetsuiteTravelReportQuery.graphql.js';
import { GROUPED_BY, type GroupedBy } from './group-lines.js';

/** What the travel report shows, kept in the address. */

export type TravelReportFilters = {
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  /** Trips that ended within the dates, with everything they cost */
  wholeTrips: boolean;
  by: GroupedBy;
};

export const TRAVEL_REPORT_PARAMS = {
  from: 'from',
  to: 'to',
  whole: 'whole',
  by: 'by',
} as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The dates of this year, until a person chooses others */
export function readTravelReportFilters(
  params: URLSearchParams,
  year: number = new Date().getFullYear(),
): TravelReportFilters {
  const from = params.get(TRAVEL_REPORT_PARAMS.from) ?? '';
  const to = params.get(TRAVEL_REPORT_PARAMS.to) ?? '';
  return {
    fromDate: (DATE.test(from) ? from : `${year}-01-01`) as TimelessDateString,
    toDate: (DATE.test(to) ? to : `${year}-12-31`) as TimelessDateString,
    // the excess of a year is that of the trips that ended in it
    wholeTrips: params.get(TRAVEL_REPORT_PARAMS.whole) !== 'no',
    by: GROUPED_BY.find(by => by === params.get(TRAVEL_REPORT_PARAMS.by)) ?? 'trip',
  };
}

export function travelReportVariables({
  fromDate,
  toDate,
  wholeTrips,
}: TravelReportFilters): NetsuiteTravelReportQuery$variables {
  return { fromDate, toDate, wholeTrips };
}
