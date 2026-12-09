import type { $ZodIssue } from 'zod/v4/core';
import type { PayoneerResult } from './api.js';
import type { PayoneerActivityList, PayoneerActivityListItem } from './schemas.js';

/** An inclusive range of calendar days, `YYYY-MM-DD`, as the Transactions screen sends it. */
export type PayoneerDateRange = { fromDate: string; toDate: string };

/** Items asked for per list call. The list has no paging; a cut-short page is split by date. */
export const PAYONEER_LIST_PAGE_SIZE = 500;

const DAY_MS = 24 * 60 * 60 * 1000;

function toDayNumber(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Error(`Not a YYYY-MM-DD day: ${day}`);
  }
  return Date.parse(`${day}T00:00:00Z`) / DAY_MS;
}

function fromDayNumber(dayNumber: number): string {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

/** The calendar day a date falls on in Israel, where the account's statements are kept. */
export function toPayoneerDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(date);
}

/**
 * Lists every activity item in `range`.
 *
 * The list call returns at most `pageSize` items and has no way to ask for the next page, but
 * it reports how many the range holds (`TotalMainTransactionsCount`). When a page comes back
 * short of that, the range is halved and each half listed again, down to single days. Items
 * are deduplicated by ID. Validation problems of every page are collected into the result.
 */
export async function listActivity(
  fetchPage: (
    range: PayoneerDateRange,
    pageSize: number,
  ) => Promise<PayoneerResult<PayoneerActivityList>>,
  range: PayoneerDateRange,
  pageSize = PAYONEER_LIST_PAGE_SIZE,
): Promise<PayoneerResult<PayoneerActivityListItem[]>> {
  const errors: $ZodIssue[] = [];
  let isValid: boolean | null = null;

  async function collect(current: PayoneerDateRange): Promise<PayoneerActivityListItem[]> {
    const page = await fetchPage(current, pageSize);
    if (page.isValid !== null) isValid = (isValid ?? true) && page.isValid;
    errors.push(...(page.errors ?? []));

    const items = page.data.Transactions ?? [];
    if (page.data.TotalMainTransactionsCount <= items.length) return items;

    const from = toDayNumber(current.fromDate);
    const to = toDayNumber(current.toDate);
    if (from >= to) {
      throw new Error(
        `Payoneer lists ${page.data.TotalMainTransactionsCount} items on ${current.fromDate}, more than one page of ${pageSize} holds`,
      );
    }
    const middle = from + Math.floor((to - from) / 2);
    return [
      ...(await collect({ fromDate: current.fromDate, toDate: fromDayNumber(middle) })),
      ...(await collect({ fromDate: fromDayNumber(middle + 1), toDate: current.toDate })),
    ];
  }

  const items = await collect(range);
  const unique = [...new Map(items.map(item => [item.ActivityId, item])).values()];
  return { data: unique, isValid, errors: isValid === false ? errors : null };
}

/**
 * The item's description as the Transactions screen shows it, in English: the app's template
 * for its type (e.g. `Payment from {{ActivityItemDescription}}`) filled with the item's values.
 * Runs of whitespace are collapsed, as the screen renders them.
 */
export function describeActivity(
  item: Pick<PayoneerActivityListItem, 'TypeId' | 'Description'>,
  resources: Record<string, unknown>,
): string {
  const params = item.Description.ResParams ?? {};
  const template = item.Description.ResKey ? resources[item.Description.ResKey] : undefined;

  let text: string;
  if (typeof template === 'string') {
    text = template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const value = params[key];
      return value === null || value === undefined ? '' : String(value);
    });
  } else if (item.Description.Value) {
    text = item.Description.Value;
  } else {
    const values = Object.values(params)
      .filter(value => value !== null && value !== undefined && value !== '')
      .map(String);
    text = values.length > 0 ? values.join(' ') : `Payoneer activity (type ${item.TypeId})`;
  }
  return text.replace(/\s+/g, ' ').trim();
}
