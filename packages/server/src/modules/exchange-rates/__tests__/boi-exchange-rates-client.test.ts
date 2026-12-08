import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BoiExchangeRatesClient,
  divideByPowerOfTen,
  normalizeDecimal,
  parseBoiExchangeRatesCsv,
} from '../../app-providers/boi-exchange-rates-client.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

// Captured from edge.boi.gov.il (format=csv, no series key), trimmed to three business days of every
// series plus a few older or non-rate rows
const FIXTURE = readFileSync(new URL('./fixtures/boi-exchange-rates.csv', import.meta.url), 'utf8');
const HEADER = FIXTURE.split('\n')[0];
const CURRENT = ['AUD', 'CAD', 'CHF', 'DKK', 'EGP', 'EUR', 'GBP', 'JOD', 'JPY', 'LBP', 'NOK', 'SEK', 'USD', 'ZAR'];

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
  it('discovers every currency of a captured response', () => {
    const rates = parseBoiExchangeRatesCsv(FIXTURE);
    // 14 current currencies over 3 days, plus one retired DEM and one ECU rate
    expect(rates).toHaveLength(14 * 3 + 2);
    expect(rates).toContainEqual({
      date: '2026-12-04',
      currency: 'USD',
      rate: '3.291',
      series: 'RER_USD_ILS',
      unitMult: 0,
    });
    expect(new Set(rates.map(rate => rate.currency))).toEqual(new Set([...CURRENT, 'DEM', 'XEU']));
    expect(rates).toContainEqual(
      expect.objectContaining({ date: '2002-01-25', currency: 'DEM', rate: '2.0545' }),
    );
  });

  it('skips index, volatility and intervention series', () => {
    const series = new Set(parseBoiExchangeRatesCsv(FIXTURE).map(rate => rate.series));
    for (const skipped of [
      'RER_ILS_BSK_IDX',
      'NER_ILS_BSK_PCT',
      'RER_USD_ILS_GLBLIMP',
      'EXR_STD_ACTUAL_USDILS',
      'WEB_STD_IMPVOL_USDILS',
    ]) {
      expect(series.has(skipped)).toBe(false);
    }
  });

  it('divides per-10^UNIT_MULT quotes into a one-unit rate (JPY per 100, LBP per 10)', () => {
    const rates = parseBoiExchangeRatesCsv(FIXTURE);
    const on = (currency: string) =>
      rates.find(rate => rate.currency === currency && rate.date === '2026-12-04');
    expect(on('JPY')).toMatchObject({ rate: '0.020436', unitMult: 2 });
    expect(on('LBP')).toMatchObject({ unitMult: 1 });
    expect(Number(on('LBP')!.rate)).toBeLessThan(0.0001);
  });

  it('reads a header that starts with a byte order mark', () => {
    expect(parseBoiExchangeRatesCsv(`\uFEFF${FIXTURE}`)).toHaveLength(14 * 3 + 2);
  });

  it('treats an empty body or a header without rows as no rates', () => {
    expect(parseBoiExchangeRatesCsv('')).toEqual([]);
    expect(parseBoiExchangeRatesCsv(`${HEADER}\n`)).toEqual([]);
  });

  it('keeps a currency it has never seen, and skips empty observations', () => {
    const csv = [
      HEADER,
      'RER_USD_ILS,D,USD,ILS,ILS,OF00,BOI_MRKT,V,F,Y,0,,2026-12-04,,YP',
      'RER_PLN_ILS,D,PLN,ILS,ILS,OF00,BOI_MRKT,V,F,Y,0,"a comment, quoted",2026-12-04,0.91,YP',
    ].join('\r\n');
    expect(parseBoiExchangeRatesCsv(csv)).toEqual([
      { date: '2026-12-04', currency: 'PLN', rate: '0.91', series: 'RER_PLN_ILS', unitMult: 0 },
    ]);
  });

  it('rejects a response whose columns drifted', () => {
    expect(() =>
      parseBoiExchangeRatesCsv('SERIES_CODE,DATE,VALUE\nRER_USD_ILS,2026-12-04,3.2'),
    ).toThrow(/missing column\(s\) FREQ, COUNTER_CURRENCY, UNIT_MULT, TIME_PERIOD, OBS_VALUE/);
  });

  it('rejects malformed values of a rate series instead of storing them', () => {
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

    expect(rates).toHaveLength(14 * 3 + 2);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.hostname).toBe('edge.boi.gov.il');
    // no series key: every series is returned and the rate series are discovered
    expect(parsed.pathname).toMatch(/\/BOI\.STATISTICS\/EXR\/1\.0\/$/);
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
