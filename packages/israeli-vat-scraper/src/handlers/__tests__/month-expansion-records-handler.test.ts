import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserPrompt } from '../../utils/user-prompt.js';
import { monthExpansionRecordsHandler } from '../month-expansion-records-handler.js';
import { config, createFakePage, logger, type FakePage } from './fake-page.js';

const mocks = vi.hoisted(() => ({
  newPageByMonth: vi.fn(),
  closePageBrowser: vi.fn(),
}));

vi.mock('../../utils/browser-util.js', () => mocks);

const handle = () =>
  new monthExpansionRecordsHandler(config, new UserPrompt(), ['2024'], '#tab', 3, 2).handle(
    logger,
  );

let fake: FakePage;

beforeEach(() => {
  vi.resetAllMocks();
  fake = createFakePage();
  mocks.newPageByMonth.mockResolvedValue(fake.page);
  mocks.closePageBrowser.mockResolvedValue(undefined);
});

describe('monthExpansionRecordsHandler', () => {
  it('returns the records with their details and closes the browser once', async () => {
    const details = { vendor: 'x' };
    fake.locator.evaluate.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]).mockResolvedValue(details);

    const records = await handle();

    expect(records).toEqual([
      { id: 1, details },
      { id: 2, details },
    ]);
    expect(mocks.closePageBrowser).toHaveBeenCalledTimes(1);
    expect(mocks.closePageBrowser).toHaveBeenCalledWith(fake.page);
  });

  it('returns no records and closes the browser once when fetching a record detail fails', async () => {
    fake.locator.evaluate.mockResolvedValueOnce([{ id: 1 }]);
    // tab, records link, then the first record's details button
    fake.locator.click
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('not clickable'));

    await expect(handle()).resolves.toEqual([]);

    expect(mocks.closePageBrowser).toHaveBeenCalledTimes(1);
    expect(mocks.closePageBrowser).toHaveBeenCalledWith(fake.page);
  });

  it('returns no records and closes the browser once when opening the tab fails', async () => {
    fake.locator.click.mockRejectedValue(new Error('not clickable'));

    await expect(handle()).resolves.toEqual([]);

    expect(mocks.closePageBrowser).toHaveBeenCalledTimes(1);
  });
});
