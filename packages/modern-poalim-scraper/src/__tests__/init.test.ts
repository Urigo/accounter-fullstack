import { beforeEach, describe, expect, it, vi } from 'vitest';

const HEADLESS_LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.7000.1 Safari/537.36';

const mocks = vi.hoisted(() => ({
  playwrightLaunch: vi.fn(),
  puppeteerLaunch: vi.fn(),
  isracard: vi.fn(),
  amex: vi.fn(),
  cal: vi.fn(),
  discount: vi.fn(),
  leumi: vi.fn(),
  max: vi.fn(),
  hapoalim: vi.fn(),
}));

vi.mock('playwright', () => ({ chromium: { launch: mocks.playwrightLaunch } }));
vi.mock('puppeteer-extra', () => ({
  default: { use: vi.fn(), launch: mocks.puppeteerLaunch },
}));
vi.mock('puppeteer-extra-plugin-stealth', () => ({ default: vi.fn() }));
vi.mock('../utils/browser-util.js', () => ({
  newPage: vi.fn(async (browser: { newPage: () => unknown }) => browser.newPage()),
}));
vi.mock('../scrapers/leumi/index.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../scrapers/leumi/index.js')>()),
  leumi: mocks.leumi,
}));
vi.mock('../scrapers/max.js', () => ({ max: mocks.max }));
vi.mock('../scrapers/scrapers-index.js', () => ({
  isracard: mocks.isracard,
  amex: mocks.amex,
  cal: mocks.cal,
  discount: mocks.discount,
  hapoalim: mocks.hapoalim,
}));

import { init } from '../index.js';

const credentials = { ID: '1', password: 'p', card6Digits: '123456' };
const calCredentials = { username: 'u', password: 'p', last4Digits: '1234' };
/**
 * The scraper that stands in for "a scraper still on Puppeteer": the one that migrates last, so the
 * Puppeteer-side tests keep a real subject until then. This is the single place to change it. The
 * stand-in calls (`standIn(standInCredentials)`) rely on Leumi's signature (credentials or
 * `undefined`, then options); another stand-in needs its own arguments. These tests go away when
 * Leumi migrates: no scraper is left on Puppeteer, and `init()` stops launching its browser.
 */
const puppeteerStandIn = 'leumi' as const;
type StandIn = Awaited<ReturnType<typeof init>>[typeof puppeteerStandIn];
const standInCredentials: Parameters<StandIn>[0] = undefined; // Leumi's credentials are optional

/** A fake Playwright browser with one context and page, as far as `newScraperPage` needs. */
function fakePlaywrightBrowser() {
  const context = {
    on: vi.fn(),
    newCDPSession: vi.fn(async () => ({ send: vi.fn(async () => undefined) })),
    newPage: vi.fn(),
    close: vi.fn(async () => undefined),
    browser: () => ({ version: () => '158.0.7000.1' }),
  };
  const page = { evaluate: vi.fn(async () => HEADLESS_LINUX_UA), context: () => context, isClosed: () => false };
  context.newPage.mockResolvedValue(page);
  const browser = {
    newContext: vi.fn(async (_options?: Record<string, unknown>) => context),
    version: () => '158.0.7000.1',
    close: vi.fn(async () => undefined),
    on: vi.fn(),
  };
  return { browser, context, page };
}

function fakePuppeteerBrowser() {
  return {
    newPage: vi.fn(async () => ({ setViewport: vi.fn() })),
    close: vi.fn(async () => undefined),
    on: vi.fn(),
  };
}

