import { format, startOfMonth, startOfYear, subMonths } from 'date-fns';
import type { TimelessDateString } from '../../../../helpers/dates.js';
import {
  balanceReportHref,
  defaultBalanceReportFilter,
  readBalanceReportFilter,
  type BalanceReportFilter,
} from './utils.js';

export type DateRange = Pick<BalanceReportFilter, 'fromDate' | 'toDate'>;

const day = (date: Date): TimelessDateString => format(date, 'yyyy-MM-dd') as TimelessDateString;

export type MovingRange = 'last-12-months' | 'this-year' | 'last-3-years';

/** The ranges that move with the calendar. A view saved with one follows it. */
const MOVING_RANGES: Record<MovingRange, (today: Date) => DateRange> = {
  'last-12-months': today => {
    const { fromDate, toDate } = defaultBalanceReportFilter(today);
    return { fromDate, toDate };
  },
  'this-year': today => ({ fromDate: day(startOfYear(today)), toDate: day(today) }),
  'last-3-years': today => ({
    fromDate: day(startOfMonth(subMonths(today, 35))),
    toDate: day(today),
  }),
};
const MOVING_RANGE_KEYS = Object.keys(MOVING_RANGES) as MovingRange[];

export const movingRange = (key: MovingRange, today = new Date()): DateRange =>
  MOVING_RANGES[key](today);

/**
 * The moving ranges these dates are today. There can be two: in December this year and the last 12
 * months are the same days, and only the user knows which one was meant.
 */
export function movingRangesOf({ fromDate, toDate }: DateRange, today = new Date()): MovingRange[] {
  return MOVING_RANGE_KEYS.filter(key => {
    const range = movingRange(key, today);
    return range.fromDate === fromDate && range.toDate === toDate;
  });
}

const RANGE_PARAM = 'range';
const DATE_PARAMS = ['from=', 'to='];

/** Which dates a view keeps: none, the very days on the screen, or a range that moves on. */
export type SavedDates = 'none' | 'fixed' | MovingRange;

/** What a saved view keeps of a filter: the report's address without the open period. */
export function savedViewSettings(filter: BalanceReportFilter, dates: SavedDates): string {
  const params = (balanceReportHref(filter).split('?')[1] ?? '')
    .split('&')
    .filter(param => param && !DATE_PARAMS.some(name => param.startsWith(name)));
  if (dates === 'fixed') {
    params.unshift(`from=${filter.fromDate}`, `to=${filter.toDate}`);
  } else if (dates !== 'none') {
    params.unshift(`${RANGE_PARAM}=${dates}`);
  }
  return params.join('&');
}

/** The report a saved view asks for. One saved without dates keeps the ones on the screen. */
export function applySavedView(
  settings: string,
  current: BalanceReportFilter,
): BalanceReportFilter {
  const params = new URLSearchParams(settings);
  const filter = readBalanceReportFilter(params);
  const range = MOVING_RANGE_KEYS.find(key => key === params.get(RANGE_PARAM));
  if (range) {
    return { ...filter, ...movingRange(range) };
  }
  return params.has('from') && params.has('to')
    ? filter
    : { ...filter, fromDate: current.fromDate, toDate: current.toDate };
}
