import type { Page } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  captureMytradeSession,
  fetchGetWithinPage,
  fetchPoalimMytradeWithinPage,
  fetchPoalimXSRFGetWithinPage,
  fetchPoalimXSRFWithinPage,
  fetchPostWithinPage,
  getXsrfToken,
  MytradePageClosedError,
  MytradeSessionTimeoutError,
} from '../fetch.js';

// A scraper's context holds the cookies of every site it visited (the mytrade tab shares it), so
// the lookup must be domain-scoped.
const cookies = [
  { name: 'XSRF-TOKEN', value: 'isracard-token', domain: 'digital.isracard.co.il' },
  { name: 'XSRF-TOKEN', value: 'poalim-token', domain: '.bankhapoalim.co.il' },
  { name: 'OTHER', value: 'irrelevant', domain: 'biz2.bankhapoalim.co.il' },
];

function pageAt(url: string): Page {
  return {
    url: () => url,
    context: () => ({ cookies: () => Promise.resolve(cookies) }),
  } as unknown as Page;
}

describe('getXsrfToken', () => {
  it('picks the token for the page host, not another site in the same context', async () => {
    await expect(getXsrfToken(pageAt('https://biz2.bankhapoalim.co.il/mytrade/app'))).resolves.toBe(
      'poalim-token',
    );
  });

  it('matches a wildcard (leading-dot) cookie domain against a subdomain', async () => {
    await expect(getXsrfToken(pageAt('https://login.bankhapoalim.co.il/x'))).resolves.toBe(
      'poalim-token',
    );
  });

  it('matches an exact-host cookie domain', async () => {
    await expect(getXsrfToken(pageAt('https://digital.isracard.co.il/y'))).resolves.toBe(
      'isracard-token',
    );
  });

  it('does not match a host that merely shares a suffix string', async () => {
    await expect(getXsrfToken(pageAt('https://notbankhapoalim.co.il/z'))).resolves.toBeUndefined();
  });

  it('returns undefined when no XSRF cookie exists for the host', async () => {
    await expect(getXsrfToken(pageAt('https://example.com/'))).resolves.toBeUndefined();
  });

  it('reads the cookies of the context of the page', async () => {
    const contextCookies = vi.fn().mockResolvedValue(cookies);
    const page = {
      url: () => 'https://biz2.bankhapoalim.co.il/',
      context: () => ({ cookies: contextCookies }),
    } as unknown as Page;

    await getXsrfToken(page);
    expect(contextCookies).toHaveBeenCalledOnce();
  });
});

/** Minimal stand-in for Playwright's page event plumbing. */
function emitterPage() {
  const listeners = { request: new Set<(req: unknown) => void>(), close: new Set<() => void>() };
  const page = {
    on: (event: 'request' | 'close', fn: (arg?: unknown) => void) => {
      listeners[event].add(fn);
      return page;
    },
    off: (event: 'request' | 'close', fn: (arg?: unknown) => void) => {
      listeners[event].delete(fn);
      return page;
    },
  } as unknown as Page;

  const emit = (url: string, headers: Record<string, string>) => {
    for (const fn of [...listeners.request]) fn({ url: () => url, headers: () => headers });
  };
  const close = () => {
    for (const fn of [...listeners.close]) fn();
  };

  return {
    page,
    emit,
    close,
    listenerCount: () => listeners.request.size + listeners.close.size,
  };
}

