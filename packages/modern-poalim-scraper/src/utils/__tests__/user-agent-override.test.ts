import type { Page } from 'puppeteer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userAgentOverride } from '../user-agent-override.js';

const HEADLESS_LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.7000.1 Safari/537.36';
const WINDOWS_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.7000.1 Safari/537.36';

function fakePage({
  userAgent = HEADLESS_LINUX_UA,
  version = 'HeadlessChrome/158.0.7000.1',
  send = vi.fn(async () => undefined),
  createCDPSession,
}: {
  userAgent?: string;
  version?: string;
  send?: ReturnType<typeof vi.fn>;
  createCDPSession?: ReturnType<typeof vi.fn>;
} = {}) {
  const cdpSession = createCDPSession ?? vi.fn(async () => ({ send, detach: vi.fn() }));
  const page = {
    browser: () => ({ userAgent: async () => userAgent, version: async () => version }),
    createCDPSession: cdpSession,
  };
  return { page: page as unknown as Page, send, createCDPSession: cdpSession };
}

describe('userAgentOverride (Puppeteer)', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('sends the override over a public CDP session, never the private _client', async () => {
    const { page, send, createCDPSession } = fakePage();
    expect('_client' in page).toBe(false);

    await userAgentOverride(page);

    expect(createCDPSession).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      'Network.setUserAgentOverride',
      expect.objectContaining({
        userAgent: WINDOWS_UA,
        platform: 'Win32',
        userAgentMetadata: expect.objectContaining({
          fullVersion: '158.0.7000.1',
          platform: 'Windows',
          platformVersion: '10.0',
          architecture: 'x86',
          model: '',
          mobile: false,
          brands: [
            { brand: 'Chromium', version: '158' },
            { brand: ' Not A;Brand', version: '99' },
            { brand: 'Google Chrome', version: '158' },
          ],
        }),
      }),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it("falls back to the browser's version when the user agent has no Chrome token", async () => {
    const { page, send } = fakePage({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Custom',
      version: 'Chrome/141.0.1.2',
    });

    await userAgentOverride(page);

    expect(send).toHaveBeenCalledWith(
      'Network.setUserAgentOverride',
      expect.objectContaining({
        userAgentMetadata: expect.objectContaining({ fullVersion: '141.0.1.2' }),
      }),
    );
  });

  it('keeps the CDP session attached, since detaching would drop the override', async () => {
    const detach = vi.fn();
    const { page } = fakePage({ createCDPSession: vi.fn(async () => ({ send: vi.fn(), detach })) });

    await userAgentOverride(page);

    expect(detach).not.toHaveBeenCalled();
  });

  it('warns and resolves when sending the override fails', async () => {
    const failure = new Error('protocol error');
    const { page } = fakePage({ send: vi.fn(async () => Promise.reject(failure)) });

    await expect(userAgentOverride(page)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('Failed to set user agent override:', failure);
  });

  it('warns and resolves when the CDP session cannot be created', async () => {
    const failure = new Error('target closed');
    const { page } = fakePage({ createCDPSession: vi.fn(async () => Promise.reject(failure)) });

    await expect(userAgentOverride(page)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('Failed to set user agent override:', failure);
  });

  it('warns and resolves when the browser user agent cannot be read', async () => {
    const failure = new Error('browser gone');
    const page = {
      browser: () => ({
        userAgent: async () => Promise.reject(failure),
        version: async () => '1.0',
      }),
      createCDPSession: vi.fn(),
    } as unknown as Page;

    await expect(userAgentOverride(page)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('Failed to set user agent override:', failure);
    expect(page.createCDPSession).not.toHaveBeenCalled();
  });
});
