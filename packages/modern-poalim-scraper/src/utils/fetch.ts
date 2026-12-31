import type { Page } from 'playwright';

// The in-page helpers below call `page.evaluate` with one serializable argument (an object for
// several values), which is all Playwright's `evaluate` accepts. They bring back the response as it
// came (`InPageResponse`) and `readBankResponse` checks it here, outside the page: an error thrown
// inside the page would reach the caller wrapped in Playwright's own message.

/** A response as an in-page `fetch` hands it back: not checked, and not parsed. */
export type InPageResponse = { status: number; text: string };

/**
 * Whether a JSON body that came with a failed status is still the caller's to read, because it
 * recognises the bank's error body and reports it better than the status would.
 */
export type AcceptErrorBody = (body: object) => boolean;

/** For a caller that checks every body itself: takes any JSON object, whatever the status. */
export const acceptAnyErrorBody: AcceptErrorBody = () => true;

/** The bank answered a request with a failure, or with something that is not its data. */
export class BankResponseError extends Error {
  override name = 'BankResponseError';
  /** The HTTP status it answered with, e.g. 429 when it was asked too much in a short time. */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const NOT_JSON = Symbol('not JSON');

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return NOT_JSON;
  }
}

/** The request for an error message, without the query, which can carry account data. */
function describeRequest(method: string, url: string): string {
  return `${method} ${URL.canParse(url) ? new URL(url).pathname : url.split('?')[0]}`;
}

/**
 * The JSON of a bank's response. Throws when the bank answered with a failed status (unless
 * `acceptErrorBody` takes the body) or with something that is not JSON, such as the login page an
 * expired session is redirected to: a failure must never pass for a response with no data.
 */
export function readBankJson<TResult>(
  method: string,
  url: string,
  { status, text }: InPageResponse,
  acceptErrorBody?: AcceptErrorBody,
): TResult {
  const body = parseJson(text);
  if (status < 200 || status >= 300) {
    if (typeof body === 'object' && body !== null && acceptErrorBody?.(body)) {
      return body as TResult;
    }
    const hint = status === 401 || status === 403 ? '; the session may have expired' : '';
    throw new BankResponseError(
      `${describeRequest(method, url)} failed with status ${status}${hint}`,
      status,
    );
  }
  if (body === NOT_JSON) {
    const what = text.trimStart().startsWith('<')
      ? 'a web page instead of data; the session may have expired'
      : 'something that is not JSON';
    throw new BankResponseError(
      `${describeRequest(method, url)} answered with ${what} (status ${status})`,
      status,
    );
  }
  return body as TResult;
}

/** `readBankJson` for an endpoint that answers 204 when it has nothing: `null` for that. */
function readBankResponse<TResult>(
  method: string,
  url: string,
  response: InPageResponse,
  acceptErrorBody?: AcceptErrorBody,
): TResult | null {
  if (response.status === 204) return null;
  return readBankJson<TResult>(method, url, response, acceptErrorBody);
}

export async function fetchPostWithinPage<TResult>(
  page: Page,
  url: string,
  data: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
  acceptErrorBody?: AcceptErrorBody,
): Promise<TResult | null> {
  const response = await page.evaluate(
    async ({
      url,
      data,
      extraHeaders,
    }: {
      url: string;
      data: Record<string, unknown>;
      extraHeaders: Record<string, string>;
    }): Promise<InPageResponse> => {
      const result = await fetch(url, {
        method: 'POST',
        body: JSON.stringify(data),
        credentials: 'include',
        headers: new Headers({
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          ...extraHeaders,
        }),
      });
      return { status: result.status, text: await result.text() };
    },
    { url, data, extraHeaders },
  );
  return readBankResponse('POST', url, response, acceptErrorBody);
}

export async function fetchGetWithinPage<TResult>(
  page: Page,
  url: string,
  acceptErrorBody?: AcceptErrorBody,
): Promise<TResult | null> {
  const response = await page.evaluate(async (url: string): Promise<InPageResponse> => {
    const result = await fetch(url, { credentials: 'include' });
    return { status: result.status, text: await result.text() };
  }, url);
  return readBankResponse('GET', url, response, acceptErrorBody);
}

