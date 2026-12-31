/**
 * Paging for the Poalim outgoing foreign transfer orders list (`foreign-trade/v3/transfersStatus`).
 *
 * Each response links the next page in `metadata.links.next`, a relative URL that carries only the
 * next `offset` and `limit`. The next request repeats the first request's query (account, date
 * window) with those two replaced. The bank keeps the paging position in the session, so the pages
 * must be requested one right after the other: a page asked for out of turn comes back as the
 * first page again. Rows are therefore de-duplicated by order number, and a page that adds nothing
 * new ends the paging and is reported as truncated.
 *
 * The driver lives here, apart from the browser-driven scraper, so the paging can be exercised
 * without a bank session — see `__tests__`.
 */

/**
 * How far back the bank lets the orders be searched: it refuses a start date more than seven years
 * before today (message code 87, "the earliest date transfers can be searched from is …").
 */
export const TRANSFER_ORDERS_HISTORY_YEARS = 7;

/**
 * The window to ask the bank for, with its start moved up to the earliest date the bank accepts.
 * Asking for more would fail the whole request, not just its older part. `clampedFrom` is set when
 * the start was moved, so the caller can say so.
 */
export function clampTransferOrdersWindow(
  fromDate: Date,
  toDate: Date,
  today: Date = new Date(),
): { fromDate: Date; toDate: Date; clampedFrom?: Date } {
  const earliest = new Date(
    today.getFullYear() - TRANSFER_ORDERS_HISTORY_YEARS,
    today.getMonth(),
    today.getDate(),
  );
  return fromDate < earliest
    ? { fromDate: earliest, toDate, clampedFrom: fromDate }
    : { fromDate, toDate };
}

/** Backstop on the paging loop: catches a `next` link that never runs out. */
export const TRANSFER_ORDERS_MAX_PAGES = 50;

/** A page of orders as it arrives, before the schema has vouched for it. */
export type RawTransferOrdersPage = {
  metadata?: { links?: { next?: string | null | undefined } | null } | null;
  transfersStatus?: unknown[] | null;
} | null;

/** The `offset` and `limit` of the page linked as next, or null when this is the last page. */
export function nextPageParams(
  page: RawTransferOrdersPage,
): { offset: string; limit: string | null } | null {
  const next = page?.metadata?.links?.next;
  if (typeof next !== 'string' || next.trim() === '') {
    return null;
  }
  const params = new URL(next, 'https://placeholder.invalid').searchParams;
  const offset = params.get('offset');
  if (!offset) {
    return null;
  }
  return { offset, limit: params.get('limit') };
}

function orderNumberOf(row: unknown): unknown {
  return row && typeof row === 'object'
    ? (row as Record<string, unknown>)['orderNumber']
    : undefined;
}

export type FetchAllTransferOrdersResult<TPage extends RawTransferOrdersPage> = {
  /** The first response, kept whole: it carries the envelope the merged result is built on. */
  firstPage: TPage | null;
  /** Every distinct order across the pages, in the order the bank returned them. */
  orders: unknown[];
  /** Set when the paging stopped while the bank still linked a next page. */
  truncated?: string;
};

/**
 * Fetches every page of the transfer orders list. `fetchPage` gets the `offset` and `limit` to
 * request, or null for the first page.
 */
export async function fetchAllTransferOrders<TPage extends RawTransferOrdersPage>(
  fetchPage: (params: { offset: string; limit: string | null } | null) => Promise<TPage | null>,
  maxPages = TRANSFER_ORDERS_MAX_PAGES,
): Promise<FetchAllTransferOrdersResult<TPage>> {
  const firstPage = await fetchPage(null);
  const orders: unknown[] = [];
  const seen = new Set<unknown>();

  const addRows = (page: TPage | null): number => {
    let added = 0;
    for (const row of page?.transfersStatus ?? []) {
      const key = orderNumberOf(row) ?? JSON.stringify(row);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      orders.push(row);
      added++;
    }
    return added;
  };

  addRows(firstPage);
  let next = nextPageParams(firstPage);
  let pages = 1;
  while (next) {
    if (pages >= maxPages) {
      return {
        firstPage,
        orders,
        truncated: `Stopped after ${pages} pages of transfer orders while the bank still linked a next page`,
      };
    }
    const page = await fetchPage(next);
    pages++;
    if (addRows(page) === 0) {
      // A linked page with nothing new means the bank lost its place and served an earlier page
      // again: asking again would only repeat it, and the rest of the window was not seen.
      return {
        firstPage,
        orders,
        truncated: `The bank repeated earlier transfer orders on page ${pages}; later orders were not fetched`,
      };
    }
    next = nextPageParams(page);
  }

  return { firstPage, orders };
}
