import { beforeEach, describe, expect, it, vi } from 'vitest';

const { launch, newContext, newPage, browserClose } = vi.hoisted(() => {
  const browserClose = vi.fn(async () => undefined);
  const newPage = vi.fn(async () => ({}));
  const newContext = vi.fn(async (_options?: Record<string, unknown>) => ({ newPage }));
  const launch = vi.fn(async (_options?: Record<string, unknown>) => ({
    newContext,
    close: browserClose,
  }));
  return { launch, newContext, newPage, browserClose };
});

vi.mock('playwright', () => ({ chromium: { launch } }));
vi.mock('../otsar-hahayal/login-fetch-user-data.js', () => ({
  loginAndGetUserData: vi.fn(async () => ({})),
}));

import { otsarHahayal, resolveOtsarLaunchOptions } from '../otsar-hahayal/index.js';

const credentials = { userCode: 'user', password: 'pass' };

describe('resolveOtsarLaunchOptions', () => {
  it('lets an explicit option win over init() settings', () => {
    expect(resolveOtsarLaunchOptions({ headless: false }, { headless: true }).headless).toBe(false);
    expect(resolveOtsarLaunchOptions({ headless: true }, { headless: false }).headless).toBe(true);
  });

  it("falls back to init()'s value when the option is unset", () => {
    expect(resolveOtsarLaunchOptions({}, { headless: false }).headless).toBe(false);
    expect(resolveOtsarLaunchOptions(undefined, { headless: true }).headless).toBe(true);
  });

  it('defaults to headless when nothing is set', () => {
    expect(resolveOtsarLaunchOptions().headless).toBe(true);
    expect(resolveOtsarLaunchOptions({}, {}).headless).toBe(true);
  });

  it('adds userAgent to the context options only when set', () => {
    expect(resolveOtsarLaunchOptions({}, { userAgent: 'UA/1.0' }).contextOptions).toEqual({
      acceptDownloads: true,
      userAgent: 'UA/1.0',
    });
    expect(resolveOtsarLaunchOptions({}, {}).contextOptions).toEqual({ acceptDownloads: true });
    expect(resolveOtsarLaunchOptions({}, { userAgent: '' }).contextOptions).toEqual({
      acceptDownloads: true,
    });
  });
});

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
