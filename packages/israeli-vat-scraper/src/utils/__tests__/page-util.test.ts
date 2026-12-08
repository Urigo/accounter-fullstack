import { errors } from 'playwright';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitAndClick, waitForSelectorPlus } from '../page-util.js';
import type { Logger } from '../types.js';

const locator = { waitFor: vi.fn(), click: vi.fn() };
const allMatches = { first: vi.fn() };
const page = { locator: vi.fn(), reload: vi.fn() };
const timeout = () => new errors.TimeoutError('Timeout 30000ms exceeded');
const logger = { log: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as Logger;

const asPage = () => page as never;

beforeEach(() => {
  vi.resetAllMocks();
  page.locator.mockReturnValue(allMatches);
  allMatches.first.mockReturnValue(locator);
  page.reload.mockResolvedValue(null);
  locator.waitFor.mockResolvedValue(undefined);
  locator.click.mockResolvedValue(undefined);
});

describe('waitForSelectorPlus', () => {
  it('returns a locator once the selector is attached, without reloading', async () => {
    const result = await waitForSelectorPlus(asPage(), '#foo', logger);

    expect(result).toBe(locator);
    expect(page.locator).toHaveBeenCalledWith('#foo');
    expect(locator.waitFor).toHaveBeenCalledWith({ state: 'attached' });
    expect(page.reload).not.toHaveBeenCalled();
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it('resolves to the first match, so a selector matching several elements is not an error', async () => {
    const result = await waitForSelectorPlus(asPage(), 'tr > td', logger);

    expect(page.locator).toHaveBeenCalledWith('tr > td');
    expect(allMatches.first).toHaveBeenCalledTimes(1);
    expect(result).toBe(locator);
  });

  it('reloads the page once and waits again when the first wait times out', async () => {
    locator.waitFor.mockRejectedValueOnce(timeout());

    const result = await waitForSelectorPlus(asPage(), '#foo', logger);

    expect(result).toBe(locator);
    expect(logger.debug).toHaveBeenCalledWith('Activating safety net for selector #foo');
    expect(page.reload).toHaveBeenCalledWith({ waitUntil: 'networkidle' });
    expect(locator.waitFor).toHaveBeenCalledTimes(2);
  });

  it('rethrows errors other than a timeout without reloading', async () => {
    locator.waitFor.mockRejectedValue(new Error('Target page, context or browser has been closed'));

    await expect(waitForSelectorPlus(asPage(), '#foo', logger)).rejects.toThrow(
      'Target page, context or browser has been closed',
    );
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('rejects when the selector is still missing after the reload', async () => {
    locator.waitFor.mockRejectedValue(timeout());

    await expect(waitForSelectorPlus(asPage(), '#foo', logger)).rejects.toThrow(
      'Timeout 30000ms exceeded',
    );
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('rejects when the reload itself fails', async () => {
    locator.waitFor.mockRejectedValue(timeout());
    page.reload.mockRejectedValue(new Error('net::ERR_FAILED'));

    await expect(waitForSelectorPlus(asPage(), '#foo', logger)).rejects.toThrow('net::ERR_FAILED');
  });
});

describe('waitAndClick', () => {
  it('waits for the selector and then clicks it', async () => {
    await waitAndClick(asPage(), '#btn', logger);

    expect(page.locator).toHaveBeenCalledWith('#btn');
    expect(locator.waitFor).toHaveBeenCalledWith({ state: 'attached' });
    expect(locator.click).toHaveBeenCalledTimes(1);
    expect(locator.waitFor.mock.invocationCallOrder[0]!).toBeLessThan(
      locator.click.mock.invocationCallOrder[0]!,
    );
  });

  it('propagates the error when the element never appears, without clicking', async () => {
    locator.waitFor.mockRejectedValue(timeout());

    await expect(waitAndClick(asPage(), '#btn', logger)).rejects.toThrow(
      'Timeout 30000ms exceeded',
    );
    expect(locator.click).not.toHaveBeenCalled();
  });

  it('propagates click failures', async () => {
    locator.click.mockRejectedValue(new Error('element is not enabled'));

    await expect(waitAndClick(asPage(), '#btn', logger)).rejects.toThrow('element is not enabled');
  });
});