/** A promise settled from outside, to hold a launch in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let playwright: ReturnType<typeof fakePlaywrightBrowser>;
let puppeteer: ReturnType<typeof fakePuppeteerBrowser>;

beforeEach(() => {
  vi.clearAllMocks();
  playwright = fakePlaywrightBrowser();
  puppeteer = fakePuppeteerBrowser();
  mocks.playwrightLaunch.mockResolvedValue(playwright.browser);
  mocks.puppeteerLaunch.mockResolvedValue(puppeteer);
  mocks.isracard.mockResolvedValue({ scraper: 'isracard' });
  mocks.amex.mockResolvedValue({ scraper: 'amex' });
  mocks.cal.mockResolvedValue({ scraper: 'cal' });
  mocks.discount.mockResolvedValue({ scraper: 'discount' });
  mocks[puppeteerStandIn].mockResolvedValue({ scraper: puppeteerStandIn });
  mocks.max.mockResolvedValue({ scraper: 'max' });
  mocks.hapoalim.mockResolvedValue({ scraper: 'hapoalim' });
});

describe('init: lazy launches', () => {
  it('launches no browser until a scraper is called', async () => {
    const { close } = await init();

    expect(mocks.playwrightLaunch).not.toHaveBeenCalled();
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();

    await close();
  });

  it('launches only Playwright for a migrated scraper (Isracard)', async () => {
    const { isracard } = await init();

    await isracard(credentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();
  });

  it('launches only Playwright for a migrated scraper (Discount)', async () => {
    const { discount } = await init();

    await discount({ ID: '1', password: 'p' });

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();
  });

  it('launches only Playwright for a migrated scraper (Hapoalim)', async () => {
    const { hapoalim } = await init();

    await hapoalim({ userCode: 'u', password: 'p' });

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();
  });

  it('launches only Playwright for Amex too, and shares the browser with Isracard', async () => {
    const { isracard, amex } = await init();

    await isracard(credentials);
    await amex(credentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();
  });

  it('launches only Puppeteer for a scraper still on it (the stand-in)', async () => {
    const { [puppeteerStandIn]: standIn } = await init();

    await standIn(standInCredentials);

    expect(mocks.puppeteerLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.playwrightLaunch).not.toHaveBeenCalled();
  });

  it('launches each browser once and reuses it across calls', async () => {
    const { isracard, [puppeteerStandIn]: standIn } = await init();

    await isracard(credentials);
    await isracard(credentials);
    await standIn(standInCredentials);
    await standIn(standInCredentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.puppeteerLaunch).toHaveBeenCalledTimes(1);
  });

  it('launches one browser under concurrent first calls', async () => {
    const launch = deferred<typeof playwright.browser>();
    mocks.playwrightLaunch.mockReturnValue(launch.promise);
    const { isracard } = await init();

    const calls = [isracard(credentials), isracard(credentials), isracard(credentials)];
    launch.resolve(playwright.browser);
    await Promise.all(calls);

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(playwright.browser.newContext).toHaveBeenCalledTimes(3);
  });

  it('retries after a failed launch instead of caching the failure', async () => {
    mocks.playwrightLaunch.mockRejectedValueOnce(new Error('no chromium'));
    const { isracard } = await init();

    await expect(isracard(credentials)).rejects.toThrow('no chromium');
    await expect(isracard(credentials)).resolves.toEqual({ scraper: 'isracard' });

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(2);
  });

  it('retries a failed Puppeteer launch too', async () => {
    mocks.puppeteerLaunch.mockRejectedValueOnce(new Error('no chrome'));
    const { [puppeteerStandIn]: standIn } = await init();

    await expect(standIn(standInCredentials)).rejects.toThrow('no chrome');
    await expect(standIn(standInCredentials)).resolves.toEqual({ scraper: puppeteerStandIn });
  });

  it('shares one failed launch between concurrent callers, then retries on the next call', async () => {
    const launch = deferred<typeof playwright.browser>();
    mocks.playwrightLaunch.mockReturnValueOnce(launch.promise);
    const { isracard } = await init();

    const first = isracard(credentials);
    const second = isracard(credentials);
    launch.reject(new Error('boom'));

    await expect(first).rejects.toThrow('boom');
    await expect(second).rejects.toThrow('boom');
    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);

    await isracard(credentials);
    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(2);
  });
});

/** Fires the `disconnected` listener `lazyBrowser` registered on a fake browser. */
function disconnect(browser: { on: ReturnType<typeof vi.fn> }) {
  const call = browser.on.mock.calls.find(([event]) => event === 'disconnected');
  (call?.[1] as () => void)();
}

