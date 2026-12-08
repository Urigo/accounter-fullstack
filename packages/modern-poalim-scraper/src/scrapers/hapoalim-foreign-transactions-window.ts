/**
 * How far back the bank serves the foreign currency statement (`foreign-currency/transactions`).
 *
 * It answers a start date up to a year and a day before today. Any earlier start does not get the
 * part it can serve: the whole statement comes back empty, with result code 502 and message 11003
 * ("no balances found in the requested date range"), for every currency. Older windows on their own
 * come back empty the same way, so there is nothing to page through.
 */
export const FOREIGN_TRANSACTIONS_HISTORY_MONTHS = 12;

/**
 * The start date to ask the bank for, moved up to the earliest date it serves. `clampedFrom` is set
 * when the start was moved, so the caller can say which part was not read.
 */
export function clampForeignTransactionsStart(
  startDate: Date,
  today: Date = new Date(),
): { startDate: Date; clampedFrom?: Date } {
  const earliest = new Date(
    today.getFullYear(),
    today.getMonth() - FOREIGN_TRANSACTIONS_HISTORY_MONTHS,
    today.getDate(),
  );
  return startDate < earliest ? { startDate: earliest, clampedFrom: startDate } : { startDate };
}