describe('captureMytradeSession', () => {
  it("captures the SPA's server-issued session and csession headers", async () => {
    const { page, emit } = emitterPage();
    const captured = captureMytradeSession(page);

    emit('https://biz2.bankhapoalim.co.il/mytrade/api/v2/json2/account/view', {
      session: 'server-issued-key',
      csession: '0.602',
    });

    await expect(captured).resolves.toEqual({
      session: 'server-issued-key',
      csession: '0.602',
    });
  });

  it('ignores requests to other endpoints', async () => {
    const { page, emit } = emitterPage();
    const captured = captureMytradeSession(page, 50);

    emit('https://biz2.bankhapoalim.co.il/ServerServices/general/accounts', {
      session: 'not-from-mytrade',
    });

    await expect(captured).rejects.toThrow(/Timed out/);
  });

  it('ignores mytrade requests that carry no session header', async () => {
    const { page, emit } = emitterPage();
    const captured = captureMytradeSession(page, 50);

    emit('https://biz2.bankhapoalim.co.il/mytrade/api/v2/json2/whatever', { accept: '*/*' });

    await expect(captured).rejects.toThrow(/Timed out/);
  });

  it('resolves without csession when the SPA omits it', async () => {
    const { page, emit } = emitterPage();
    const captured = captureMytradeSession(page);

    emit('https://biz2.bankhapoalim.co.il/mytrade/api/x', { session: 'key-only' });

    await expect(captured).resolves.toEqual({ session: 'key-only', csession: undefined });
  });

  it('detaches its listeners once resolved, after timing out, and after the page closed', async () => {
    const { page, emit, listenerCount } = emitterPage();
    const captured = captureMytradeSession(page);
    expect(listenerCount()).toBe(2);
    emit('https://biz2.bankhapoalim.co.il/mytrade/api/x', { session: 'k' });
    await captured;
    expect(listenerCount()).toBe(0);

    const timedOut = captureMytradeSession(page, 20);
    expect(listenerCount()).toBe(2);
    await expect(timedOut).rejects.toThrow(/Timed out/);
    expect(listenerCount()).toBe(0);
    // A slow SPA, with the page still open, is an ordinary failure: nothing in it says a target
    // closed, so a caller does not take it for a browser that is gone.
    const error = await timedOut.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MytradeSessionTimeoutError);
    expect(error).not.toBeInstanceOf(MytradePageClosedError);
    expect((error as Error).message).not.toMatch(/has been closed/);
  });

  it('rejects at once, not at its timeout, when the page closes first', async () => {
    const { page, close, listenerCount } = emitterPage();
    const captured = captureMytradeSession(page, 60_000);

    close();

    await expect(captured).rejects.toThrow(/closed before/);
    expect(listenerCount()).toBe(0);
  });

  it("reports a closed page as a closed target, in Playwright's words", async () => {
    const { page, close } = emitterPage();
    const captured = captureMytradeSession(page, 60_000);

    close();

    const error = await captured.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MytradePageClosedError);
    expect(error).not.toBeInstanceOf(MytradeSessionTimeoutError);
    expect((error as Error).message).toMatch(/^Target page, context or browser has been closed: /);
  });
});

/**
 * A fake page that runs the in-page function in this process, against a stubbed `fetch`, with
 * Playwright's `evaluate(fn, arg)`: one argument.
 */
const page = {
  evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
} as unknown as Page;

function stubFetch(response: { status?: number; json?: unknown; text?: string } = {}) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    status: response.status ?? 200,
    text: async () => response.text ?? JSON.stringify(response.json ?? null),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchGetWithinPage', () => {
  it('GETs with credentials and returns the parsed JSON', async () => {
    const fetchMock = stubFetch({ json: { ok: 1 } });

    await expect(fetchGetWithinPage(page, 'https://bank.test/a?x=1')).resolves.toEqual({ ok: 1 });

    expect(fetchMock).toHaveBeenCalledWith('https://bank.test/a?x=1', { credentials: 'include' });
  });

  it('returns null for a 204 No Content response', async () => {
    stubFetch({ status: 204 });

    await expect(fetchGetWithinPage(page, 'https://bank.test/a')).resolves.toBeNull();
  });

  it('rejects when the in-page fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));

    await expect(fetchGetWithinPage(page, 'https://bank.test/a')).rejects.toThrow('Failed to fetch');
  });
});

describe('fetchPostWithinPage', () => {
  it('POSTs the JSON body with credentials and the default content type', async () => {
    const fetchMock = stubFetch({ json: { status: '1' } });

    await expect(
      fetchPostWithinPage(page, 'https://bank.test/login', { user: 'u', pass: 'p' }),
    ).resolves.toEqual({ status: '1' });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://bank.test/login');
    expect(init).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ user: 'u', pass: 'p' }),
      credentials: 'include',
    });
    expect((init!.headers as Headers).get('Content-Type')).toBe(
      'application/x-www-form-urlencoded; charset=UTF-8',
    );
  });

  it('lets extra headers add to and override the defaults', async () => {
    const fetchMock = stubFetch({ json: {} });

    await fetchPostWithinPage(
      page,
      'https://bank.test/x',
      {},
      { 'Content-Type': 'application/json', 'X-Token': 't' },
    );

    const headers = fetchMock.mock.calls[0]![1]!.headers as Headers;
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-Token')).toBe('t');
  });

  it('returns null for a 204 No Content response', async () => {
    stubFetch({ status: 204 });

    await expect(fetchPostWithinPage(page, 'https://bank.test/x', {})).resolves.toBeNull();
  });
});

describe('in-page fetch helpers call evaluate with one argument', () => {
  it('passes the POST inputs as a single object, as Playwright requires', async () => {
    const evaluate = vi.fn(async () => ({ status: 204, text: '' }));

    await fetchPostWithinPage({ evaluate } as unknown as Page, 'u', { a: 1 }, { h: 'v' });

    const call = evaluate.mock.calls[0] as unknown as unknown[];
    expect(call).toHaveLength(2);
    expect(call[1]).toEqual({ url: 'u', data: { a: 1 }, extraHeaders: { h: 'v' } });
  });
});

