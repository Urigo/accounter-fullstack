import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { launch, newContext, newPage, browserClose, loginAndGetUserData } = vi.hoisted(() => {
  const browserClose = vi.fn(async () => undefined);
  const newPage = vi.fn(async () => ({}));
  const newContext = vi.fn(async (_options?: Record<string, unknown>) => ({ newPage }));
  const launch = vi.fn(async (_options?: Record<string, unknown>) => ({
    newContext,
    close: browserClose,
  }));
  const loginAndGetUserData = vi.fn(async (): Promise<Record<string, string>> => ({}));
  return { launch, newContext, newPage, browserClose, loginAndGetUserData };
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
