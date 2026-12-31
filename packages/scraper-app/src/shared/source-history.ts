import type { SourceType } from './source-types.js';

/**
 * How many months back each source can be read, for the sources whose bank has a known limit.
 * A run that asks for more starts at the limit instead, and the task says so. A source not
 * listed is asked for the whole range.
 *
 * Limits that apply to one kind of data only (Poalim's foreign-currency statement, Leumi's
 * foreign-currency accounts) are applied by that source's scraper, which warns on the account. So
 * is the limit of Poalim's shekel statement, which the bank gives with each answer.
 */
export const SOURCE_HISTORY_MONTHS: Partial<Record<SourceType, number>> = {
  // The shekel account's "between dates" search serves three years back.
  leumi: 36,
  // The scraper reads three years back at most, whatever it is asked for.
  max: 36,
};

/**
 * The start date a source can actually be read from: `dateFrom`, or the earliest day its bank
 * serves when `dateFrom` is older. `notice` explains the change to the user.
 */
export function clampToSourceHistory(
  type: SourceType,
  dateFrom: Date,
  today: Date = new Date(),
): { dateFrom: Date; notice?: string } {
  const months = SOURCE_HISTORY_MONTHS[type];
  if (months === undefined) return { dateFrom };
  // One day inside the limit: the bank counts the limit's first day as out of range.
  const earliest = new Date(today.getFullYear(), today.getMonth() - months, today.getDate() + 1);
  if (dateFrom >= earliest) return { dateFrom };
  return {
    dateFrom: earliest,
    notice: `This bank serves ${months} months back at most: read from ${formatDay(earliest)} instead of ${formatDay(dateFrom)}.`,
  };
}

/** `2024-12-12`, in local time. */
function formatDay(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}
