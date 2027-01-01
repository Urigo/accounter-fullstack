import { readFile } from 'node:fs/promises';
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, type Page, type Request } from '@playwright/test';
import { WINDOW_SIZE, type ChargeGroup } from './data.js';
import { SERVER_LOG, SERVER_URL } from './env.js';
import { HEADER_OPERATIONS } from './header-operations.js';

export type ChargesFilter = Record<string, unknown>;

/** A filter selecting exactly `group`, oldest first, as the dialog would write it to the URL. */
export function groupFilter(group: ChargeGroup): ChargesFilter {
  return {
    freeText: group.search,
    fromAnyDate: '2025-01-01',
    sortBy: { asc: true, field: 'DATE' },
    toAnyDate: '2025-12-31',
  };
}

/**
 * The All Charges URL for a filter, encoded the way the app encodes it. `page` adds the `?page=`
 * the screen had before it loaded on scroll, as an old link or bookmark still carries it.
 */
export function chargesUrl(filter?: ChargesFilter, page = 0): string {
  const params = new URLSearchParams();
  if (page) {
    params.set('page', String(page));
  }
  if (filter) {
    params.set('chargesFilters', encodeURIComponent(JSON.stringify(filter)));
  }
  const search = params.toString();
  return `/charges${search ? `?${search}` : ''}`;
}

/** The descriptions of `group` the list shows once `windows` windows are loaded, oldest first. */
export function firstWindows(group: ChargeGroup, windows: number): string[] {
  return group.descriptions.slice(0, windows * WINDOW_SIZE);
}

/** One request for a window of the list. */
export type ChargesListCall = {
  /** How many charges were already loaded when it was sent; 0 for the first window. */
  after: number;
  first: number;
  filters: ChargesFilter;
};

/** The screen's query, and the one that loads each further window. */
const LIST_OPERATIONS = new Set(['FilteredChargesQuery', 'ChargesListPaginationQuery']);

/** The position a list cursor names (see `encodeChargeCursor` on the server). */
function positionOf(cursor: unknown): number {
  if (typeof cursor !== 'string') {
    return -1;
  }
  return Number(Buffer.from(cursor, 'base64url').toString('utf8').split(':')[1]);
}

type GraphQLOperation = { operationName?: string; variables?: Record<string, unknown> };

/** The GraphQL operation a request carries, whether it was sent as a GET or a POST. */
export function graphqlOperation(request: Request): GraphQLOperation | null {
  const url = new URL(request.url());
  if (!url.pathname.endsWith('/graphql')) {
    return null;
  }
  if (request.method() === 'GET') {
    const variables = url.searchParams.get('variables');
    return {
      operationName: url.searchParams.get('operationName') ?? undefined,
      variables: variables ? JSON.parse(variables) : undefined,
    };
  }
  if (request.method() === 'POST') {
    try {
      return request.postDataJSON() as GraphQLOperation;
    } catch {
      return null;
    }
  }
  return null;
}

export function isChargesList(request: Request): boolean {
  return LIST_OPERATIONS.has(graphqlOperation(request)?.operationName ?? '');
}

/**
 * Reports what the site's security headers (`security-headers.ts`) keep a page from doing. The
 * browser says so in the console, and the page goes on without it.
 */
export function onBlocked(page: Page, report: (message: string) => void): void {
  page.on('console', message => {
    if (/Content Security Policy|Permissions[- ]Policy/i.test(message.text())) {
      report(message.text());
    }
  });
}

/** The links the server has emailed to an address, oldest first. */
export async function linksEmailedTo(address: string): Promise<string[]> {
  const log = await readFile(SERVER_LOG, 'utf8');
  return log
    .split(/^--- Email to /m)
    .filter(email => email.startsWith(`${address}: `))
    .map(email => /https?:\/\/\S+/.exec(email)![0]);
}

/** Asks for a link on the sign-in screen, and returns the one that arrives. */
export async function requestLink(page: Page, address: string): Promise<string> {
  const { length } = await linksEmailedTo(address);
  await page.getByLabel('Email address').fill(address);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect.poll(() => linksEmailedTo(address)).toHaveLength(length + 1);
  return (await linksEmailedTo(address))[length]!;
}

