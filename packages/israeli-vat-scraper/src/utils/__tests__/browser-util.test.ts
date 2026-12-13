import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closePageBrowser,
  navigateHomeToYear,
  newHomePage,
  newPageByMonth,
  newPageByYear,
} from '../browser-util.js';
import type { Logger } from '../types.js';

const mocks = vi.hoisted(() => ({
  page: { context: vi.fn(), goto: vi.fn() },
  context: { newPage: vi.fn(), browser: vi.fn() },
  browser: { newContext: vi.fn(), close: vi.fn() },
  launch: vi.fn(),
  login: vi.fn(),
  waitForSelectorPlus: vi.fn(),
  waitAndClick: vi.fn(),
  selectOption: vi.fn(),
}));

vi.mock('playwright', () => ({ chromium: { launch: mocks.launch } }));
vi.mock('../../handlers/login-handler.js', () => ({ login: mocks.login }));
vi.mock('../page-util.js', () => ({
  waitForSelectorPlus: mocks.waitForSelectorPlus,
  waitAndClick: mocks.waitAndClick,
}));

const logger = { log: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as Logger;
const asPage = () => mocks.page as never;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.launch.mockResolvedValue(mocks.browser);
  mocks.browser.newContext.mockResolvedValue(mocks.context);
  mocks.browser.close.mockResolvedValue(undefined);
  mocks.context.newPage.mockResolvedValue(mocks.page);
  mocks.context.browser.mockReturnValue(mocks.browser);
  mocks.page.context.mockReturnValue(mocks.context);
  mocks.page.goto.mockResolvedValue(null);
  mocks.login.mockResolvedValue(undefined);
  mocks.waitAndClick.mockResolvedValue(undefined);
  mocks.selectOption.mockResolvedValue(['2024']);
  mocks.waitForSelectorPlus.mockResolvedValue({ selectOption: mocks.selectOption });
});

describe('newHomePage', () => {
  it('launches a headless browser when showBrowser is false', async () => {
    await newHomePage(false, logger);

    expect(mocks.launch).toHaveBeenCalledWith({ headless: true });
  });

  it('launches a headed browser when showBrowser is true', async () => {
    await newHomePage(true, logger);

    expect(mocks.launch).toHaveBeenCalledWith({ headless: false });
  });

  it('sets the user agent and the viewport on the browser context', async () => {
    await newHomePage(false, logger);

    expect(mocks.browser.newContext).toHaveBeenCalledWith({
      userAgent: expect.stringContaining('Chrome/68.0.3419.0'),
      viewport: { width: 800, height: 600 },
    });
  });

  it('logs in, then navigates to the reports page, and returns the page', async () => {
    const page = await newHomePage(false, logger);

    expect(page).toBe(mocks.page);
    expect(mocks.login).toHaveBeenCalledWith(mocks.page, logger);
    expect(mocks.page.goto).toHaveBeenCalledWith(
      'https://www.misim.gov.il/emdvhmfrt/wViewDuchot.aspx',
      { waitUntil: 'load' },
    );
    expect(mocks.login.mock.invocationCallOrder[0]!).toBeLessThan(
      mocks.page.goto.mock.invocationCallOrder[0]!,
    );
  });

  it('wraps a launch failure with the newHomePage prefix', async () => {
    mocks.launch.mockRejectedValue(new Error('no chromium'));

    await expect(newHomePage(false, logger)).rejects.toThrow('newHomePage - no chromium');
  });

  it('wraps a login failure with the newHomePage prefix and closes the browser', async () => {
    mocks.login.mockRejectedValue(new Error('login - bad credentials'));

    await expect(newHomePage(false, logger)).rejects.toThrow(
      'newHomePage - login - bad credentials',
    );
    expect(mocks.browser.close).toHaveBeenCalledTimes(1);
  });
});

describe('navigateHomeToYear', () => {
  it('waits for the year select and selects the year by value', async () => {
    await navigateHomeToYear(asPage(), '2024', logger);

    expect(mocks.waitForSelectorPlus).toHaveBeenCalledWith(
      mocks.page,
      '#ContentUsersPage_DdlTkufa',
      logger,
    );
    expect(mocks.selectOption).toHaveBeenCalledWith({ value: '2024' });
  });

  it('wraps failures with the navigateHomeToYear prefix', async () => {
    mocks.selectOption.mockRejectedValue(new Error('boom'));

    await expect(navigateHomeToYear(asPage(), '2024', logger)).rejects.toThrow(
      'navigateHomeToYear - boom',
    );
  });
});

describe('newPageByYear', () => {
  it('returns the home page after selecting the year', async () => {
    const page = await newPageByYear(false, '2024', logger);

    expect(page).toBe(mocks.page);
    expect(mocks.selectOption).toHaveBeenCalledWith({ value: '2024' });
    expect(mocks.browser.close).not.toHaveBeenCalled();
  });

  it('wraps year navigation failures and closes the browser', async () => {
    mocks.selectOption.mockRejectedValue(new Error('boom'));

    await expect(newPageByYear(false, '2024', logger)).rejects.toThrow(
      'newPageByYear - navigateHomeToYear - boom',
    );
    expect(mocks.browser.close).toHaveBeenCalledTimes(1);
  });

  it('wraps home page failures with the newPageByYear prefix', async () => {
    mocks.launch.mockRejectedValue(new Error('no chromium'));

    await expect(newPageByYear(false, '2024', logger)).rejects.toThrow(
      'newPageByYear - newHomePage - no chromium',
    );
  });
});

describe('newPageByMonth', () => {
  it('clicks the month link whose row follows the header row', async () => {
    const page = await newPageByMonth(false, '2024', 3, logger);

    expect(page).toBe(mocks.page);
    expect(mocks.waitAndClick).toHaveBeenCalledWith(
      mocks.page,
      '#dgDuchot > tbody > tr:nth-child(5) > td:nth-child(1) > a',
      logger,
    );
  });

  it('wraps month navigation failures and closes the browser', async () => {
    mocks.waitAndClick.mockRejectedValue(new Error('boom'));

    await expect(newPageByMonth(false, '2024', 0, logger)).rejects.toThrow(
      'newPageByMonth - navigateYearToMonth - boom',
    );
    expect(mocks.browser.close).toHaveBeenCalledTimes(1);
  });
});

describe('closePageBrowser', () => {
  it('closes the browser that owns the page', async () => {
    await closePageBrowser(asPage());

    expect(mocks.browser.close).toHaveBeenCalledTimes(1);
  });

  it('ignores a missing page', async () => {
    await expect(closePageBrowser(null)).resolves.toBeUndefined();
    await expect(closePageBrowser(undefined)).resolves.toBeUndefined();
  });

  it('does not throw when closing fails', async () => {
    mocks.browser.close.mockRejectedValue(new Error('already closed'));

    await expect(closePageBrowser(asPage())).resolves.toBeUndefined();
  });
});
