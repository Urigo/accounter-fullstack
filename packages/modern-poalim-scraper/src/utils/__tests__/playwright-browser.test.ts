import type { Browser, Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newScraperPage, playwrightUserAgentOverride } from '../playwright-browser.js';
import { buildUserAgentOverride } from '../user-agent-params.js';

const HEADLESS_LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.7000.1 Safari/537.36';
const CONFIGURED_LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36';
const WINDOWS_158_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36';

/** A fake Playwright browser, context and CDP sessions: no real browser, no network. */
function fakeBrowser({ browserVersion = '158.0.7000.1' } = {}) {
  type Handler = (page: Page) => void;
  const pageHandlers: Handler[] = [];
  const sessions = new Map<unknown, { send: ReturnType<typeof vi.fn>; detach: ReturnType<typeof vi.fn> }>();

  const context = {
    browser: () => ({ version: () => browserVersion }),
    on: vi.fn((event: string, handler: Handler) => {
      if (event === 'page') pageHandlers.push(handler);
    }),
    newCDPSession: vi.fn(async (page: unknown) => {
      const session = { send: vi.fn(async () => undefined), detach: vi.fn() };
      sessions.set(page, session);
      return session;
    }),
    newPage: vi.fn(),
    close: vi.fn(async () => undefined),
  };

  /** A page of the context whose real user agent is `userAgent`. */
  const makePage = (userAgent = HEADLESS_LINUX_UA) =>
    ({
      evaluate: vi.fn(async () => userAgent),
      context: () => context,
      isClosed: () => false,
    }) as unknown as Page;

  const firstPage = makePage();
  context.newPage.mockResolvedValue(firstPage);
  const newContext = vi.fn(async (_options?: Record<string, unknown>) => context);
  const browser = { newContext, version: () => browserVersion } as unknown as Browser;

  return { browser, newContext, context, firstPage, makePage, sessions, pageHandlers };
}

function overrideSentTo(
  sessions: ReturnType<typeof fakeBrowser>['sessions'],
  page: Page,
): Record<string, unknown> | undefined {
  const call = sessions.get(page)?.send.mock.calls[0];
  expect(call?.[0]).toBe('Network.setUserAgentOverride');
  return call?.[1] as Record<string, unknown> | undefined;
}

describe('newScraperPage: context and page', () => {
  it('creates a context on the given browser with downloads on, and one page in it', async () => {
    const { browser, newContext, context, firstPage } = fakeBrowser();

    const result = await newScraperPage(browser);

    expect(newContext).toHaveBeenCalledTimes(1);
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true });
    expect(context.newPage).toHaveBeenCalledTimes(1);
    expect(result.context).toBe(context);
    expect(result.page).toBe(firstPage);
  });

  it('sets nothing else by default, such as a viewport', async () => {
    const { browser, newContext } = fakeBrowser();

    await newScraperPage(browser, { userAgent: 'UA/1.0' });

    expect(Object.keys(newContext.mock.calls[0]?.[0] ?? {}).sort()).toEqual([
      'acceptDownloads',
      'userAgent',
    ]);
  });

  it('passes the configured user agent to the context', async () => {
    const { browser, newContext } = fakeBrowser();

    await newScraperPage(browser, { userAgent: 'UA/1.0' });

    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true, userAgent: 'UA/1.0' });
  });

  it.each([{ settings: undefined }, { settings: {} }, { settings: { userAgent: undefined } }, { settings: { userAgent: '' } }])(
    'leaves the user agent out of the context for $settings',
    async ({ settings }) => {
      const { browser, newContext } = fakeBrowser();

      await newScraperPage(browser, settings);

      expect(newContext.mock.calls[0]?.[0]).toEqual({ acceptDownloads: true });
    },
  );

  it('gives the context the rewritten form of a configured user agent', async () => {
    const { browser, newContext } = fakeBrowser();

    await newScraperPage(browser, { userAgent: CONFIGURED_LINUX_UA });

    expect(newContext).toHaveBeenCalledWith({
      acceptDownloads: true,
      userAgent: CONFIGURED_LINUX_UA.replace('X11; Linux x86_64', 'Windows NT 10.0; Win64; x64'),
    });
  });

  it('adds the extra context options', async () => {
    const { browser, newContext } = fakeBrowser();

    await newScraperPage(browser, { userAgent: 'UA/1.0' }, { locale: 'he-IL' });

    expect(newContext).toHaveBeenCalledWith({
      acceptDownloads: true,
      locale: 'he-IL',
      userAgent: 'UA/1.0',
    });
  });

  it('lets the settings own the user agent, whatever the extra options say', async () => {
    const { browser, newContext } = fakeBrowser();
    // `userAgent` is not allowed by the type, but a caller could still smuggle one in.
    const extra = { userAgent: 'sneaky/1.0' } as Record<string, unknown>;

    await newScraperPage(browser, { userAgent: 'UA/1.0' }, extra);
    await newScraperPage(browser, undefined, { acceptDownloads: false });

    expect(newContext).toHaveBeenNthCalledWith(1, { acceptDownloads: true, userAgent: 'UA/1.0' });
    expect(newContext).toHaveBeenNthCalledWith(2, { acceptDownloads: false });
  });

  it('never closes or launches the browser', async () => {
    const { browser } = fakeBrowser();
    Object.assign(browser, { close: vi.fn(), newBrowserCDPSession: vi.fn() });

    await newScraperPage(browser);

    expect(browser.close).not.toHaveBeenCalled();
  });
});

