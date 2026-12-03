import { vi, type Mock } from 'vitest';
import type { Config, Logger } from '../../utils/types.js';

export const logger = {
  log: vi.fn(),
  debug: vi.fn(),
  error: vi.fn(),
  clear: vi.fn(),
} as unknown as Logger;

export const config = { visibleBrowser: false, expandData: true } as Config;

export interface FakePage {
  page: { locator: Mock; reload: Mock; goto: Mock };
  locator: { first: Mock; waitFor: Mock; click: Mock; fill: Mock; evaluate: Mock; count: Mock };
}

/**
 * A stand-in for a Playwright `Page` in which every selector resolves to the same locator, so a
 * test can make "the next click" or "the next evaluate" succeed or fail without a browser.
 */
export const createFakePage = (): FakePage => {
  const locator = {
    first: vi.fn(),
    waitFor: vi.fn().mockResolvedValue(undefined),
    click: vi.fn().mockResolvedValue(undefined),
    fill: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn().mockResolvedValue({}),
    count: vi.fn().mockResolvedValue(1),
  };
  locator.first.mockReturnValue(locator);
  const page = {
    locator: vi.fn().mockReturnValue(locator),
    reload: vi.fn().mockResolvedValue(null),
    goto: vi.fn().mockResolvedValue(null),
  };
  return { page, locator };
};
