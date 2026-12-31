import type { Page } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCreditCardTransactions } from '../otsar-hahayal/credit-card-transactions.js';
import { getCreditCards } from '../otsar-hahayal/credit-cards.js';
import { getIlsTransactions } from '../otsar-hahayal/ils-transactions.js';

vi.mock('../../utils/sleep.js', () => ({ sleep: async () => undefined }));

/** A fake page that runs the in-page function here, against a stubbed `fetch`. */
const page = {
  goto: async () => null,
  evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
} as unknown as Page;

function stubFetch(status: number, text: string) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    status,
    text: async () => text,
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const API = 'https://online.bankotsar.co.il/appsng';
const headers = { 'x-session': 'token' };
// What scraper-app runs with: the responses are not validated.
const options = { validateSchema: false };

const requests = [
  {
    name: 'ILS transactions',
    call: () =>
      getIlsTransactions(page, headers, options, { accountNumber: 123_456, branch: '001' }),
    request: 'POST',
    path: '/bff-balancetransactions/api/v1/transactions/list',
    body: { accountType: 409, transactions: [] },
  },
  {
    name: 'credit cards',
    call: () => getCreditCards(page, options, headers),
    request: 'GET',
    path: '/bff-portal-creditcards/api/v1/CreditCards',
    body: { cards: [] },
  },
  {
    name: 'credit card transactions',
    call: () =>
      getCreditCardTransactions(
        page,
        headers,
        options,
        { resourceId: 'card', cardType: 1, debitDay: 2 },
        '2026-01-01',
      ),
    request: 'POST',
    path: '/bff-portal-creditcards/api/v1/creditCardTransactions',
    body: { localDeals: { deals: [] } },
  },
];

describe.each(requests)('otsar hahayal: $name', ({ call, request, path, body }) => {
  it('returns the response as the bank sent it', async () => {
    const fetchMock = stubFetch(200, JSON.stringify(body));

    await expect(call()).resolves.toMatchObject({ data: body, isValid: null });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${API}${path}`);
    expect(init).toMatchObject({ method: request, headers });
  });

  it('rejects a JSON error body with a failed status, instead of reading it as no data', async () => {
    stubFetch(429, JSON.stringify({ message: 'Too many requests' }));

    await expect(call()).rejects.toThrow(`${request} /appsng${path} failed with status 429`);
  });

  it('rejects a web page and an empty response', async () => {
    stubFetch(200, '<html></html>');
    await expect(call()).rejects.toThrow('the session may have expired');

    stubFetch(204, '');
    await expect(call()).rejects.toThrow('answered with something that is not JSON (status 204)');
  });
});
