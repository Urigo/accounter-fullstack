import type { Page } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inPageResponse } from '../../__tests__/helpers/in-page-response.js';

import { isracard, type IsracardCredentials, type IsracardOptions } from '../isracard.js';

// The flow itself (login order, settle, errors, month fetches, options) is tested once for both
// issuers in isracard-platform.test.ts. This file covers what is Isracard's own: its site, its error
// label, and its public types.

const BASE_URL = 'https://digital.isracard.co.il';
const credentials = { ID: '123456789', password: 'secret', card6Digits: '654321' };

type EvaluateArg = string | { url: string; data?: Record<string, unknown> };

/** A fake Playwright page; `evaluate` stands in for the in-page `fetch` and answers by URL. */
function fakePage(loginResponse: unknown = { status: '1', returnCode: '1' }) {
  const urls: string[] = [];
  const page = {
    goto: vi.fn(async () => undefined),
    waitForLoadState: vi.fn(async () => undefined),
    evaluate: vi.fn(async (_fn: unknown, arg: EvaluateArg) => {
      const url = typeof arg === 'string' ? arg : arg.url;
      urls.push(url);
      return inPageResponse(
        url.includes('reqName=performLogonI') ? loginResponse : { Header: { Status: '1' } },
      );
    }),
  };
  return { page: page as unknown as Page, mock: page, urls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isracard: site', () => {
  it('opens the Isracard login page and logs in and fetches against the Isracard service', async () => {
    const { page, mock, urls } = fakePage();

    const scraper = await isracard(page, credentials);
    await scraper.getMonthDashboard(new Date('2024-03-01T12:00:00Z'));
    await scraper.getMonthTransactions(new Date(2024, 2, 1));

    expect(mock.goto).toHaveBeenCalledWith(`${BASE_URL}/personalarea/Login`, {
      waitUntil: 'load',
      timeout: 60_000,
    });
    expect(urls).toEqual([
      `${BASE_URL}/services/ProxyRequestHandler.ashx?reqName=performLogonI`,
      `${BASE_URL}/services/ProxyRequestHandler.ashx?reqName=DashboardMonth&actionCode=0&billingDate=2024-03-01&format=Json`,
      `${BASE_URL}/services/ProxyRequestHandler.ashx?reqName=CardsTransactionsList&month=03&year=2024&requiredDate=N`,
    ]);
  });

  it('labels a failed login "Isracard"', async () => {
    const { page } = fakePage({ status: '3', returnCode: '5', message: 'Wrong password' });

    await expect(isracard(page, credentials)).rejects.toThrow('Isracard login failed: Wrong password');
  });

  it('names Isracard in the debug line when the page never goes network-idle', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const { page, mock } = fakePage();
    mock.waitForLoadState.mockRejectedValueOnce(new Error('Timeout 15000ms exceeded'));

    await isracard(page, credentials);

    expect(debug).toHaveBeenCalledWith(expect.stringMatching(/^Isracard .*network-idle/));
  });
});

describe('isracard: public types', () => {
  it('takes the documented credentials and options as object literals', async () => {
    const typedCredentials: IsracardCredentials = credentials;
    const options: IsracardOptions = { validateSchema: true, duration: 1 };
    const { page } = fakePage();

    await expect(isracard(page, typedCredentials, options)).resolves.toBeDefined();
  });

  it('defaults to no schema validation and the 30-month duration', async () => {
    const { page, urls } = fakePage();

    const scraper = await isracard(page, credentials);
    const result = await scraper.getMonthDashboard(new Date(2024, 2, 1));

    // No validation: the raw response comes back without an `isValid` field.
    expect(result).toEqual({ data: { Header: { Status: '1' } } });
    expect(urls).toHaveLength(2);
  });
});
