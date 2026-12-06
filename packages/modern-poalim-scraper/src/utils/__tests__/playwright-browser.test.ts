import type { Browser, Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  newScraperPage,
  playwrightUserAgentOverride,
  openScraperTab,
} from '../playwright-browser.js';
import { buildUserAgentOverride } from '../user-agent-params.js';

const HEADLESS_LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.7000.1 Safari/537.36';
const CONFIGURED_LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Safari/537.36';
const WINDOWS_158_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36';

/** A fake Playwright browser, context and CDP sessions: no real browser, no network. */
function fakeBrowser({ browserVersion = '158.0.7000.1', realUserAgent = HEADLESS_LINUX_UA } = {}) {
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
  // The throwaway page `newScraperPage` reads the browser's real user agent from.
  const probePage = {
    evaluate: vi.fn(async () => realUserAgent),
    close: vi.fn(async () => undefined),
  };
  const newPage = vi.fn(async () => probePage);
  const browser = { newContext, newPage, version: () => browserVersion } as unknown as Browser;

  return { browser, newContext, newPage, probePage, context, firstPage, makePage, sessions, pageHandlers };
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
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true, userAgent: WINDOWS_158_UA });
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
    "gives the context the browser's real user agent, rewritten, for $settings",
    async ({ settings }) => {
      const { browser, newContext } = fakeBrowser();

      await newScraperPage(browser, settings);

      expect(newContext.mock.calls[0]?.[0]).toEqual({
        acceptDownloads: true,
        userAgent: WINDOWS_158_UA,
      });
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
    expect(newContext).toHaveBeenNthCalledWith(2, {
      acceptDownloads: false,
      userAgent: WINDOWS_158_UA,
    });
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
      evaluate: vi.fn(async () => HEADLESS_LINUX_UA),
      context: () => context,
      isClosed: () => true,
    } as unknown as Page;
    context.newCDPSession.mockRejectedValueOnce(new Error('Target closed'));

    pageHandlers[0]?.(closed);
    // The first page's session and the popup's (which fails).
    await vi.waitFor(() => expect(context.newCDPSession).toHaveBeenCalledTimes(2));
    await new Promise(resolve => setTimeout(resolve, 0));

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

  it("sends a popup the first page's override without asking the popup for its user agent", async () => {
    // Asking a popup that is being navigated for `navigator.userAgent` fails (the execution
    // context is destroyed), which left such a tab on the headless user agent.
    const { browser, sessions, pageHandlers, makePage, firstPage } = fakeBrowser();
    await newScraperPage(browser);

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

describe('openScraperTab', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  /** Holds the next CDP session until `release()`, as a slow `newCDPSession` would. */
  function holdNextSession(fake: ReturnType<typeof fakeBrowser>) {
    let release!: () => void;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    fake.context.newCDPSession.mockImplementationOnce(async (page: unknown) => {
      await held;
      const session = { send: vi.fn(async () => undefined), detach: vi.fn() };
      fake.sessions.set(page, session);
      return session;
    });
    return release;
  }

  it('returns the tab only once its override has been sent', async () => {
    const fake = fakeBrowser();
    const { browser, context, sessions, pageHandlers, makePage, firstPage } = fake;
    const { context: scraperContext } = await newScraperPage(browser);
    const tab = makePage();
    // The `page` event fires while `newPage` runs, so the listener starts the override first.
    context.newPage.mockImplementationOnce(async () => {
      pageHandlers[0]?.(tab);
      return tab;
    });
    const release = holdNextSession(fake);

    let opened = false;
    const opening = openScraperTab(scraperContext).then(result => {
      opened = true;
      return result;
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(opened).toBe(false);

    release();

    await expect(opening).resolves.toBe(tab);
    expect(overrideSentTo(sessions, tab)).toEqual(overrideSentTo(sessions, firstPage));
    // One session for the first page, one for the tab: the listener's override is the one awaited.
    expect(context.newCDPSession).toHaveBeenCalledTimes(2);
  });

  it('still overrides the tab, once, when the `page` listener has not run yet', async () => {
    const { browser, context, sessions, pageHandlers, makePage, firstPage } = fakeBrowser();
    const { context: scraperContext } = await newScraperPage(browser);
    const tab = makePage();
    context.newPage.mockResolvedValueOnce(tab);

    await expect(openScraperTab(scraperContext)).resolves.toBe(tab);

    expect(overrideSentTo(sessions, tab)).toEqual(overrideSentTo(sessions, firstPage));
    expect(tab.evaluate).not.toHaveBeenCalled();
    // The listener fires late, and does not send a second override.
    pageHandlers[0]?.(tab);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(context.newCDPSession).toHaveBeenCalledTimes(2);
  });

  it('overrides with the configured user agent', async () => {
    const { browser, context, sessions, makePage } = fakeBrowser();
    const { context: scraperContext } = await newScraperPage(browser, {
      userAgent: CONFIGURED_LINUX_UA,
    });
    const tab = makePage();
    context.newPage.mockResolvedValueOnce(tab);

    await openScraperTab(scraperContext);

    expect(overrideSentTo(sessions, tab)).toEqual(
      expect.objectContaining({
        userAgent: CONFIGURED_LINUX_UA.replace('X11; Linux x86_64', 'Windows NT 10.0; Win64; x64'),
      }),
    );
    expect(tab.evaluate).not.toHaveBeenCalled();
  });

  it('still returns the tab, with a warning, when the override fails', async () => {
    const { browser, context, makePage } = fakeBrowser();
    const { context: scraperContext } = await newScraperPage(browser);
    const tab = makePage();
    context.newPage.mockResolvedValueOnce(tab);
    const failure = new Error('session failed');
    context.newCDPSession.mockRejectedValueOnce(failure);

    await expect(openScraperTab(scraperContext)).resolves.toBe(tab);

    expect(warn).toHaveBeenCalledWith('Failed to set user agent override:', failure);
  });
});

describe('newScraperPage: the first page override failed', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('has no override to reuse, so later pages ask for their own user agent', async () => {
    const { browser, context, newPage, sessions, pageHandlers, makePage } = fakeBrowser();
    newPage.mockRejectedValueOnce(new Error('no probe page'));
    context.newCDPSession.mockRejectedValueOnce(new Error('first session failed'));
    await newScraperPage(browser);
    expect(warn).toHaveBeenCalledTimes(2);

    const popup = makePage();
    pageHandlers[0]?.(popup);
    await vi.waitFor(() => expect(sessions.has(popup)).toBe(true));

    expect(popup.evaluate).toHaveBeenCalledTimes(1);
    expect(overrideSentTo(sessions, popup)).toEqual(
      expect.objectContaining({ userAgent: WINDOWS_158_UA, platform: 'Win32' }),
    );
  });

  it('does the same for a tab from openScraperTab', async () => {
    const { browser, context, newPage, sessions, makePage } = fakeBrowser();
    newPage.mockRejectedValueOnce(new Error('no probe page'));
    context.newCDPSession.mockRejectedValueOnce(new Error('first session failed'));
    const { context: scraperContext } = await newScraperPage(browser);
    const tab = makePage();
    context.newPage.mockResolvedValueOnce(tab);

    await openScraperTab(scraperContext);

    expect(tab.evaluate).toHaveBeenCalledTimes(1);
    expect(overrideSentTo(sessions, tab)).toEqual(
      expect.objectContaining({ userAgent: WINDOWS_158_UA }),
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

describe('newScraperPage: the real user agent of the browser', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('is read from a throwaway page, which is closed again', async () => {
    const { browser, newPage, probePage, context } = fakeBrowser();

    await newScraperPage(browser);

    expect(newPage).toHaveBeenCalledTimes(1);
    expect(probePage.evaluate).toHaveBeenCalledTimes(1);
    expect(probePage.close).toHaveBeenCalledTimes(1);
    // Nothing of the probe reaches the scraper's context.
    expect(context.newPage).toHaveBeenCalledTimes(1);
  });

  it('becomes the context user agent, so even a popup\'s first request is not HeadlessChrome', async () => {
    const { browser, newContext } = fakeBrowser();

    await newScraperPage(browser);

    const { userAgent } = newContext.mock.calls[0]?.[0] as { userAgent: string };
    expect(userAgent).toBe(WINDOWS_158_UA);
    expect(userAgent).not.toContain('Headless');
  });

  it('is also what the override is built from, without asking the first page', async () => {
    const { browser, sessions, firstPage } = fakeBrowser();

    await newScraperPage(browser);

    expect(firstPage.evaluate).not.toHaveBeenCalled();
    expect(overrideSentTo(sessions, firstPage)).toEqual(
      expect.objectContaining({
        userAgent: WINDOWS_158_UA,
        userAgentMetadata: expect.objectContaining({ fullVersion: '158.0.7000.1' }),
      }),
    );
  });

  it("keeps a headed browser's user agent as it is", async () => {
    const { browser, newContext } = fakeBrowser({ realUserAgent: WINDOWS_158_UA });

    await newScraperPage(browser);

    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true, userAgent: WINDOWS_158_UA });
  });

  it('is cached per browser: a second page of the same browser does not probe again', async () => {
    const { browser, newPage } = fakeBrowser();

    await newScraperPage(browser);
    await newScraperPage(browser);

    expect(newPage).toHaveBeenCalledTimes(1);
  });

  it('is probed once under concurrent first calls', async () => {
    const { browser, newPage } = fakeBrowser();

    await Promise.all([newScraperPage(browser), newScraperPage(browser), newScraperPage(browser)]);

    expect(newPage).toHaveBeenCalledTimes(1);
  });

  it('is probed for each browser on its own', async () => {
    const first = fakeBrowser();
    const second = fakeBrowser({ realUserAgent: HEADLESS_LINUX_UA.replace('158.0.7000.1', '159.0.1.1'), browserVersion: '159.0.1.1' });

    await newScraperPage(first.browser);
    await newScraperPage(second.browser);

    expect(first.newPage).toHaveBeenCalledTimes(1);
    expect(second.newPage).toHaveBeenCalledTimes(1);
    expect(second.newContext).toHaveBeenCalledWith(
      expect.objectContaining({ userAgent: expect.stringContaining('Chrome/159.0.1.1') }),
    );
  });

  it('is not probed when a user agent is configured', async () => {
    const { browser, newPage } = fakeBrowser();

    await newScraperPage(browser, { userAgent: CONFIGURED_LINUX_UA });

    expect(newPage).not.toHaveBeenCalled();
  });

  it('is not needed from the first page: a failed probe falls back to asking it, and is retried', async () => {
    const { browser, newContext, newPage, firstPage, sessions } = fakeBrowser();
    newPage.mockRejectedValueOnce(new Error('browser busy'));

    await newScraperPage(browser);

    expect(warn).toHaveBeenCalledWith('Failed to read the browser user agent:', expect.any(Error));
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true });
    expect(firstPage.evaluate).toHaveBeenCalledTimes(1);
    expect(overrideSentTo(sessions, firstPage)).toEqual(
      expect.objectContaining({ userAgent: WINDOWS_158_UA }),
    );

    await newScraperPage(browser);

    expect(newPage).toHaveBeenCalledTimes(2);
    expect(newContext).toHaveBeenLastCalledWith({ acceptDownloads: true, userAgent: WINDOWS_158_UA });
  });

  it('closes the throwaway page even when reading from it fails', async () => {
    const { browser, probePage } = fakeBrowser();
    probePage.evaluate.mockRejectedValueOnce(new Error('page crashed'));

    await newScraperPage(browser);

    expect(probePage.close).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('Failed to read the browser user agent:', expect.any(Error));
  });

  it('ignores a failure to close the throwaway page', async () => {
    const { browser, probePage, newContext } = fakeBrowser();
    probePage.close.mockRejectedValueOnce(new Error('already closed'));

    await newScraperPage(browser);

    expect(warn).not.toHaveBeenCalled();
    expect(newContext).toHaveBeenCalledWith({ acceptDownloads: true, userAgent: WINDOWS_158_UA });
  });
});
