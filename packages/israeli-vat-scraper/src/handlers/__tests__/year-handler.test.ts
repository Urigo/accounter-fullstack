import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserPrompt } from '../../utils/user-prompt.js';
import { YearHandler } from '../year-handler.js';
import { config, createFakePage, logger, type FakePage } from './fake-page.js';

const mocks = vi.hoisted(() => ({
  newPageByYear: vi.fn(),
  closePageBrowser: vi.fn(),
}));

vi.mock('../../utils/browser-util.js', () => mocks);

let fake: FakePage;
let prompt: UserPrompt;

beforeEach(() => {
  vi.resetAllMocks();
  fake = createFakePage();
  prompt = new UserPrompt();
  mocks.newPageByYear.mockResolvedValue(fake.page);
  mocks.closePageBrowser.mockResolvedValue(undefined);
});

describe('YearHandler', () => {
  it('reports no data and closes the browser when the year has no reports', async () => {
    fake.locator.evaluate.mockResolvedValue([]);

    await expect(new YearHandler(config, prompt, ['2024']).handle(logger)).resolves.toEqual([]);

    expect(fake.locator.evaluate).toHaveBeenCalledTimes(1);
    expect(mocks.closePageBrowser).toHaveBeenCalledWith(fake.page);
  });

  it('fails at once, without evaluating, when the reports table is missing', async () => {
    fake.locator.count.mockResolvedValue(0);

    await expect(new YearHandler(config, prompt, ['2024']).handle(logger)).resolves.toEqual([]);

    expect(fake.locator.evaluate).not.toHaveBeenCalled();
    expect(mocks.closePageBrowser).toHaveBeenCalledWith(fake.page);
    prompt.printErrors(logger);
    expect(logger.error).toHaveBeenCalledWith([
      expect.stringContaining('Reports table #dgDuchot not found'),
    ]);
  });
});