describe('init: crashed browsers', () => {
  it('relaunches Playwright on the next call after the browser disconnects', async () => {
    const second = fakePlaywrightBrowser();
    mocks.playwrightLaunch.mockResolvedValueOnce(playwright.browser).mockResolvedValueOnce(second.browser);
    const { isracard } = await init();

    await isracard(credentials);
    disconnect(playwright.browser);
    await isracard(credentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(2);
    expect(second.browser.newContext).toHaveBeenCalledTimes(1);
  });

  it('relaunches Puppeteer on the next call after the browser disconnects', async () => {
    const { [puppeteerStandIn]: standIn } = await init();

    await standIn(standInCredentials);
    disconnect(puppeteer);
    await standIn(standInCredentials);

    expect(mocks.puppeteerLaunch).toHaveBeenCalledTimes(2);
  });

  it('keeps the browser while it stays connected', async () => {
    const { isracard } = await init();

    await isracard(credentials);
    await isracard(credentials);

    expect(playwright.browser.on).toHaveBeenCalledWith('disconnected', expect.any(Function));
    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
  });

  it('ignores the late disconnect of an older browser once a newer one runs', async () => {
    const second = fakePlaywrightBrowser();
    mocks.playwrightLaunch.mockResolvedValueOnce(playwright.browser).mockResolvedValueOnce(second.browser);
    const { isracard } = await init();
    await isracard(credentials);
    disconnect(playwright.browser);
    await isracard(credentials);

    disconnect(playwright.browser);
    await isracard(credentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(2);
  });

  it('does not relaunch after close() when a closing browser disconnects', async () => {
    const { isracard, close } = await init();
    await isracard(credentials);
    await close();

    disconnect(playwright.browser);

    await expect(isracard(credentials)).rejects.toThrow('closed');
    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
  });
});

describe('init: launch settings', () => {
  it('launches Playwright with the full Chromium channel, headless, and the anti-bot arg', async () => {
    const { isracard } = await init();

    await isracard(credentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledWith({
      channel: 'chromium',
      headless: true,
      args: ['--disable-blink-features=AutomationControlled'],
    });
  });

  it('passes headless: false through to Playwright and Puppeteer', async () => {
    const { isracard, [puppeteerStandIn]: standIn } = await init({ headless: false });

    await isracard(credentials);
    await standIn(standInCredentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'chromium', headless: false }),
    );
    expect(mocks.puppeteerLaunch).toHaveBeenCalledWith({ headless: false, args: [] });
  });

  it('keeps --user-agent off the Playwright launch and gives the user agent to the context', async () => {
    const userAgent =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36';
    const { isracard, [puppeteerStandIn]: standIn } = await init({ userAgent });

    await isracard(credentials);
    await standIn(standInCredentials);

    const launchOptions = mocks.playwrightLaunch.mock.calls[0]?.[0] as { args: string[] };
    expect(launchOptions.args.some(arg => arg.includes('user-agent'))).toBe(false);
    // The context gets the rewritten form (Linux becomes Windows), as in newScraperPage.
    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ userAgent: expect.stringContaining('Windows NT 10.0') }),
    );
    // Puppeteer keeps its launch argument.
    expect(mocks.puppeteerLaunch).toHaveBeenCalledWith({
      headless: true,
      args: [`--user-agent=${userAgent}`],
    });
  });

  it('opens each migrated scraper page in its own 1024x768 context and hands it to the scraper', async () => {
    const { isracard } = await init();

    await isracard(credentials, { validateSchema: true });

    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ viewport: { width: 1024, height: 768 }, acceptDownloads: true }),
    );
    expect(mocks.isracard).toHaveBeenCalledWith(playwright.page, credentials, {
      validateSchema: true,
    });
  });
});

describe('init: Amex', () => {
  it('opens its page like Isracard and hands it to the scraper with the options', async () => {
    const { amex } = await init();

    await amex(credentials, { validateSchema: true });

    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ viewport: { width: 1024, height: 768 }, acceptDownloads: true }),
    );
    expect(mocks.amex).toHaveBeenCalledWith(playwright.page, credentials, {
      validateSchema: true,
    });
  });

  it('closes the context and rethrows when the scraper fails', async () => {
    mocks.amex.mockRejectedValueOnce(new Error('Amex login failed: bad password'));
    const { amex } = await init();

    await expect(amex(credentials)).rejects.toThrow('Amex login failed: bad password');

    expect(playwright.context.close).toHaveBeenCalledTimes(1);
    expect(playwright.browser.close).not.toHaveBeenCalled();
  });
});

describe('init: discount', () => {
  it('hands the scraper a page of its own 1024x768 context, with the credentials and options', async () => {
    const { discount } = await init();
    const discountCredentials = { ID: '1', password: 'p' };
    const startDate = new Date(2024, 0, 1);

    await expect(discount(discountCredentials, { startDate })).resolves.toEqual({
      scraper: 'discount',
    });

    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ viewport: { width: 1024, height: 768 } }),
    );
    expect(mocks.discount).toHaveBeenCalledWith(playwright.page, discountCredentials, {
      startDate,
    });
  });

  it('closes the context and rethrows when the login fails', async () => {
    mocks.discount.mockRejectedValueOnce(new Error('Login failed'));
    const { discount } = await init();

    await expect(discount({ ID: '1', password: 'bad' })).rejects.toThrow('Login failed');

    expect(playwright.context.close).toHaveBeenCalledTimes(1);
  });
});

