import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EodhdAuthError,
  EodhdClient,
  EodhdQuotaError,
  parseEodhdEodPrices,
  parseEodhdListings,
} from '../eodhd-client.js';

const TOKEN = 'test-token-not-real';

function clientWith(response: () => Response) {
  const fetchMock = vi.fn(async (_url: URL | string) => response());
  vi.stubGlobal('fetch', fetchMock);
  return { client: new EodhdClient({ eodhd: { apiToken: TOKEN } } as never), fetchMock };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parsers', () => {
  it('reads search results as listings', () => {
    expect(
      parseEodhdListings([
        {
          Code: 'SPXS',
          Exchange: 'LSE',
          Name: 'Invesco S&P 500 UCITS ETF',
          Type: 'ETF',
          Currency: 'USD',
          ISIN: 'IE00B3YCGJ38',
          isPrimary: true,
          previousClose: 15,
        },
      ]),
    ).toEqual([
      {
        symbol: 'SPXS.LSE',
        code: 'SPXS',
        exchange: 'LSE',
        name: 'Invesco S&P 500 UCITS ETF',
        type: 'ETF',
        currency: 'USD',
        isin: 'IE00B3YCGJ38',
        isPrimary: true,
      },
    ]);
  });

  it('reads closes, dropping a row without a usable close', () => {
    expect(
      parseEodhdEodPrices([
        { date: '2025-12-31', open: 1, close: 144.1599, adjusted_close: 47.7122, volume: 10 },
        { date: '2026-01-02', close: 0, adjusted_close: 0, volume: 0 },
      ]),
    ).toEqual([{ date: '2025-12-31', close: 144.1599, adjustedClose: 47.7122, volume: 10 }]);
  });

  it('refuses a malformed payload', () => {
    expect(() => parseEodhdEodPrices([{ date: '31/12/2025', close: 1 }])).toThrow();
  });
});

describe('EodhdClient', () => {
  it('is not configured without a token', async () => {
    const client = new EodhdClient({ eodhd: { apiToken: undefined } } as never);
    expect(client.isConfigured).toBe(false);
    await expect(client.searchByIsin('US0231351067')).rejects.toBeInstanceOf(EodhdAuthError);
  });

  it('asks for a date range of closes', async () => {
    const { client, fetchMock } = clientWith(() =>
      json([{ date: '2026-06-30', close: 686.81, adjusted_close: 685.04, volume: 1 }]),
    );
    const prices = await client.getEndOfDayPrices('VOO.US', '2026-06-23', '2026-06-30');
    expect(prices).toEqual([{ date: '2026-06-30', close: 686.81, adjustedClose: 685.04, volume: 1 }]);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/eod/VOO.US');
    expect(url.searchParams.get('from')).toBe('2026-06-23');
    expect(url.searchParams.get('to')).toBe('2026-06-30');
    expect(url.searchParams.get('api_token')).toBe(TOKEN);
  });

  it('reads an unknown symbol as no prices', async () => {
    const { client } = clientWith(() => new Response('Ticker Not Found', { status: 404 }));
    await expect(client.getEndOfDayPrices('NOPE.US', '2026-01-01', '2026-01-31')).resolves.toEqual([]);
  });

  it('tells a spent quota apart from a refusal, without the token in the message', async () => {
    const quota = clientWith(() => new Response('', { status: 402 }));
    const quotaError = await quota.client
      .getEndOfDayPrices('VOO.US', '2026-01-01', '2026-01-31')
      .catch(error => error);
    expect(quotaError).toBeInstanceOf(EodhdQuotaError);
    expect(String(quotaError.message)).not.toContain(TOKEN);

    const refused = clientWith(
      () => new Response('Only EOD data allowed for free users', { status: 403 }),
    );
    const refusal = await refused.client.searchByIsin('US68389XCP87').catch(error => error);
    expect(refusal).toBeInstanceOf(EodhdAuthError);
    expect(String(refusal.message)).not.toContain(TOKEN);
  });

  it('keeps only search results of the ISIN asked for', async () => {
    const { client } = clientWith(() =>
      json([
        { Code: 'IBIT', Exchange: 'US', ISIN: 'US46438F1012', Currency: 'USD' },
        { Code: 'OTHER', Exchange: 'US', ISIN: 'US0000000000', Currency: 'USD' },
      ]),
    );
    expect((await client.searchByIsin('US46438F1012')).map(listing => listing.symbol)).toEqual([
      'IBIT.US',
    ]);
  });
});
