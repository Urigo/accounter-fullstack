import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubPlatform } from '../../__tests__/helpers/platform.js';
import { init } from '../../index.js';
import { otsarHahayal } from '../otsar-hahayal/index.js';

const HEADLESS_LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36';
// Chrome reduces its user agent to `<major>.0.0.0`, and the default one is synthesized from that.
const WINDOWS_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

const { launch, loginAndGetUserData } = vi.hoisted(() => ({
  launch: vi.fn(),
  loginAndGetUserData: vi.fn(async (): Promise<Record<string, string>> => ({})),
}));

vi.mock('playwright', () => ({ chromium: { launch } }));
vi.mock('../otsar-hahayal/login-fetch-user-data.js', () => ({ loginAndGetUserData }));

const credentials = { userCode: 'user', password: 'pass' };

// The default user agent is synthesized from the platform; keep the tests independent of the host.
stubPlatform('linux');
const FIVE_MINUTES = 5 * 60 * 1000;

/** A fake Playwright browser with one context and page, as far as `init()` and Otsar need. */
function fakeBrowser() {
  const context = {
    on: vi.fn(),
    newCDPSession: vi.fn(async (_page: unknown) => ({ send: vi.fn(async () => undefined) })),
    newPage: vi.fn(),
    close: vi.fn(async () => undefined),
    browser: () => ({ version: () => '158.0.7000.1' }),
  };
  const page = {
    evaluate: vi.fn(async () => HEADLESS_LINUX_UA),
    context: () => context,
    isClosed: () => false,
  };
  context.newPage.mockResolvedValue(page);
  const browser = {
    newContext: vi.fn(async (_options?: Record<string, unknown>) => context),
    version: () => '158.0.7000.1',
    close: vi.fn(async () => undefined),
    on: vi.fn(),
  };
  return { browser, context, page };
}

let fake: ReturnType<typeof fakeBrowser>;

beforeEach(() => {
  vi.clearAllMocks();
  fake = fakeBrowser();
  launch.mockResolvedValue(fake.browser);
});

describe('otsarHahayal on a given page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const run = (options?: Parameters<typeof otsarHahayal>[2]) =>
    otsarHahayal(fake.page as never, credentials, options);

  it('logs in on the page it is given, and launches nothing itself', async () => {
    const scraper = await run();

    expect(loginAndGetUserData).toHaveBeenCalledWith(credentials, fake.page);
    expect(launch).not.toHaveBeenCalled();
    expect(Object.keys(scraper).sort()).toEqual([
      'close',
      'foreignTransactions',
      'getAccounts',
      'getCreditCardTransactions',
      'getCreditCards',
      'ilsTransactions',
    ]);

    await scraper.close();
  });

  it('closes its own context, not the browser, with close(), and clears the timer', async () => {
    const scraper = await run();
    expect(vi.getTimerCount()).toBe(1);

    await scraper.close();

    expect(fake.context.close).toHaveBeenCalledTimes(1);
    expect(fake.browser.close).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes the context after 5 minutes, in case something hangs, and leaves the browser open', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await run();

    await vi.advanceTimersByTimeAsync(FIVE_MINUTES - 1);
    expect(fake.context.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(fake.context.close).toHaveBeenCalledTimes(1);
    expect(fake.browser.close).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('timed out after 5 minutes'));
    warn.mockRestore();
  });

  it('does not fail the safety timer when closing the context rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.context.close.mockRejectedValueOnce(new Error('already closed'));
    await run();

    await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

    expect(fake.context.close).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('clears the timer and rethrows when the login fails', async () => {
    loginAndGetUserData.mockRejectedValueOnce(new Error('bad login'));

    await expect(run()).rejects.toThrow('bad login');

    expect(vi.getTimerCount()).toBe(0);
    // The context of a scraper that throws is closed by init(), once; not here too.
    expect(fake.context.close).not.toHaveBeenCalled();
  });

  it('ignores the deprecated headless option, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const scraper = await run({ headless: false });

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('`headless` option is ignored'));
    expect(launch).not.toHaveBeenCalled();
    await scraper.close();
    warn.mockRestore();
  });

  it('does not warn when no headless option is passed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const scraper = await run({ validateSchema: true });

    expect(warn).not.toHaveBeenCalled();
    await scraper.close();
    warn.mockRestore();
  });
});

describe('init().otsarHahayal on the shared browser', () => {
  it("runs on init()'s browser with its headless and userAgent settings", async () => {
    const scrapers = await init({ headless: false, userAgent: HEADLESS_LINUX_UA });

    const scraper = await scrapers.otsarHahayal(credentials);

    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'chromium', headless: false }),
    );
    expect(fake.browser.newContext).toHaveBeenCalledWith({
      acceptDownloads: true,
      userAgent: WINDOWS_UA,
    });
    expect(loginAndGetUserData).toHaveBeenCalledWith(credentials, fake.page);

    await scraper.close();
    await scrapers.close();
  });

  it("uses the browser's default user agent and Playwright's default viewport when init() sets nothing", async () => {
    const scrapers = await init();

    const scraper = await scrapers.otsarHahayal(credentials);

    expect(launch).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'chromium', headless: true }),
    );
    const contextOptions = fake.browser.newContext.mock.calls[0]?.[0] ?? {};
    expect(contextOptions).toEqual({ acceptDownloads: true, userAgent: WINDOWS_UA });
    expect(contextOptions).not.toHaveProperty('viewport');

    await scraper.close();
    await scrapers.close();
  });

  it('shares one browser with the other scrapers, and gives each call a context of its own', async () => {
    const scrapers = await init();

    const first = await scrapers.otsarHahayal(credentials);
    const second = await scrapers.otsarHahayal(credentials);

    expect(launch).toHaveBeenCalledTimes(1);
    expect(fake.browser.newContext).toHaveBeenCalledTimes(2);

    await first.close();
    await second.close();
    await scrapers.close();
  });

  it("closes only the scraper's context with its close(), and the browser with init().close()", async () => {
    const scrapers = await init();
    const scraper = await scrapers.otsarHahayal(credentials);

    await scraper.close();

    expect(fake.context.close).toHaveBeenCalledTimes(1);
    expect(fake.browser.close).not.toHaveBeenCalled();

    await scrapers.close();

    expect(fake.browser.close).toHaveBeenCalledTimes(1);
  });

  it('closes the context once, and the browser not at all, when the login fails', async () => {
    loginAndGetUserData.mockRejectedValueOnce(new Error('bad login'));
    const scrapers = await init();

    await expect(scrapers.otsarHahayal(credentials)).rejects.toThrow('bad login');

    expect(fake.context.close).toHaveBeenCalledTimes(1);
    expect(fake.browser.close).not.toHaveBeenCalled();

    await scrapers.close();
  });

  it("keeps the shared browser alive when the safety timer closes the scraper's context", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const scrapers = await init();
      const scraper = await scrapers.otsarHahayal(credentials);

      await vi.advanceTimersByTimeAsync(FIVE_MINUTES);

      expect(fake.context.close).toHaveBeenCalledTimes(1);
      expect(fake.browser.close).not.toHaveBeenCalled();

      // The scraper-app then calls close() on both; the late ones are harmless.
      await scraper.close();
      await scrapers.close();
      expect(fake.browser.close).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});
