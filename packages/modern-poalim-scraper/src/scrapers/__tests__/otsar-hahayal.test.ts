import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  launch,
  newContext,
  newPage,
  browserClose,
  loginAndGetUserData,
  page,
  newCDPSession,
  cdpSend,
  evaluate,
} = vi.hoisted(() => {
    const browserClose = vi.fn(async () => undefined);
    const loginAndGetUserData = vi.fn(async (): Promise<Record<string, string>> => ({}));
    const cdpSend = vi.fn(async (_method: string, _params: unknown) => undefined);
    const newCDPSession = vi.fn(async (_page: unknown) => ({ send: cdpSend }));
    const evaluate = vi.fn(
      async () =>
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.7000.1 Safari/537.36',
    );
    const context = {
      on: vi.fn(),
      newCDPSession,
      browser: () => ({ version: () => '158.0.7000.1' }),
    };
    const page = { evaluate, context: () => context, isClosed: () => false };
    const newPage = vi.fn(async () => page);
    const newContext = vi.fn(async (_options?: Record<string, unknown>) => ({
      ...context,
      newPage,
    }));
    const launch = vi.fn(async (_options?: Record<string, unknown>) => ({
      newContext,
      close: browserClose,
      version: () => '158.0.7000.1',
    }));
    return {
      launch,
      newContext,
      newPage,
      browserClose,
      loginAndGetUserData,
      page,
      newCDPSession,
      cdpSend,
      evaluate,
    };
  });

vi.mock('playwright', () => ({ chromium: { launch } }));
vi.mock('../otsar-hahayal/login-fetch-user-data.js', () => ({ loginAndGetUserData }));
vi.mock('puppeteer-extra', () => ({
  default: { use: vi.fn(), launch: vi.fn(async () => ({ close: vi.fn() })) },
}));
vi.mock('puppeteer-extra-plugin-stealth', () => ({ default: vi.fn() }));

import { init } from '../../index.js';
import { otsarHahayal } from '../otsar-hahayal/index.js';

const credentials = { userCode: 'user', password: 'pass' };

describe('otsarHahayal browser launch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function run(
    options?: Parameters<typeof otsarHahayal>[1],
    browserSettings?: Parameters<typeof otsarHahayal>[2],
  ) {
    const scraper = await otsarHahayal(credentials, options, browserSettings);
    await scraper.close();
  }

  it('launches headless by default when called directly', async () => {
    await run();
    expect(launch).toHaveBeenCalledWith({ headless: true });
    expect(browserClose).toHaveBeenCalledTimes(1);
  });

  it("uses init()'s headless when the option is unset", async () => {
    await run({}, { headless: false });
    expect(launch).toHaveBeenCalledWith({ headless: false });
  });

  it('prefers the explicit headless option over init()', async () => {
    await run({ headless: false }, { headless: true });
    expect(launch).toHaveBeenCalledWith({ headless: false });
    await run({ headless: true }, { headless: false });
    expect(launch).toHaveBeenLastCalledWith({ headless: true });
  });

  it("passes init()'s userAgent to newContext", async () => {
    await run({}, { userAgent: 'UA/1.0' });
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true, userAgent: 'UA/1.0' });
    expect(newPage).toHaveBeenCalledTimes(1);
  });

  it('leaves userAgent out of newContext when it is not set', async () => {
    await run({}, { headless: true });
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true });
    expect(newContext.mock.calls[0]?.[0]).not.toHaveProperty('userAgent');
  });

  it('applies the override built from the configured user agent before logging in', async () => {
    await run({}, { userAgent: 'UA/1.0' });

    // Built from the configured value, not from what the page reports; no `evaluate` is needed.
    expect(evaluate).not.toHaveBeenCalled();
    expect(newCDPSession).toHaveBeenCalledWith(page);
    expect(cdpSend).toHaveBeenCalledWith(
      'Network.setUserAgentOverride',
      expect.objectContaining({
        userAgent: 'UA/1.0',
        platform: 'Win32',
        userAgentMetadata: expect.objectContaining({ fullVersion: '158.0.7000.1' }),
      }),
    );
    expect(loginAndGetUserData).toHaveBeenCalledWith(credentials, page);
    expect(cdpSend.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(loginAndGetUserData).mock.invocationCallOrder[0] as number,
    );
  });

  it("applies the override built from the browser's real user agent when none is configured", async () => {
    await run();

    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(cdpSend).toHaveBeenCalledWith(
      'Network.setUserAgentOverride',
      expect.objectContaining({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36',
        platform: 'Win32',
      }),
    );
  });

  it('still runs when the override cannot be applied', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    evaluate.mockRejectedValueOnce(new Error('page crashed'));

    await run();

    expect(warn).toHaveBeenCalledWith('Failed to set user agent override:', expect.any(Error));
    expect(loginAndGetUserData).toHaveBeenCalledTimes(1);
    expect(browserClose).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('otsarHahayal failure cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes the browser and clears the timer when login fails', async () => {
    loginAndGetUserData.mockRejectedValueOnce(new Error('bad login'));

    await expect(otsarHahayal(credentials)).rejects.toThrow('bad login');

    expect(browserClose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes the browser and clears the timer when the context cannot be created', async () => {
    newContext.mockRejectedValueOnce(new Error('no context'));

    await expect(otsarHahayal(credentials)).rejects.toThrow('no context');

    expect(browserClose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('init() browser settings reach Otsar Hahayal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes init()'s headless and userAgent to the Playwright browser", async () => {
    const scrapers = await init({ headless: false, userAgent: 'X' });
    const scraper = await scrapers.otsarHahayal(credentials);

    expect(launch).toHaveBeenCalledWith({ headless: false });
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true, userAgent: 'X' });

    await scraper.close();
    await scrapers.close();
  });

  it('launches headless, with no userAgent, when init() sets nothing', async () => {
    const scrapers = await init();
    const scraper = await scrapers.otsarHahayal(credentials);

    expect(launch).toHaveBeenCalledWith({ headless: true });
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true });

    await scraper.close();
    await scrapers.close();
  });
});