describe('newScraperPage: user-agent override on every page', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('overrides the first page before it is returned', async () => {
    const { browser, sessions, firstPage } = fakeBrowser();

    await newScraperPage(browser);

    expect(overrideSentTo(sessions, firstPage)).toEqual(
      expect.objectContaining({ userAgent: WINDOWS_158_UA, platform: 'Win32' }),
    );
    expect(sessions.size).toBe(1);
  });

  it('overrides a popup the context opens later, so no page reports another user agent', async () => {
    const { browser, sessions, pageHandlers, makePage, firstPage } = fakeBrowser();
    await newScraperPage(browser);
    expect(pageHandlers).toHaveLength(1);

    const popup = makePage();
    pageHandlers[0]?.(popup);
    await vi.waitFor(() => expect(sessions.has(popup)).toBe(true));

    expect(overrideSentTo(sessions, popup)).toEqual(
      overrideSentTo(sessions, firstPage),
    );
    expect(sessions.get(popup)?.detach).not.toHaveBeenCalled();
  });

  it('does not override the first page twice', async () => {
    const { browser, context } = fakeBrowser();

    await newScraperPage(browser);

    expect(context.newCDPSession).toHaveBeenCalledTimes(1);
    expect(context.on).toHaveBeenCalledWith('page', expect.any(Function));
  });

  it('warns about a failed popup override without throwing', async () => {
    const { browser, context, pageHandlers, makePage } = fakeBrowser();
    await newScraperPage(browser);
    const failure = new Error('session failed');
    context.newCDPSession.mockRejectedValueOnce(failure);

    pageHandlers[0]?.(makePage());
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('Failed to set user agent override:', failure));
  });

  it('stays quiet about a popup that closed before it could be overridden', async () => {
    const { browser, pageHandlers, context } = fakeBrowser();
    await newScraperPage(browser);
    const closed = {
      evaluate: vi.fn(async () => Promise.reject(new Error('Target closed'))),
      context: () => context,
      isClosed: () => true,
    } as unknown as Page;

    pageHandlers[0]?.(closed);
    await vi.waitFor(() => expect(closed.evaluate).toHaveBeenCalled());
    await Promise.resolve();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('newScraperPage: failure and configured user agent', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('closes the context it created and rethrows when the page cannot be opened', async () => {
    const { browser, context } = fakeBrowser();
    const failure = new Error('no page');
    context.newPage.mockRejectedValueOnce(failure);

    await expect(newScraperPage(browser)).rejects.toBe(failure);

    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it('still rethrows the original error when closing the context fails too', async () => {
    const { browser, context } = fakeBrowser();
    const failure = new Error('no page');
    context.newPage.mockRejectedValueOnce(failure);
    context.close.mockRejectedValueOnce(new Error('already closed'));

    await expect(newScraperPage(browser)).rejects.toBe(failure);
  });

  it('leaves the context open on success: the caller owns it', async () => {
    const { browser, context } = fakeBrowser();

    await newScraperPage(browser);

    expect(context.close).not.toHaveBeenCalled();
  });

  it('computes the override from the configured user agent without asking the page', async () => {
    const { browser, sessions, firstPage } = fakeBrowser({ browserVersion: '158.0.7000.1' });

    await newScraperPage(browser, { userAgent: CONFIGURED_LINUX_UA });

    expect(firstPage.evaluate).not.toHaveBeenCalled();
    expect(overrideSentTo(sessions, firstPage)).toEqual(
      expect.objectContaining({
        userAgent: CONFIGURED_LINUX_UA.replace('X11; Linux x86_64', 'Windows NT 10.0; Win64; x64'),
        userAgentMetadata: expect.objectContaining({ fullVersion: '100.0.0.0' }),
      }),
    );
  });

  it('sends the same up-front override to a popup, again without asking the page', async () => {
    const { browser, sessions, pageHandlers, makePage, firstPage } = fakeBrowser();
    await newScraperPage(browser, { userAgent: CONFIGURED_LINUX_UA });

    const popup = makePage();
    pageHandlers[0]?.(popup);
    await vi.waitFor(() => expect(sessions.has(popup)).toBe(true));

    expect(popup.evaluate).not.toHaveBeenCalled();
    expect(overrideSentTo(sessions, popup)).toEqual(overrideSentTo(sessions, firstPage));
  });

  it("uses the browser's version for a configured user agent without a Chrome token", async () => {
    const { browser, newContext, sessions, firstPage } = fakeBrowser({ browserVersion: '141.0.1.2' });

    await newScraperPage(browser, { userAgent: 'UA/1.0' });

    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true, userAgent: 'UA/1.0' });
    expect(overrideSentTo(sessions, firstPage)).toEqual(
      expect.objectContaining({
        userAgent: 'UA/1.0',
        userAgentMetadata: expect.objectContaining({ fullVersion: '141.0.1.2' }),
      }),
    );
  });
});

describe('playwrightUserAgentOverride', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it("builds the override from the browser's real user agent when none is configured", async () => {
    const { makePage, sessions, context } = fakeBrowser();
    const page = makePage(HEADLESS_LINUX_UA);

    await playwrightUserAgentOverride(page);

    expect(context.newCDPSession).toHaveBeenCalledWith(page);
    expect(overrideSentTo(sessions, page)).toEqual(
      expect.objectContaining({
        userAgent: WINDOWS_158_UA,
        platform: 'Win32',
        userAgentMetadata: expect.objectContaining({
          fullVersion: '158.0.7000.1',
          platform: 'Windows',
          platformVersion: '10.0',
          mobile: false,
        }),
      }),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('builds the override from the configured user agent, with client hints that match it', async () => {
    // A context-level userAgent is what the page reports, so that is what the override starts from;
    // the browser's own version (158) must not leak into the hints.
    const { makePage, sessions } = fakeBrowser();
    const page = makePage(CONFIGURED_LINUX_UA);

    await playwrightUserAgentOverride(page);

    expect(overrideSentTo(sessions, page)).toEqual(
      expect.objectContaining({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36',
        userAgentMetadata: expect.objectContaining({
          fullVersion: '100.0.0.0',
          brands: [
            { brand: 'Chromium', version: '100' },
            { brand: 'Google Chrome', version: '100' },
            { brand: ';Not A Brand', version: '99' },
          ],
        }),
      }),
    );
  });

  it("falls back to the browser's version when the effective user agent has no Chrome token", async () => {
    const { makePage, sessions } = fakeBrowser({ browserVersion: '141.0.1.2' });
    const page = makePage('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Custom');

    await playwrightUserAgentOverride(page);

    expect(overrideSentTo(sessions, page)).toEqual(
      expect.objectContaining({
        userAgentMetadata: expect.objectContaining({ fullVersion: '141.0.1.2' }),
      }),
    );
  });

  it('sends a given override as it is, without asking the page', async () => {
    const { makePage, sessions } = fakeBrowser();
    const page = makePage();
    const override = buildUserAgentOverride(CONFIGURED_LINUX_UA, '');

    await playwrightUserAgentOverride(page, override);

    expect(page.evaluate).not.toHaveBeenCalled();
    expect(overrideSentTo(sessions, page)).toEqual(override);
  });

  it('keeps the CDP session attached, since detaching would drop the override', async () => {
    const { makePage, sessions } = fakeBrowser();
    const page = makePage();

    await playwrightUserAgentOverride(page);

    expect(sessions.get(page)?.detach).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'the user agent cannot be read',
      arrange: (page: Page) => vi.mocked(page.evaluate).mockRejectedValueOnce(new Error('boom')),
    },
    {
      name: 'the CDP session cannot be created',
      arrange: (page: Page) =>
        vi.mocked(page.context().newCDPSession).mockRejectedValueOnce(new Error('boom')),
    },
    {
      name: 'sending the override fails',
      arrange: (page: Page) =>
        vi
          .mocked(page.context().newCDPSession)
          .mockResolvedValueOnce({ send: vi.fn(async () => Promise.reject(new Error('boom'))) } as never),
    },
  ])('warns and resolves when $name', async ({ arrange }) => {
    const { makePage } = fakeBrowser();
    const page = makePage();
    arrange(page);

    await expect(playwrightUserAgentOverride(page)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('Failed to set user agent override:', new Error('boom'));
  });
});
