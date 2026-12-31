import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failedAnswer, inPageResponse, webPageAnswer } from '../../__tests__/helpers/in-page-response.js';
import { abroadTxn, isracardMonth, israelTxn } from '../../__tests__/helpers/isracard-month.js';

import { amex } from '../amex.js';
import { isracard } from '../isracard.js';

const credentials = { ID: '123456789', password: 'secret', card6Digits: '654321' };

type EvaluateArg = string | { url: string; data?: Record<string, unknown> };

// Isracard and Amex share their logic (isracard-platform.ts), so one suite runs against both. What
// is specific to each (site, label, default types) is in isracard.test.ts and amex.test.ts.
const issuers = [
  { name: 'Isracard', scrape: isracard, baseUrl: 'https://digital.isracard.co.il' },
  { name: 'Amex', scrape: amex, baseUrl: 'https://he.americanexpress.co.il' },
];

/**
 * A fake Playwright page. `evaluate` stands in for the in-page `fetch` and answers by URL, so the
 * order of the calls can be checked without a browser or a network.
 */
function fakePage({
  loginResponse = { status: '1', returnCode: '1', message: null, clbMessage: null } as unknown,
  dataResponse = { Header: { Status: '1' } } as unknown,
  idle = Promise.resolve(),
} = {}) {
  const calls: string[] = [];
  const page = {
    goto: vi.fn(async (url: string) => void calls.push(`goto ${url}`)),
    waitForLoadState: vi.fn(async () => {
      calls.push('waitForLoadState');
      await idle;
    }),
    evaluate: vi.fn(async (_fn: unknown, arg: EvaluateArg) => {
      const url = typeof arg === 'string' ? arg : arg.url;
      const request = url.match(/reqName=(\w+)/)?.[1];
      calls.push(`fetch ${request}`);
      return inPageResponse(request === 'performLogonI' ? loginResponse : dataResponse);
    }),
  };
  return { page: page as unknown as Page, mock: page, calls };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(issuers)('$name platform flow', ({ name, scrape, baseUrl }) => {
  const SERVICE = `${baseUrl}/services/ProxyRequestHandler.ashx`;

  describe('login flow', () => {
    it('opens the login page, lets it settle, then logs in through the page, in that order', async () => {
      const { page, mock, calls } = fakePage();

      await scrape(page, credentials);

      expect(calls).toEqual([
        `goto ${baseUrl}/personalarea/Login`,
        'waitForLoadState',
        'fetch performLogonI',
      ]);
      expect(mock.goto).toHaveBeenCalledWith(`${baseUrl}/personalarea/Login`, {
        waitUntil: 'load',
        timeout: 60_000,
      });
      expect(mock.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: 5000 });
    });

    it('posts the credentials as the single evaluate argument', async () => {
      const { page, mock } = fakePage();

      await scrape(page, credentials);

      expect(mock.evaluate).toHaveBeenCalledTimes(1);
      const args = mock.evaluate.mock.calls[0]!;
      expect(args).toHaveLength(2);
      expect(args[1]).toMatchObject({
        url: `${SERVICE}?reqName=performLogonI`,
        data: {
          MisparZihuy: '123456789',
          Sisma: 'secret',
          cardSuffix: '654321',
          countryCode: '212',
          idType: '1',
        },
      });
    });

    it('logs one debug line, and carries on, when the page never goes network-idle', async () => {
      const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
      const { page, mock } = fakePage();
      mock.waitForLoadState.mockRejectedValueOnce(new Error('Timeout 5000ms exceeded'));

      await expect(scrape(page, credentials)).resolves.toBeDefined();

      expect(mock.evaluate).toHaveBeenCalledTimes(1);
      expect(debug).toHaveBeenCalledTimes(1);
      expect(debug).toHaveBeenCalledWith(expect.stringContaining('network-idle'));
    });

    it('logs nothing when the page settles', async () => {
      const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
      const { page } = fakePage();

      await scrape(page, credentials);

      expect(debug).not.toHaveBeenCalled();
    });

    it('lets a navigation failure through, before any login call', async () => {
      const { page, mock } = fakePage();
      mock.goto.mockRejectedValueOnce(new Error('net::ERR_CONNECTION_RESET'));

      await expect(scrape(page, credentials)).rejects.toThrow('net::ERR_CONNECTION_RESET');
      expect(mock.evaluate).not.toHaveBeenCalled();
    });
  });

  describe('login errors', () => {
    it('wraps the bank message', async () => {
      const { page } = fakePage({
        loginResponse: { status: '3', returnCode: '5', message: ' Wrong password ', clbMessage: null },
      });

      await expect(scrape(page, credentials)).rejects.toThrow(
        `${name} login failed: Wrong password`,
      );
    });

    it('falls back to clbMessage, then to the status codes', async () => {
      const withClb = fakePage({
        loginResponse: { status: '3', returnCode: '5', message: null, clbMessage: 'Blocked' },
      });
      await expect(scrape(withClb.page, credentials)).rejects.toThrow(`${name} login failed: Blocked`);

      const bare = fakePage({
        loginResponse: { status: '3', returnCode: '5', message: ' ', clbMessage: null },
      });
      await expect(scrape(bare.page, credentials)).rejects.toThrow(
        `${name} login failed: status: 3, returnCode: 5`,
      );
    });

    it('gives the bank message of a refusal sent with a failed status too', async () => {
      const { page } = fakePage({
        loginResponse: failedAnswer(401, {
          status: '3',
          returnCode: '5',
          message: 'Wrong password',
          clbMessage: null,
        }),
      });

      await expect(scrape(page, credentials)).rejects.toThrow(
        `${name} login failed: Wrong password`,
      );
    });

    it('treats a no-content login response as a failure', async () => {
      const { page } = fakePage({ loginResponse: null });

      await expect(scrape(page, credentials)).rejects.toThrow(
        `${name} login failed: status: undefined, returnCode: undefined`,
      );
    });
  });

  describe('data calls', () => {
    it('fetches a month dashboard through the page after login', async () => {
      const { page, mock, calls } = fakePage();
      const scraper = await scrape(page, credentials);

      const result = await scraper.getMonthDashboard(new Date('2024-03-01T12:00:00Z'));

      expect(calls.slice(-2)).toEqual(['fetch performLogonI', 'fetch DashboardMonth']);
      expect(mock.evaluate.mock.calls.at(-1)![1]).toBe(
        `${SERVICE}?reqName=DashboardMonth&actionCode=0&billingDate=2024-03-01&format=Json`,
      );
      expect(result).toEqual({ data: { Header: { Status: '1' } } });
    });

    it('fetches month transactions with the month and year in the URL', async () => {
      const { page, mock } = fakePage();
      const scraper = await scrape(page, credentials);

      const result = await scraper.getMonthTransactions(new Date(2024, 2, 1));

      expect(mock.evaluate.mock.calls.at(-1)![1]).toBe(
        `${SERVICE}?reqName=CardsTransactionsList&month=03&year=2024&requiredDate=N`,
      );
      expect(result).toEqual({ data: { Header: { Status: '1' } }, isValid: null });
    });

    it('fetches one dashboard and one transactions call per month in the duration', async () => {
      const { page, calls } = fakePage();
      const scraper = await scrape(page, credentials, { validateSchema: false, duration: 2 });

      await scraper.getDashboards();
      await scraper.getTransactions();

      // A duration of 2 covers the current month and the two before it.
      expect(calls.filter(call => call === 'fetch DashboardMonth')).toHaveLength(3);
      expect(calls.filter(call => call === 'fetch CardsTransactionsList')).toHaveLength(3);
      expect(calls.filter(call => call === 'fetch performLogonI')).toHaveLength(1);
    });

    it('reports schema validity when validateSchema is on', async () => {
      const { page } = fakePage({ dataResponse: { not: 'a transactions list' } });
      const scraper = await scrape(page, credentials, { validateSchema: true });

      const transactions = await scraper.getMonthTransactions(new Date(2024, 2, 1));
      const dashboard = await scraper.getMonthDashboard(new Date(2024, 2, 1));

      expect(transactions.isValid).toBe(false);
      expect(transactions.data).toBeNull();
      expect(transactions.errors?.length).toBeGreaterThan(0);
      expect(dashboard.isValid).toBe(false);
    });

    it('checks a month card by card when validateSchema is on', async () => {
      const { page } = fakePage({
        dataResponse: isracardMonth([
          { israel: [israelTxn()] },
          { abroad: [abroadTxn({ currencyId: 'GBP' })] },
        ]),
      });
      const scraper = await scrape(page, credentials, { validateSchema: true });

      const month = await scraper.getMonthTransactions(new Date(2024, 0, 1));

      expect(month.isValid).toBe(false);
      expect(month.data?.Header.Status).toBe('1');
      expect(month.unreadCards).toEqual([
        { index: 1, errors: [expect.stringContaining('currencyId')] },
      ]);
    });

    it('says with which status the bank refused a month', async () => {
      const { page } = fakePage({ dataResponse: failedAnswer(429, 'Too Many Requests') });
      const scraper = await scrape(page, credentials);

      await expect(scraper.getMonthTransactions(new Date(2024, 2, 1))).rejects.toMatchObject({
        status: 429,
      });
    });

    it('rejects a month the bank answers with a failed status or a web page', async () => {
      const month = new Date(2024, 2, 1);

      const failed = fakePage({ dataResponse: failedAnswer(500, { Header: { Status: '1' } }) });
      const failedScraper = await scrape(failed.page, credentials);
      await expect(failedScraper.getMonthTransactions(month)).rejects.toThrow(
        'GET /services/ProxyRequestHandler.ashx failed with status 500',
      );

      const expired = fakePage({ dataResponse: webPageAnswer() });
      const expiredScraper = await scrape(expired.page, credentials);
      await expect(expiredScraper.getMonthTransactions(month)).rejects.toThrow(
        'the session may have expired',
      );
    });

    it('lets a failing in-page fetch reject the data call', async () => {
      const { page, mock } = fakePage();
      const scraper = await scrape(page, credentials);
      mock.evaluate.mockRejectedValueOnce(new Error('Failed to fetch'));

      await expect(scraper.getMonthTransactions(new Date(2024, 2, 1))).rejects.toThrow(
        'Failed to fetch',
      );
    });
  });
});