/** Signs in from the sign-in screen that `page` shows, in the same tab. */
export async function signInByEmail(page: Page, address: string): Promise<void> {
  await page.goto(await requestLink(page, address));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** GraphQL traffic on a page: the requests that are open, and when that last changed. */
type GraphQLActivity = { open: Set<Request>; lastChange: number };

const activityByPage = new WeakMap<Page, GraphQLActivity>();

/**
 * Records every request for a window of the list the page sends from now on. Read the array at any point; it
 * keeps growing. Also starts the GraphQL activity count `settle` waits on, so call it before the
 * first navigation.
 */
export function trackChargesList(page: Page): ChargesListCall[] {
  const calls: ChargesListCall[] = [];
  const activity: GraphQLActivity = { open: new Set(), lastChange: Date.now() };
  activityByPage.set(page, activity);
  const isGraphQL = (request: Request) => new URL(request.url()).pathname.endsWith('/graphql');
  // Only what was seen to start counts: a page that already has requests open when this is called
  // ends those too.
  const ended = (request: Request) => {
    if (activity.open.delete(request)) {
      activity.lastChange = Date.now();
    }
  };

  page.on('request', request => {
    if (!isGraphQL(request)) {
      return;
    }
    activity.open.add(request);
    activity.lastChange = Date.now();
    const operation = graphqlOperation(request);
    if (operation && LIST_OPERATIONS.has(operation.operationName ?? '')) {
      calls.push({
        after: positionOf(operation.variables?.after) + 1,
        first: Number(operation.variables?.first),
        filters: (operation.variables?.filters ?? {}) as ChargesFilter,
      });
    }
  });
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return calls;
}

export { HEADER_OPERATIONS };

/**
 * Records the name of every GraphQL operation the page sends from now on, in order, apart from the
 * header's own reads (`HEADER_OPERATIONS`).
 */
export function trackOperations(page: Page): string[] {
  const names: string[] = [];
  page.on('request', request => {
    const name = graphqlOperation(request)?.operationName;
    if (name && !HEADER_OPERATIONS.has(name)) {
      names.push(name);
    }
  });
  return names;
}

/**
 * Whether Relay sent the request, and not urql. Only Relay's requests ask for incremental delivery
 * in the format Relay reads (`INCREMENTAL_ACCEPT` in `src/relay/network.ts`).
 */
export function isRelayRequest(request: Request): boolean {
  return !!request.headers().accept?.includes('incrementalSpec');
}

/**
 * Records the name of every GraphQL operation the page sends from now on, the header's included,
 * and apart from them those that urql sent.
 */
export function trackUrqlOperations(page: Page): { all: string[]; urql: string[] } {
  const sent = { all: [] as string[], urql: [] as string[] };
  page.on('request', request => {
    const operation = graphqlOperation(request);
    if (!operation) {
      return;
    }
    const name = operation.operationName ?? 'an unnamed operation';
    sent.all.push(name);
    if (!isRelayRequest(request)) {
      sent.urql.push(name);
    }
  });
  return sent;
}

/** One GraphQL operation the page sent. */
export type OperationCall = { name: string; variables: Record<string, unknown> };

/**
 * Records every GraphQL operation the page sends from now on whose name starts with `prefix`, with
 * its variables, in order.
 */
export function trackOperationCalls(page: Page, prefix: string): OperationCall[] {
  const calls: OperationCall[] = [];
  page.on('request', request => {
    const operation = graphqlOperation(request);
    if (operation?.operationName?.startsWith(prefix)) {
      calls.push({ name: operation.operationName, variables: operation.variables ?? {} });
    }
  });
  return calls;
}

/** Whether the request carries the operation with this name. */
export function isOperation(request: Request, name: string): boolean {
  return graphqlOperation(request)?.operationName === name;
}

const CHARGE_DESCRIPTION = /^(Acme|Globex|Mergeable|Editable|Taggable|Discussed) charge/;

/** The table row showing the charge with this description. */
export function chargeRow(page: Page, description: string) {
  return page.locator('table tbody tr').filter({ hasText: description });
}

/** The seeded charge descriptions the table shows, top to bottom. */
export async function shownCharges(page: Page): Promise<string[]> {
  const texts = await page.locator('table td p').allTextContents();
  return texts.map(text => text.trim()).filter(text => CHARGE_DESCRIPTION.test(text));
}

/** Waits until the table shows exactly `expected`, in order. */
export async function expectCharges(page: Page, expected: string[]): Promise<void> {
  await expect.poll(() => shownCharges(page), { timeout: 15_000 }).toEqual(expected);
}

/** How long GraphQL traffic must stay quiet before `settle` returns. */
const QUIET_MS = 500;

/**
 * Waits until no GraphQL request is open and none has started or ended for `QUIET_MS`, so a test
 * can assert that a request was *not* sent. That time starts at this call, however long the page
 * was quiet before it: what the test did last may send its request a moment later, after loading a
 * tab's code, for example. A request that takes longer than `QUIET_MS` to leave is still missed.
 * Needs `trackChargesList` on the page.
 *
 * Not `waitForLoadState('networkidle')`: that state is per document and is reached once, so after a
 * page's first quiet spell it returns at once, and scrolling, filtering and history moves here all
 * stay in one document.
 */
export async function settle(page: Page): Promise<void> {
  const activity = activityByPage.get(page);
  if (!activity) {
    throw new Error('settle() needs trackChargesList(page) to have been called first.');
  }
  const calledAt = Date.now();
  const quietSince = () => Math.max(calledAt, activity.lastChange);
  await expect
    .poll(() => activity.open.size === 0 && Date.now() - quietSince() >= QUIET_MS, {
      intervals: [100],
      timeout: 15_000,
      message: 'GraphQL traffic did not go quiet',
    })
    .toBe(true);
}

/**
 * Resolves once the browser has stopped reading `request`'s response, whether it finished or was
 * given up: either way, the client has handled every part it is going to by then.
 */
export function requestDone(page: Page, request: Request): Promise<unknown> {
  return Promise.race([
    page.waitForEvent('requestfinished', { predicate: r => r === request, timeout: 0 }),
    page.waitForEvent('requestfailed', { predicate: r => r === request, timeout: 0 }),
  ]);
}

declare global {
  interface Window {
    __e2eErrorToasts?: string[];
  }
}

/**
 * Page init script (`page.addInitScript`): records the text of every error toast (sonner,
 * `data-type="error"`) the page shows, in `window.__e2eErrorToasts`. Runs in the browser, so it
 * must not reference anything outside itself.
 */
export function recordErrorToasts(): void {
  const seen = new WeakSet<Element>();
  const found: string[] = [];
  window.__e2eErrorToasts = found;
  const scan = () => {
    for (const toast of document.querySelectorAll('[data-sonner-toast][data-type="error"]')) {
      if (!seen.has(toast)) {
        seen.add(toast);
        found.push(toast.textContent?.trim() ?? '');
      }
    }
  };
  new MutationObserver(scan).observe(document, { childList: true, subtree: true });
}

/** The error toasts recorded by `recordErrorToasts` since the page loaded. */
export async function errorToasts(page: Page): Promise<string[]> {
  return page.evaluate(() => window.__e2eErrorToasts ?? []);
}

/** The current URL's filter, as the app reads it. */
export function urlFilter(page: Page): ChargesFilter | null {
  const raw = new URL(page.url()).searchParams.get('chargesFilters');
  return raw ? (JSON.parse(decodeURIComponent(raw)) as ChargesFilter) : null;
}

/** The list's own line about how much of it is loaded: "Showing 30 of 150 charges". */
export function chargesCount(page: Page) {
  return page.getByTestId('charges-count');
}

/** Brings the end of the list into view, which is what makes the list load its next window. */
export async function scrollToEnd(page: Page): Promise<void> {
  await page.locator('table tbody tr').last().scrollIntoViewIfNeeded();
}

export function paginationOf(page: Page) {
  return page.getByRole('navigation', { name: 'pagination' });
}

/**
 * A pass-through proxy to the GraphQL server that can hold a multipart (`@defer`) response open
 * after its first part.
 *
 * Playwright's `route.fulfill` sends a whole body at once, so it cannot keep a deferred response
 * pending. Routing the request here
 * instead (`route.continue({ url })`) keeps the browser's real network stack, and with it a stream
 * that is still open: the client has the first part and is waiting for the rest.
 */
export async function startHoldingProxy(): Promise<{
  url: string;
  /** Resolves once a held response has sent its first part. */
  firstPartSent: Promise<void>;
  /** Sends the rest of every held response. */
  release: () => void;
  close: () => Promise<void>;
}> {
  const held: Array<() => void> = [];
  let released = false;
  let onFirstPart!: () => void;
  const firstPartSent = new Promise<void>(resolve => {
    onFirstPart = resolve;
  });

  const server = createServer((req, res) => {
    const upstream = new URL(req.url ?? '/', SERVER_URL);
    const headers: IncomingHttpHeaders = { ...req.headers, host: upstream.host };
    const forward = httpRequest(upstream, { method: req.method, headers }, async upstreamRes => {
      const chunks: Buffer[] = [];
      for await (const chunk of upstreamRes) {
        chunks.push(chunk as Buffer);
      }
      const body = Buffer.concat(chunks).toString('utf8');
      const responseHeaders = { ...upstreamRes.headers };
      delete responseHeaders['content-length'];
      delete responseHeaders['transfer-encoding'];
      res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders);

      const boundary = /boundary="?([^=";]+)"?/i.exec(
        upstreamRes.headers['content-type'] ?? '',
      )?.[1];
      const delimiter = boundary ? `\r\n--${boundary}` : null;
      // The delimiter that ends the first part: the first one after that part's headers (the
      // body may open with a delimiter of its own).
      const firstPartBody = body.indexOf('\r\n\r\n');
      const cut = delimiter && firstPartBody >= 0 ? body.indexOf(delimiter, firstPartBody) : -1;
      if (!delimiter || cut < 0 || released) {
        res.end(body);
        return;
      }
      // Up to and including the delimiter after the first part, which is what lets the client
      // parse that part; the rest waits for `release`.
      const end = cut + delimiter.length;
      res.write(body.slice(0, end));
      onFirstPart();
      held.push(() => res.end(body.slice(end)));
    });
    forward.on('error', error => {
      res.writeHead(502).end(String(error));
    });
    req.pipe(forward);
  });

  await new Promise<void>(resolve => server.listen(0, 'localhost', resolve));
  const { port } = server.address() as AddressInfo;

  const release = () => {
    released = true;
    for (const send of held.splice(0)) {
      send();
    }
  };

  return {
    url: `http://localhost:${port}`,
    firstPartSent,
    release,
    close: async () => {
      release();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}
