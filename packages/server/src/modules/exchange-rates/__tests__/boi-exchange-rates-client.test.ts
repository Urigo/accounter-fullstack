import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BoiExchangeRatesClient,
  divideByPowerOfTen,
  normalizeDecimal,
  parseBoiExchangeRatesCsv,
} from '../../app-providers/boi-exchange-rates-client.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

// Captured from edge.boi.gov.il (format=csv), trimmed to three business days
const FIXTURE = readFileSync(new URL('./fixtures/boi-exchange-rates.csv', import.meta.url), 'utf8');
const HEADER = FIXTURE.split('\n')[0];

const csvResponse = (body: string, status = 200, contentType = 'text/csv;charset=UTF-8') =>
  new Response(body, { status, headers: { 'Content-Type': contentType } });

describe('normalizeDecimal / divideByPowerOfTen', () => {
  it('normalizes decimal strings', () => {
    expect(normalizeDecimal('004.5600')).toBe('4.56');
    expect(normalizeDecimal('3.000')).toBe('3');
    expect(normalizeDecimal('0.0200')).toBe('0.02');
    expect(normalizeDecimal('0')).toBe('0');
  });

  it('divides exactly, without floating-point noise', () => {
    expect(divideByPowerOfTen('2.0436', 2)).toBe('0.020436');
    expect(divideByPowerOfTen('0.0004', 1)).toBe('0.00004');
    expect(divideByPowerOfTen('123.45', 2)).toBe('1.2345');
    expect(divideByPowerOfTen('3.291', 0)).toBe('3.291');
    expect(divideByPowerOfTen('100', 2)).toBe('1');
  });
});

describe('parseBoiExchangeRatesCsv', () => {
  it('parses every currency of a captured response', () => {
    const rates = parseBoiExchangeRatesCsv(FIXTURE);
    expect(rates).toHaveLength(21);
    expect(rates).toContainEqual({
      date: '2026-12-04',
      currency: 'USD',
      rate: '3.291',
      series: 'RER_USD_ILS',
      unitMult: 0,
    });
    expect(rates).toContainEqual(
      expect.objectContaining({ date: '2026-12-08', currency: 'SEK', rate: '0.3157' }),
    );
    expect(new Set(rates.map(rate => rate.currency))).toEqual(
      new Set(['USD', 'EUR', 'GBP', 'CAD', 'JPY', 'AUD', 'SEK']),
    );
  });

  it('divides per-100 quotes (JPY, UNIT_MULT 2) into an exact one-unit rate', () => {
    const jpy = parseBoiExchangeRatesCsv(FIXTURE).find(
      rate => rate.currency === 'JPY' && rate.date === '2026-12-04',
    );
    expect(jpy).toMatchObject({ rate: '0.020436', series: 'RER_JPY_ILS', unitMult: 2 });
  });

  it('reads a header that starts with a byte order mark', () => {
    expect(parseBoiExchangeRatesCsv(`\uFEFF${FIXTURE}`)).toHaveLength(21);
  });

  it('treats an empty body or a header without rows as no rates', () => {
    expect(parseBoiExchangeRatesCsv('')).toEqual([]);
    expect(parseBoiExchangeRatesCsv(`${HEADER}\n`)).toEqual([]);
  });

  it('skips empty observations and currencies without a column', () => {
    const csv = [
      HEADER,
      'RER_USD_ILS,D,USD,ILS,ILS,OF00,BOI_MRKT,V,F,Y,0,,2026-12-04,,YP',
      'RER_CHF_ILS,D,CHF,ILS,ILS,OF00,BOI_MRKT,V,F,Y,0,,2026-12-04,4.1,YP',
      'RER_EUR_ILS,D,EUR,ILS,ILS,OF00,BOI_MRKT,V,F,Y,0,"a comment, quoted",2026-12-04,3.5587,YP',
    ].join('\r\n');
    expect(parseBoiExchangeRatesCsv(csv)).toEqual([
      { date: '2026-12-04', currency: 'EUR', rate: '3.5587', series: 'RER_EUR_ILS', unitMult: 0 },
    ]);
  });

  it('rejects a response whose columns drifted', () => {
    expect(() => parseBoiExchangeRatesCsv('SERIES_CODE,DATE,VALUE\nRER_USD_ILS,2026-12-04,3.2')).toThrow(
      /missing column\(s\) BASE_CURRENCY, UNIT_MULT, TIME_PERIOD, OBS_VALUE/,
    );
  });

  it('rejects malformed values instead of storing them', () => {
    const csv = `${HEADER}\nRER_USD_ILS,D,USD,ILS,ILS,OF00,BOI_MRKT,V,F,Y,0,,2026-12-04,N/A,YP`;
    expect(() => parseBoiExchangeRatesCsv(csv)).toThrow(/row 2/);
  });
});

describe('BoiExchangeRatesClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests CSV from the start date with a user agent', async () => {
    const fetchMock = vi.fn().mockResolvedValue(csvResponse(FIXTURE));
    vi.stubGlobal('fetch', fetchMock);

    const rates = await new BoiExchangeRatesClient().fetchRates('2026-12-01' as TimelessDateString);

    expect(rates).toHaveLength(21);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.hostname).toBe('edge.boi.gov.il');
    expect(parsed.pathname).toContain(
      'RER_USD_ILS,RER_EUR_ILS,RER_GBP_ILS,RER_CAD_ILS,RER_JPY_ILS,RER_AUD_ILS,RER_SEK_ILS',
    );
    expect(parsed.searchParams.get('startperiod')).toBe('2026-12-01');
    expect(parsed.searchParams.get('format')).toBe('csv');
    expect((init.headers as Record<string, string>)['User-Agent']).toMatch(/accounter-server/);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('fails on a non-OK response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(csvResponse('<html></html>', 404, 'text/html')));
    await expect(
      new BoiExchangeRatesClient().fetchRates('2026-12-01' as TimelessDateString),
    ).rejects.toThrow(/responded with 404/);
  });

  it('fails on an HTML page served with status 200', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(csvResponse('<html></html>', 200, 'text/html')));
    await expect(
      new BoiExchangeRatesClient().fetchRates('2026-12-01' as TimelessDateString),
    ).rejects.toThrow(/non-CSV response \(text\/html\)/);
  });

  it('wraps network errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    await expect(
      new BoiExchangeRatesClient().fetchRates('2026-12-01' as TimelessDateString),
    ).rejects.toThrow(/Failed fetching BOI exchange rates/);
  });
});