/**
 * A logged-in Poalim page for the helpers that read the XSRF cookie and then `evaluate` once: its
 * `evaluate` is Playwright's (one argument) and runs the in-page function here, against `fetch`.
 */
function poalimPage(url = 'https://biz2.bankhapoalim.co.il/mytrade/app') {
  const evaluate = vi.fn(async (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg));
  const page = {
    url: () => url,
    context: () => ({ cookies: () => Promise.resolve(cookies) }),
    evaluate,
  } as unknown as Page;
  return { page, evaluate };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('fetchPoalimMytradeWithinPage', () => {
  it('sends the XSRF token, the session headers and the JSON content type, with credentials', async () => {
    const fetchMock = stubFetch({ json: { ok: 1 } });
    const { page } = poalimPage();

    await expect(
      fetchPoalimMytradeWithinPage(page, 'https://biz2.bankhapoalim.co.il/mytrade/api/x', {
        session: 'key',
        csession: '0.6',
      }),
    ).resolves.toEqual({ ok: 1 });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://biz2.bankhapoalim.co.il/mytrade/api/x');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(Object.fromEntries((init!.headers as Headers).entries())).toEqual({
      'x-xsrf-token': 'poalim-token',
      session: 'key',
      csession: '0.6',
      'content-type': 'application/json; charset=utf-8',
    });
  });

  it('omits csession when the session has none, and the XSRF header when there is no cookie', async () => {
    const fetchMock = stubFetch({ json: {} });
    const { page } = poalimPage('https://example.com/');

    await fetchPoalimMytradeWithinPage(page, 'https://example.com/api', { session: 'key' }, 'GET');

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init!.method).toBe('GET');
    expect(Object.fromEntries((init!.headers as Headers).entries())).toEqual({
      session: 'key',
      'content-type': 'application/json; charset=utf-8',
    });
  });

  it('returns null for a 204 No Content response', async () => {
    stubFetch({ status: 204 });
    const { page } = poalimPage();

    await expect(
      fetchPoalimMytradeWithinPage(page, 'https://biz2.bankhapoalim.co.il/x', { session: 'k' }),
    ).resolves.toBeNull();
  });

  it('calls evaluate with a single object argument, as Playwright requires', async () => {
    stubFetch({ json: {} });
    const { page, evaluate } = poalimPage();

    await fetchPoalimMytradeWithinPage(page, 'u', { session: 'k' }, 'GET');

    const call = evaluate.mock.calls[0] as unknown as unknown[];
    expect(call).toHaveLength(2);
    expect(call[1]).toEqual({
      url: 'u',
      headers: {
        'X-XSRF-TOKEN': 'poalim-token',
        session: 'k',
        'Content-Type': 'application/json; charset=utf-8',
      },
      method: 'GET',
    });
  });
});

describe('fetchPoalimXSRFWithinPage', () => {
  it('POSTs an empty JSON object with the XSRF token, the pageUuid and a fresh uuid', async () => {
    const fetchMock = stubFetch({ json: { ok: 1 } });
    const { page, evaluate } = poalimPage();

    await expect(
      fetchPoalimXSRFWithinPage(page, 'https://biz2.bankhapoalim.co.il/x', 'page-uuid'),
    ).resolves.toEqual({ ok: 1 });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init).toMatchObject({ method: 'POST', body: '{}', credentials: 'include' });
    const headers = Object.fromEntries((init!.headers as Headers).entries());
    expect(headers).toMatchObject({
      'x-xsrf-token': 'poalim-token',
      pageuuid: 'page-uuid',
      'content-type': 'application/json;charset=UTF-8',
    });
    expect(headers['uuid']).toMatch(UUID);
    expect((evaluate.mock.calls[0] as unknown as unknown[]).length).toBe(2);
  });
});