/** Matches a hostname against a cookie's domain, honouring the leading-dot wildcard form. */
function cookieDomainMatches(hostname: string, cookieDomain: string): boolean {
  const domain = cookieDomain.startsWith('.') ? cookieDomain.slice(1) : cookieDomain;
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

/**
 * Reads the XSRF token for the page's own host.
 *
 * Cookies are read from the page's browser context. Each scraper has a context of its own, so
 * other banks' cookies are normally not there, but the result is still filtered by domain: the
 * context holds every cookie of every site the scraper visited (the mytrade tab shares it), and
 * a stray `XSRF-TOKEN` of another host must not be picked up.
 */
export async function getXsrfToken(page: Page): Promise<string | undefined> {
  const { hostname } = new URL(page.url());
  const cookies = await page.context().cookies();
  return cookies.find(
    cookie => cookie.name === 'XSRF-TOKEN' && cookieDomainMatches(hostname, cookie.domain),
  )?.value;
}

/** The mytrade SPA did not make an API call, the one that carries its session, in time. */
export class MytradeSessionTimeoutError extends Error {
  override name = 'MytradeSessionTimeoutError';
}

/**
 * The mytrade tab closed, or its browser did, before the SPA issued its API call: a closed target,
 * not a slow SPA, so it is not retried. The message starts with Playwright's own wording for a
 * closed target ("Target page, context or browser has been closed"), so a caller that tells a gone
 * browser by it (scraper-app's `isBrowserGone`) stops the scrape, as it does for Playwright's
 * `TargetClosedError`, which Playwright does not export.
 */
export class MytradePageClosedError extends Error {
  override name = 'MytradePageClosedError';
}

/**
 * A mytrade response said the SPA's session is no longer valid (`InvalidSessionException`), so
 * every later call on it would fail the same way. Thrown by callers that make many calls on one
 * session, to stop rather than collect one identical error per call.
 */
export class MytradeSessionEndedError extends Error {
  override name = 'MytradeSessionEndedError';
}

/** Session headers the mytrade SPA attaches to its own API calls. */
export type MytradeSession = {
  /** Server-issued session key. Generating one yields `InvalidSessionException`. */
  session: string;
  csession?: string | undefined;
};

/**
 * Captures the `session` / `csession` headers the mytrade SPA sends on its own
 * API calls, by listening to the page's outgoing requests.
 *
 * The session key is minted server-side when the SPA boots — the API rejects
 * anything we invent with `InvalidSessionException`, echoing the bad key back.
 * Rather than guessing where the SPA stashes it, let it authenticate and reuse
 * the headers off the wire.
 *
 * Attach this *before* navigating, then await it after `goto` resolves.
 */
export function captureMytradeSession(page: Page, timeoutMs = 30_000): Promise<MytradeSession> {
  return new Promise<MytradeSession>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      page.off('request', onRequest);
      page.off('close', onClose);
    };
    const timer = setTimeout(() => {
      stop();
      reject(
        new MytradeSessionTimeoutError(
          'Timed out waiting for the mytrade SPA to issue an API request; no session header captured.',
        ),
      );
    }, timeoutMs);

    // A page that closes first will never issue the request: settle now instead of leaving the
    // timer pending. A browser that goes away closes its pages, so this is reported as a closed
    // target, like Playwright's own errors. (When the caller closes the tab after a failed `goto`,
    // the caller has already rejected with the `goto` error and this rejection goes unobserved.)
    function onClose() {
      stop();
      reject(
        new MytradePageClosedError(
          'Target page, context or browser has been closed: the mytrade page closed before it issued an API request.',
        ),
      );
    }

    // `headers()` leaves out security-related headers (cookies, for one) but has the custom
    // `session` / `csession` headers the SPA sets itself, which is all that is read here.
    function onRequest(request: { url(): string; headers(): Record<string, string> }) {
      if (!request.url().includes('/mytrade/api/')) return;
      const headers = request.headers();
      const session = headers['session'];
      if (!session) return;
      stop();
      resolve({ session, csession: headers['csession'] });
    }

    page.on('request', onRequest);
    page.on('close', onClose);
  });
}

