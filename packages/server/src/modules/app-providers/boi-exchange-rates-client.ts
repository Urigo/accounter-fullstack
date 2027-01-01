import { Injectable, Scope } from 'graphql-modules';
import zod from 'zod';
import { TIMELESS_DATE_REGEX } from '../../shared/constants.js';
import type { TimelessDateString } from '../../shared/types/index.js';

/**
 * Bank of Israel representative exchange rates, from its public SDMX API (no key). Every series is
 * ILS per unit of one currency; see https://www.boi.org.il/en/economic-roles/statistics/
 *
 * The dataflow is requested without a series key, so the currencies are discovered from the
 * response: every daily `RER_<CCY>_ILS` series is kept, including retired currencies (DEM, FRF...)
 * for the dates they were quoted. A currency BOI adds needs no code change.
 */
const BOI_EXCHANGE_RATES_URL =
  'https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/';
const USER_AGENT = 'accounter-server (+https://github.com/Urigo/accounter-fullstack)';
// The full history (every series from 1948) is a ~25 MB CSV that BOI takes ~30s to serve
const REQUEST_TIMEOUT_MS = 180_000;

const BYTE_ORDER_MARK = '\uFEFF';

/** A representative rate series: `RER_USD_ILS`, `RER_JPY_ILS`... (not `RER_ILS_BSK_IDX`) */
const RATE_SERIES_REGEX = /^RER_([A-Z]{3})_ILS$/;

const REQUIRED_COLUMNS = [
  'SERIES_CODE',
  'FREQ',
  'COUNTER_CURRENCY',
  'UNIT_MULT',
  'TIME_PERIOD',
  'OBS_VALUE',
] as const;

const BoiRowSchema = zod.object({
  SERIES_CODE: zod.string().regex(RATE_SERIES_REGEX),
  // BOI quotes some currencies per 10^UNIT_MULT units (JPY per 100, LBP per 10)
  UNIT_MULT: zod.string().regex(/^\d*$/),
  TIME_PERIOD: zod.string().regex(TIMELESS_DATE_REGEX),
  OBS_VALUE: zod.string().regex(/^(\d+(\.\d+)?)?$/),
});

export type BoiExchangeRate = {
  date: TimelessDateString;
  /** ISO 4217-style code from the series code (`USD`; `XEU` for the ECU) */
  currency: string;
  /** ILS per one unit of `currency`, as an exact decimal string (per-10^n quotes already divided) */
  rate: string;
  /** The BOI series code, e.g. `RER_JPY_ILS` */
  series: string;
  /** The published UNIT_MULT: the quote was per 10^unitMult units */
  unitMult: number;
};

/** Drops redundant zeros of a non-negative decimal string: `004.5600` -> `4.56`, `3.000` -> `3` */
export function normalizeDecimal(value: string): string {
  const [integerPart, fractionPart = ''] = value.split('.');
  const integer = integerPart.replace(/^0+(?=\d)/, '') || '0';
  const fraction = fractionPart.replace(/0+$/, '');
  return fraction ? `${integer}.${fraction}` : integer;
}

/** Divides a non-negative decimal string by 10^exponent exactly, by moving its decimal point */
export function divideByPowerOfTen(value: string, exponent: number): string {
  const [integerPart, fractionPart = ''] = value.split('.');
  const digits = integerPart + fractionPart;
  const point = integerPart.length - exponent;
  const shifted =
    point > 0
      ? `${digits.slice(0, point)}.${digits.slice(point)}`
      : `0.${'0'.repeat(-point)}${digits}`;
  return normalizeDecimal(shifted);
}

/** Splits CSV text into rows of fields, honouring RFC 4180 quoting */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter(fields => fields.some(value => value !== ''));
}

/**
 * Parses a `format=csv` response of the BOI exchange-rates dataflow, keeping the daily
 * `RER_<CCY>_ILS` series. Throws when the columns or the values of a kept row drift, so a silent
 * API change can't feed bad data into the DB. Other series (indexes, volatilities) are skipped
 * unchecked, as are empty observations.
 */
export function parseBoiExchangeRatesCsv(csv: string): BoiExchangeRate[] {
  const [header, ...lines] = parseCsv(csv.startsWith(BYTE_ORDER_MARK) ? csv.slice(1) : csv);
  if (!header) {
    return [];
  }
  const columns = new Map(header.map((name, index) => [name.trim(), index]));
  const missing = REQUIRED_COLUMNS.filter(name => !columns.has(name));
  if (missing.length > 0) {
    throw new Error(
      `Unexpected BOI exchange rates response: missing column(s) ${missing.join(', ')}`,
    );
  }
  const field = (fields: string[], name: (typeof REQUIRED_COLUMNS)[number]) =>
    (fields[columns.get(name)!] ?? '').trim();

  const rates: BoiExchangeRate[] = [];
  for (const [lineIndex, fields] of lines.entries()) {
    if (
      !RATE_SERIES_REGEX.test(field(fields, 'SERIES_CODE')) ||
      field(fields, 'FREQ') !== 'D' ||
      field(fields, 'COUNTER_CURRENCY') !== 'ILS'
    ) {
      continue;
    }
    const parsed = BoiRowSchema.safeParse(
      Object.fromEntries(REQUIRED_COLUMNS.map(name => [name, field(fields, name)])),
    );
    if (!parsed.success) {
      throw new Error(
        `Unexpected BOI exchange rates response on row ${lineIndex + 2}: ${parsed.error.message}`,
      );
    }
    const { SERIES_CODE, UNIT_MULT, TIME_PERIOD, OBS_VALUE } = parsed.data;
    if (!OBS_VALUE) {
      continue;
    }
    const unitMult = Number(UNIT_MULT || 0);
    rates.push({
      date: TIME_PERIOD as TimelessDateString,
      currency: RATE_SERIES_REGEX.exec(SERIES_CODE)![1],
      rate: divideByPowerOfTen(OBS_VALUE, unitMult),
      series: SERIES_CODE,
      unitMult,
    });
  }
  return rates;
}

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class BoiExchangeRatesClient {
  /**
   * Fetches the representative rates of every currency BOI publishes from `startPeriod` on. BOI
   * includes today's rate once published; callers decide whether to keep it.
   * @param startPeriod - first date to fetch ("YYYY-MM-DD")
   */
  public async fetchRates(startPeriod: TimelessDateString): Promise<BoiExchangeRate[]> {
    const url = new URL(BOI_EXCHANGE_RATES_URL);
    url.searchParams.set('startperiod', startPeriod);
    url.searchParams.set('format', 'csv');
    return parseBoiExchangeRatesCsv(await this.fetchCsv(url.toString()));
  }

  private async fetchCsv(url: string): Promise<string> {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/csv' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(`Failed fetching BOI exchange rates from ${url}`, { cause: error });
    }
    if (!res.ok) {
      // BOI's SDMX API also answers 404 when the range holds no observations
      throw new Error(`BOI exchange rates API responded with ${res.status} for ${url}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('csv')) {
      // e.g. a WAF block or error page served as HTML with status 200
      throw new Error(
        `BOI exchange rates API returned a non-CSV response (${contentType || 'no content type'}) for ${url}`,
      );
    }
    return res.text();
  }
}