describe('fetchPoalimXSRFGetWithinPage', () => {
  const url = 'https://biz2.bankhapoalim.co.il/deposits';

  it('GETs with the XSRF token, the pageUuid, a fresh uuid and a JSON accept header', async () => {
    const fetchMock = stubFetch({ json: { ok: 1 } });
    const { page } = poalimPage();

    await expect(fetchPoalimXSRFGetWithinPage(page, url, 'page-uuid')).resolves.toEqual({ ok: 1 });

    const [calledUrl, init] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe(url);
    expect(init).toMatchObject({ method: 'GET', credentials: 'include' });
    const headers = init!.headers as Record<string, string>;
    expect(headers).toMatchObject({
      'X-XSRF-TOKEN': 'poalim-token',
      pageUuid: 'page-uuid',
      Accept: 'application/json, text/plain, */*',
    });
    expect(headers['uuid']).toMatch(UUID);
  });

  it('calls evaluate with a single object argument, as Playwright requires', async () => {
    stubFetch({ json: {} });
    const { page, evaluate } = poalimPage();

    await fetchPoalimXSRFGetWithinPage(page, url, 'page-uuid');

    const call = evaluate.mock.calls[0] as unknown as unknown[];
    expect(call).toHaveLength(2);
    expect(call[1]).toEqual({ url, headers: expect.objectContaining({ pageUuid: 'page-uuid' }) });
  });

  it('returns null for a 204 and rejects on any other failed status', async () => {
    const { page } = poalimPage();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ status: 204, text: async () => '' })),
    );
    await expect(fetchPoalimXSRFGetWithinPage(page, url, 'p')).resolves.toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ status: 500, text: async () => '' })),
    );
    await expect(fetchPoalimXSRFGetWithinPage(page, url, 'p')).rejects.toThrow(/status 500/);
  });
});

describe('a failed response', () => {
  const LOGIN_PAGE = '\n<!DOCTYPE html><html><body>Sign in</body></html>';
  const url = 'https://biz2.bankhapoalim.co.il/api/data?accountId=12-345-678901';
  const helpers = {
    fetchGetWithinPage: () => fetchGetWithinPage(poalimPage().page, url),
    fetchPostWithinPage: () => fetchPostWithinPage(poalimPage().page, url, {}),
    fetchPoalimXSRFWithinPage: () => fetchPoalimXSRFWithinPage(poalimPage().page, url, 'uuid'),
    fetchPoalimXSRFGetWithinPage: () =>
      fetchPoalimXSRFGetWithinPage(poalimPage().page, url, 'uuid'),
    fetchPoalimMytradeWithinPage: () =>
      fetchPoalimMytradeWithinPage(poalimPage().page, url, { session: 'k' }),
  };
  const all = Object.entries(helpers);
  // mytrade reports its failures in the body, whatever the status
  const checkingStatus = all.filter(([name]) => name !== 'fetchPoalimMytradeWithinPage');

  it.each(checkingStatus)('%s rejects a JSON body with a failed status', async (_name, call) => {
    stubFetch({ status: 429, json: { message: 'Too many requests' } });

    await expect(call()).rejects.toThrow(/^(GET|POST) \/api\/data failed with status 429$/);
  });

  it.each(all)('%s rejects a web page, whatever its status', async (_name, call) => {
    stubFetch({ text: LOGIN_PAGE });
    await expect(call()).rejects.toThrow(
      /^(GET|POST) \/api\/data answered with a web page instead of data; the session may have expired \(status 200\)$/,
    );

    stubFetch({ status: 503, text: LOGIN_PAGE });
    await expect(call()).rejects.toThrow(/\/api\/data failed with status 503$/);
  });

  it.each([401, 403])('says the session may have expired on a %i', async status => {
    stubFetch({ status, json: {} });

    await expect(fetchGetWithinPage(page, url)).rejects.toThrow(
      `GET /api/data failed with status ${status}; the session may have expired`,
    );
  });

  it('rejects an empty or cut body that is not a 204', async () => {
    for (const text of ['', '{"transactions":[']) {
      stubFetch({ text });
      await expect(fetchGetWithinPage(page, url)).rejects.toThrow(
        'GET /api/data answered with something that is not JSON (status 200)',
      );
    }
  });

  it('gives the caller the error body it recognises, and only that one', async () => {
    const known = (body: object) => 'known' in body;

    stubFetch({ status: 500, json: { known: true } });
    await expect(fetchGetWithinPage(page, url, known)).resolves.toEqual({ known: true });
    await expect(fetchPostWithinPage(page, url, {}, {}, known)).resolves.toEqual({ known: true });

    stubFetch({ status: 500, json: { other: true } });
    await expect(fetchGetWithinPage(page, url, known)).rejects.toThrow('failed with status 500');
  });

  it('never takes a failed status without a JSON object for a response with no data', async () => {
    for (const text of ['null', '', '"error"']) {
      stubFetch({ status: 500, text });
      await expect(helpers.fetchPoalimMytradeWithinPage()).rejects.toThrow(
        'failed with status 500',
      );
    }
  });

  it('gives a mytrade error body to the caller, whatever the status', async () => {
    const json = { Exception: { '-ExceptionType': 'InvalidSessionException' } };
    stubFetch({ status: 401, json });

    await expect(helpers.fetchPoalimMytradeWithinPage()).resolves.toEqual(json);
  });
});
