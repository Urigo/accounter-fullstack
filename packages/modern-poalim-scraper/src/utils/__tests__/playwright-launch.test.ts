import { beforeEach, describe, expect, it, vi } from 'vitest';

const { launch } = vi.hoisted(() => ({ launch: vi.fn() }));
vi.mock('playwright', () => ({ chromium: { launch } }));

import { launchScraperBrowser, scraperLaunchOptions } from '../playwright-browser.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('scraperLaunchOptions', () => {
  it('runs the full Chromium build headless, with only the AutomationControlled switch', () => {
    expect(scraperLaunchOptions()).toEqual({
      channel: 'chromium',
      headless: true,
      args: ['--disable-blink-features=AutomationControlled'],
    });
  });

  it('runs headed when asked to', () => {
    expect(scraperLaunchOptions({ headless: false })).toMatchObject({
      channel: 'chromium',
      headless: false,
    });
  });

  it('never sets --user-agent: the user agent goes through newScraperPage', () => {
    const { args } = scraperLaunchOptions();
    expect(args?.some(arg => arg.startsWith('--user-agent'))).toBe(false);
  });
});

describe('launchScraperBrowser', () => {
  it('launches Chromium with those options and returns the browser', async () => {
    const browser = { close: vi.fn() };
    launch.mockResolvedValue(browser);

    await expect(launchScraperBrowser({ headless: false })).resolves.toBe(browser);

    expect(launch).toHaveBeenCalledWith(scraperLaunchOptions({ headless: false }));
  });
});
