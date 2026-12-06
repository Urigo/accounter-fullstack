import type { Page as PlaywrightPage } from 'playwright';
import type { Page } from 'puppeteer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  captureMytradeSession,
  fetchGetWithinPage,
  fetchPostWithinPage,
  getXsrfToken,
  type EvaluablePage,
} from '../fetch.js';

// All scrapers share the default browser context, so the context returns cookies
// for every bank visited in the run — the lookup must be domain-scoped.
const cookies = [
  { name: 'XSRF-TOKEN', value: 'isracard-token', domain: 'digital.isracard.co.il' },
  { name: 'XSRF-TOKEN', value: 'poalim-token', domain: '.bankhapoalim.co.il' },
  { name: 'OTHER', value: 'irrelevant', domain: 'biz2.bankhapoalim.co.il' },
];

function pageAt(url: string): Page {
  return {
    url: () => url,
    browserContext: () => ({ cookies: () => Promise.resolve(cookies) }),
  } as unknown as Page;
}

describe('getXsrfToken', () => {
  it('picks the token for the page host, not another bank in the same context', async () => {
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
    await expect(
      getXsrfToken(pageAt('https://digital.isracard.co.il/y')),
    ).resolves.toBe('isracard-token');
  });

  it('does not match a host that merely shares a suffix string', async () => {
    await expect(
      getXsrfToken(pageAt('https://notbankhapoalim.co.il/z')),
    ).resolves.toBeUndefined();
  });

  it('returns undefined when no XSRF cookie exists for the host', async () => {
    await expect(getXsrfToken(pageAt('https://example.com/'))).resolves.toBeUndefined();
  });

  it('reads cookies from the browser context, not the deprecated page API', async () => {
    const contextCookies = vi.fn().mockResolvedValue(cookies);
    const pageCookies = vi.fn();
    const page = {
      url: () => 'https://biz2.bankhapoalim.co.il/',
      cookies: pageCookies,
      browserContext: () => ({ cookies: contextCookies }),
    } as unknown as Page;

    await getXsrfToken(page);
    expect(contextCookies).toHaveBeenCalledOnce();
    expect(pageCookies).not.toHaveBeenCalled();
  });
});

/** Minimal stand-in for puppeteer's request-event plumbing. */
function emitterPage() {
  const listeners = new Set<(req: unknown) => void>();
  const page = {
    on: (event: string, fn: (req: unknown) => void) => {
      if (event === 'request') listeners.add(fn);
      return page;
    },
    off: (event: string, fn: (req: unknown) => void) => {
      if (event === 'request') listeners.delete(fn);
      return page;
    },
  } as unknown as Page;

  const emit = (url: string, headers: Record<string, string>) => {
    for (const fn of [...listeners]) fn({ url: () => url, headers: () => headers });
  };

  return { page, emit, listenerCount: () => listeners.size };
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

  it('detaches its listener once resolved, and after timing out', async () => {
    const { page, emit, listenerCount } = emitterPage();
    const captured = captureMytradeSession(page);
    expect(listenerCount()).toBe(1);
    emit('https://biz2.bankhapoalim.co.il/mytrade/api/x', { session: 'k' });
    await captured;
    expect(listenerCount()).toBe(0);

    const timedOut = captureMytradeSession(page, 20);
    expect(listenerCount()).toBe(1);
    await expect(timedOut).rejects.toThrow(/Timed out/);
    expect(listenerCount()).toBe(0);
  });
});

/**
 * Fake pages that run the in-page function in this process, against a stubbed `fetch`. They differ
 * the way the two libraries do: Playwright's `evaluate(fn, arg)` takes one argument, Puppeteer's
 * `evaluate(fn, ...args)` takes any number. The helpers must work with both.
 */
const playwrightStylePage: EvaluablePage = {
  evaluate: async (fn, arg) => fn(arg),
};
const puppeteerStylePage = {
  evaluate: async (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => fn(...args),
} as EvaluablePage;

const pages = { Playwright: playwrightStylePage, Puppeteer: puppeteerStylePage };

function stubFetch(response: { status?: number; json?: unknown } = {}) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    status: response.status ?? 200,
    json: async () => response.json,
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('in-page fetch helpers accept both libraries', () => {
  it('type-checks against Puppeteer and Playwright pages', () => {
    // Compile-time only: tsc fails this file if either library's Page stops satisfying the type.
    const accept = (page: EvaluablePage) => page;
    accept({} as Page);
    accept({} as PlaywrightPage);
    expect(true).toBe(true);
  });
});

describe.each(Object.entries(pages))('fetchGetWithinPage (%s-style evaluate)', (_name, page) => {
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

describe.each(Object.entries(pages))('fetchPostWithinPage (%s-style evaluate)', (_name, page) => {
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
    const evaluate = vi.fn(async () => null);

    await fetchPostWithinPage({ evaluate } as unknown as EvaluablePage, 'u', { a: 1 }, { h: 'v' });

    const call = evaluate.mock.calls[0] as unknown as unknown[];
    expect(call).toHaveLength(2);
    expect(call[1]).toEqual({ url: 'u', data: { a: 1 }, extraHeaders: { h: 'v' } });
  });
});