describe('init: Cal', () => {
  it('launches only Playwright', async () => {
    const { cal } = await init();

    await cal(calCredentials);

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();
  });

  it('hands the scraper a page of its own 1024x768 context, with the credentials and options', async () => {
    const { cal } = await init();
    const startDate = new Date(2026, 0, 1);

    await expect(cal(calCredentials, { startDate })).resolves.toEqual({ scraper: 'cal' });

    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ viewport: { width: 1024, height: 768 } }),
    );
    expect(mocks.cal).toHaveBeenCalledWith(playwright.page, calCredentials, { startDate });
    expect(playwright.context.close).not.toHaveBeenCalled();
  });

  it('closes the context and rethrows when the login fails', async () => {
    mocks.cal.mockRejectedValueOnce(new Error('Login failed'));
    const { cal } = await init();

    await expect(cal(calCredentials)).rejects.toThrow('Login failed');

    expect(playwright.context.close).toHaveBeenCalledTimes(1);
  });
});

describe('init: max', () => {
  it('launches only Playwright and shares the browser with the other migrated scrapers', async () => {
    const { isracard, max } = await init();

    await isracard(credentials);
    await max({ username: 'u', password: 'p' });

    expect(mocks.playwrightLaunch).toHaveBeenCalledTimes(1);
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();
  });

  it('hands the scraper a page of its own 1024x768 context, with the credentials and options', async () => {
    const { max } = await init();
    const maxCredentials = { username: 'u', password: 'p' };
    const startDate = new Date(2024, 0, 1);

    await expect(max(maxCredentials, { startDate, futureMonthsToScrape: 1 })).resolves.toEqual({
      scraper: 'max',
    });

    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ viewport: { width: 1024, height: 768 } }),
    );
    expect(mocks.max).toHaveBeenCalledWith(playwright.page, maxCredentials, {
      startDate,
      futureMonthsToScrape: 1,
    });
  });

  it('closes the context and rethrows when the login fails', async () => {
    mocks.max.mockRejectedValueOnce(new Error('Login failed with INVALID_PASSWORD error'));
    const { max } = await init();

    await expect(max({ username: 'u', password: 'bad' })).rejects.toThrow(
      'Login failed with INVALID_PASSWORD error',
    );

    expect(playwright.context.close).toHaveBeenCalledTimes(1);
  });
});

describe('init: hapoalim', () => {
  it('hands the scraper a page of its own 1024x768 context, with the credentials and options', async () => {
    const { hapoalim } = await init();
    const hapoalimCredentials = { userCode: 'u', password: 'p' };
    const otpCallback = async () => '123456';
    const options = { isBusiness: true, validateSchema: true, duration: 3, otpCallback };

    await expect(hapoalim(hapoalimCredentials, options)).resolves.toEqual({
      scraper: 'hapoalim',
    });

    expect(playwright.browser.newContext).toHaveBeenCalledTimes(1);
    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ viewport: { width: 1024, height: 768 }, acceptDownloads: true }),
    );
    expect(mocks.hapoalim).toHaveBeenCalledWith(playwright.page, hapoalimCredentials, options);
    // The very same callback: the scraper-app's wait for the SMS code runs through it.
    expect(mocks.hapoalim.mock.calls[0]![2].otpCallback).toBe(otpCallback);
  });

  it('passes no options through as undefined', async () => {
    const { hapoalim } = await init();

    await hapoalim({ userCode: 'u', password: 'p' });

    expect(mocks.hapoalim).toHaveBeenCalledWith(playwright.page, expect.anything(), undefined);
  });

  it('keeps the context open after a successful login (the getters still use the page)', async () => {
    const { hapoalim } = await init();

    await hapoalim({ userCode: 'u', password: 'p' });

    expect(playwright.context.close).not.toHaveBeenCalled();
  });

  it('closes the context and rethrows when the login fails', async () => {
    mocks.hapoalim.mockRejectedValueOnce(new Error('Timeout 30000ms exceeded.'));
    const { hapoalim } = await init();

    await expect(hapoalim({ userCode: 'u', password: 'bad' })).rejects.toThrow(
      'Timeout 30000ms exceeded.',
    );

    expect(playwright.context.close).toHaveBeenCalledTimes(1);
    expect(playwright.browser.close).not.toHaveBeenCalled();
  });

  it('gives the context the configured user agent', async () => {
    const userAgent =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36';
    const { hapoalim } = await init({ userAgent });

    await hapoalim({ userCode: 'u', password: 'p' });

    expect(playwright.browser.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ userAgent: expect.stringContaining('Windows NT 10.0') }),
    );
  });
});

