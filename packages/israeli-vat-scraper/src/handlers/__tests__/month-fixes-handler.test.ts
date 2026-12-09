import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserPrompt } from '../../utils/user-prompt.js';
import { MonthFixesHandler } from '../month-fixes-handler.js';
import { config, createFakePage, logger, type FakePage } from './fake-page.js';

const mocks = vi.hoisted(() => ({
  newPageByMonth: vi.fn(),
  closePageBrowser: vi.fn(),
}));

vi.mock('../../utils/browser-util.js', () => mocks);

const handle = () => new MonthFixesHandler(config, new UserPrompt(), ['2024'], 1).handle(logger);

let fake: FakePage;

beforeEach(() => {
  vi.resetAllMocks();
  fake = createFakePage();
  mocks.newPageByMonth.mockResolvedValue(fake.page);
  mocks.closePageBrowser.mockResolvedValue(undefined);
});

describe('MonthFixesHandler', () => {
  it('returns the fixed invoices and closes the browser once', async () => {
    const fixes = [{ invoice: 1 }];
    fake.locator.evaluate.mockResolvedValue(fixes);

    await expect(handle()).resolves.toBe(fixes);

    expect(fake.locator.click).toHaveBeenCalledTimes(1);
    expect(mocks.closePageBrowser).toHaveBeenCalledTimes(1);
    expect(mocks.closePageBrowser).toHaveBeenCalledWith(fake.page);
  });

  it('returns nothing and closes the browser once when the fixes link is missing', async () => {
    fake.locator.waitFor.mockRejectedValue(new Error('Timeout'));

    await expect(handle()).resolves.toBeUndefined();

    expect(fake.locator.click).not.toHaveBeenCalled();
    expect(mocks.closePageBrowser).toHaveBeenCalledTimes(1);
    expect(mocks.closePageBrowser).toHaveBeenCalledWith(fake.page);
  });

  it('returns nothing and closes the browser once when the click fails', async () => {
    fake.locator.click.mockRejectedValue(new Error('not clickable'));

    await expect(handle()).resolves.toBeUndefined();

    expect(mocks.closePageBrowser).toHaveBeenCalledTimes(1);
    expect(mocks.closePageBrowser).toHaveBeenCalledWith(fake.page);
  });

  it('returns nothing and closes the browser once when reading the table fails', async () => {
    fake.locator.evaluate.mockRejectedValue(new Error('evaluation failed'));

    await expect(handle()).resolves.toBeUndefined();

    expect(mocks.closePageBrowser).toHaveBeenCalledTimes(1);
  });
});