/**
 * The "mytrade" portfolio API sits behind a different gateway than the rest of
 * the Poalim REST surface: it wants the XSRF token like everything else, plus
 * the SPA's server-issued `session` key, and is called with an empty body
 * rather than `{}`.
 *
 * The method is per-endpoint: `account/view` is a POST, while the order
 * executions history is a GET (sending it as POST returns nothing).
 *
 * It reports failures, a dead session included, in the JSON body, so a JSON body is returned
 * whatever its status: the callers look for the error in it, and one security's failure must not
 * end a run over many.
 */
export async function fetchPoalimMytradeWithinPage<TResult>(
  page: Page,
  url: string,
  mytradeSession: MytradeSession,
  method: 'GET' | 'POST' = 'POST',
): Promise<TResult | null> {
  const xsrfToken = await getXsrfToken(page);
  const headers: Record<string, string> = {};
  if (xsrfToken != null) {
    headers['X-XSRF-TOKEN'] = xsrfToken;
  }
  headers['session'] = mytradeSession.session;
  if (mytradeSession.csession != null) {
    headers['csession'] = mytradeSession.csession;
  }
  headers['Content-Type'] = 'application/json; charset=utf-8';

  const response = await page.evaluate(
    async ({
      url,
      headers,
      method,
    }: {
      url: string;
      headers: Record<string, string>;
      method: 'GET' | 'POST';
    }): Promise<InPageResponse> => {
      const result = await fetch(url, {
        method,
        credentials: 'include',
        headers: new Headers(headers),
      });
      return { status: result.status, text: await result.text() };
    },
    { url, headers, method },
  );
  return readBankResponse(method, url, response, acceptAnyErrorBody);
}

export async function fetchPoalimXSRFWithinPage<TResult>(
  page: Page,
  url: string,
  pageUuid: string,
  acceptErrorBody?: AcceptErrorBody,
): Promise<TResult | null> {
  const xsrfToken = await getXsrfToken(page);
  const headers: Record<string, string> = {};
  if (xsrfToken != null) {
    headers['X-XSRF-TOKEN'] = xsrfToken;
  }
  headers['pageUuid'] = pageUuid;
  headers['uuid'] = crypto.randomUUID();
  headers['Content-Type'] = 'application/json;charset=UTF-8';
  return fetchPostWithinPage(page, url, {}, headers, acceptErrorBody);
}

/**
 * GET counterpart of `fetchPoalimXSRFWithinPage`, for Poalim endpoints that are read
 * with a GET but still expect the XSRF token and the screen's `pageUuid`.
 *
 * Authentication comes entirely from the logged-in page: the session cookies travel
 * with `credentials: 'include'` and the XSRF token is read from the browser context.
 * Nothing secret is ever passed in or hard-coded.
 */
export async function fetchPoalimXSRFGetWithinPage<TResult>(
  page: Page,
  url: string,
  pageUuid: string,
): Promise<TResult | null> {
  const xsrfToken = await getXsrfToken(page);
  const headers: Record<string, string> = {
    pageUuid,
    uuid: crypto.randomUUID(),
    Accept: 'application/json, text/plain, */*',
  };
  if (xsrfToken != null) {
    headers['X-XSRF-TOKEN'] = xsrfToken;
  }
  const response = await page.evaluate(
    async ({
      url,
      headers,
    }: {
      url: string;
      headers: Record<string, string>;
    }): Promise<InPageResponse> => {
      const result = await fetch(url, { method: 'GET', credentials: 'include', headers });
      return { status: result.status, text: await result.text() };
    },
    { url, headers },
  );
  return readBankResponse('GET', url, response);
}