describe('init: contexts', () => {
  it('leaves the context open after a successful scraper call (its getters still use the page)', async () => {
    const { isracard } = await init();

    await isracard(credentials);

    expect(playwright.context.close).not.toHaveBeenCalled();
  });

  it('closes the context and rethrows when the scraper fails', async () => {
    mocks.isracard.mockRejectedValueOnce(new Error('Isracard login failed: bad password'));
    const { isracard } = await init();

    await expect(isracard(credentials)).rejects.toThrow('Isracard login failed: bad password');

    expect(playwright.context.close).toHaveBeenCalledTimes(1);
    expect(playwright.browser.close).not.toHaveBeenCalled();
  });
});

describe('init: close', () => {
  it('closes only the browsers that were launched', async () => {
    const { isracard, close } = await init();
    await isracard(credentials);

    await close();

    expect(playwright.browser.close).toHaveBeenCalledTimes(1);
    expect(puppeteer.close).not.toHaveBeenCalled();
  });

  it('closes both when both were launched', async () => {
    const { isracard, [puppeteerStandIn]: standIn, close } = await init();
    await isracard(credentials);
    await standIn(standInCredentials);

    await close();

    expect(playwright.browser.close).toHaveBeenCalledTimes(1);
    expect(puppeteer.close).toHaveBeenCalledTimes(1);
  });

  it('does nothing when nothing was launched', async () => {
    const { close } = await init();

    await expect(close()).resolves.toBeUndefined();
  });

  it('still closes the other browser when one close fails, and reports the failure', async () => {
    const { isracard, [puppeteerStandIn]: standIn, close } = await init();
    await isracard(credentials);
    await standIn(standInCredentials);
    playwright.browser.close.mockRejectedValueOnce(new Error('playwright close failed'));

    await expect(close()).rejects.toThrow('playwright close failed');
    expect(puppeteer.close).toHaveBeenCalledTimes(1);
  });

  it('still closes Playwright when the Puppeteer close fails', async () => {
    const { isracard, [puppeteerStandIn]: standIn, close } = await init();
    await isracard(credentials);
    await standIn(standInCredentials);
    puppeteer.close.mockRejectedValueOnce(new Error('puppeteer close failed'));

    await expect(close()).rejects.toThrow('puppeteer close failed');
    expect(playwright.browser.close).toHaveBeenCalledTimes(1);
  });

  it('reports both failures together when both closes fail', async () => {
    const { isracard, [puppeteerStandIn]: standIn, close } = await init();
    await isracard(credentials);
    await standIn(standInCredentials);
    playwright.browser.close.mockRejectedValueOnce(new Error('a'));
    puppeteer.close.mockRejectedValueOnce(new Error('b'));

    const error = await close().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map(e => (e as Error).message).sort()).toEqual([
      'a',
      'b',
    ]);
  });

  it('waits for a launch that is still in flight, then closes that browser', async () => {
    const launch = deferred<typeof playwright.browser>();
    mocks.playwrightLaunch.mockReturnValue(launch.promise);
    const { isracard, close } = await init();
    const call = isracard(credentials);
    const closing = close();

    launch.resolve(playwright.browser);
    await closing;
    await call.catch(() => {});

    expect(playwright.browser.close).toHaveBeenCalledTimes(1);
  });

  it('does not close a browser whose launch failed', async () => {
    mocks.playwrightLaunch.mockRejectedValueOnce(new Error('no chromium'));
    const { isracard, close } = await init();
    await isracard(credentials).catch(() => {});

    await expect(close()).resolves.toBeUndefined();
    expect(playwright.browser.close).not.toHaveBeenCalled();
  });

  it('refuses to launch a browser after close(), so none is left unclosed', async () => {
    const { isracard, [puppeteerStandIn]: standIn, close } = await init();
    await close();

    await expect(isracard(credentials)).rejects.toThrow('closed');
    await expect(standIn(standInCredentials)).rejects.toThrow('closed');
    expect(mocks.playwrightLaunch).not.toHaveBeenCalled();
    expect(mocks.puppeteerLaunch).not.toHaveBeenCalled();
  });
});
