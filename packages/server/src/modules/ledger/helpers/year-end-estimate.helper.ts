import {
  compareTimelessDates,
  minTimelessDate,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * What the description of a year-end entry's record starts with while the entry is an estimate.
 * First, because a description can be cut short: the uniform format file keeps 50 characters of it.
 */
export const ESTIMATE_MARK = '(estimate) ';

/**
 * Whether a year-end entry generated now is an estimate: its period has not ended (the last day
 * itself included), so what is only known at its end is taken at the latest known value.
 */
export function isYearEndEstimate(period: TimelessDateString): boolean {
  return compareTimelessDates(period, todayTimelessDate()) >= 0;
}

/** The latest date anything is known of for a period: its end, or today while it is running */
export function latestKnownDate(period: TimelessDateString): TimelessDateString {
  return minTimelessDate(period, todayTimelessDate())!;
}

/**
 * The description of a record a year-end entry computes, marked while the entry is an estimate.
 *
 * The mark is also what makes an estimate go out of date once its period ends: a fresh generation
 * then has none, so the stored ledger differs from it even where the amounts come out the same.
 */
export function yearEndRecordDescription(description: string, period: TimelessDateString): string {
  return isYearEndEstimate(period) ? `${ESTIMATE_MARK}${description}` : description;
}

/** Whether a record's description says that it is of an estimate */
export function hasEstimateMark(description: string | null): boolean {
  return !!description?.startsWith(ESTIMATE_MARK);
}

/** A record's description without the mark of an estimate */
export function stripEstimateMark(description: string | null): string | null {
  return description && hasEstimateMark(description)
    ? description.slice(ESTIMATE_MARK.length)
    : description;
}
