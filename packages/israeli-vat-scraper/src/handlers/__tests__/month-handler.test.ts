import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportCommon } from '../../utils/types.js';
import { UserPrompt } from '../../utils/user-prompt.js';
import { MonthHandler } from '../month-handler.js';
import { config, createFakePage, logger, type FakePage } from './fake-page.js';

const mocks = vi.hoisted(() => ({
  newPageByYear: vi.fn(),
  newPageByMonth: vi.fn(),
  closePageBrowser: vi.fn(),
}));

vi.mock('../../utils/browser-util.js', () => mocks);

const report = { reportMonth: '01/2024' } as ReportCommon;

const handle = () => new MonthHandler(config, new UserPrompt(), ['2024'], report, 0).handle(logger);

let fakes: FakePage[];

/** Every browser the handler opens is a new fake page, so each one can be checked on its own. */
const openFakePage = () => {
  const fake = createFakePage();
  fakes.push(fake);
  return Promise.resolve(fake.page);
};

const closesOf = (page: unknown) =>
  mocks.closePageBrowser.mock.calls.filter(([closed]) => closed === page).length;

beforeEach(() => {
  vi.resetAllMocks();
  fakes = [];
  mocks.newPageByYear.mockImplementation(openFakePage);
  mocks.newPageByMonth.mockImplementation(openFakePage);
  mocks.closePageBrowser.mockResolvedValue(undefined);
});

describe('MonthHandler', () => {
  it('returns the report and closes every browser it opened exactly once', async () => {
    const result = await handle();

    expect(result).toBe(report);
    // details, title, inputs, sales and fixes each run in a browser of their own
    expect(fakes).toHaveLength(5);
    for (const { page } of fakes) {
      expect(closesOf(page)).toBe(1);
    }
  });

  it('fails the report and still closes every browser exactly once when clicks fail', async () => {
    mocks.newPageByYear.mockImplementation(() => {
      const fake = createFakePage();
      fake.locator.click.mockRejectedValue(new Error('not clickable'));
      fakes.push(fake);
      return Promise.resolve(fake.page);
    });
    mocks.newPageByMonth.mockImplementation(() => {
      const fake = createFakePage();
      fake.locator.click.mockRejectedValue(new Error('not clickable'));
      fakes.push(fake);
      return Promise.resolve(fake.page);
    });

    await expect(handle()).resolves.toBeUndefined();

    expect(fakes).toHaveLength(5);
    for (const { page } of fakes) {
      expect(closesOf(page)).toBe(1);
    }
  });
});
