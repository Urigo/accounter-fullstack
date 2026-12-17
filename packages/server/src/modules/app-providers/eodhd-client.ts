import { Inject, Injectable, Scope } from 'graphql-modules';
import zod from 'zod';
import { TIMELESS_DATE_REGEX } from '../../shared/constants.js';
import { ENVIRONMENT } from '../../shared/tokens.js';
import type { Environment, TimelessDateString } from '../../shared/types/index.js';

/**
 * EODHD (eodhd.com) market data: day-end prices of stocks, ETFs and funds, worldwide.
 *
 * Two endpoints are used, both on every plan, the free one included:
 * - `/api/search/{ISIN}`: the listings of a security, each a symbol (`VOO.US`, `SPXS.LSE`,
 *   `IE00B87KCF77.EUFUND`) with its exchange and price currency.
 * - `/api/eod/{symbol}`: daily closes of a listing over a date range. One request costs one call of
 *   the plan's daily quota whatever the range, so callers ask for ranges, not single days.
 *
 * `close` is the price as traded on the day; `adjusted_close` is adjusted for later splits and
 * dividends. Valuation uses `close`.
 *
 * The token goes in the query string (EODHD has no header auth), so it is never logged: errors
 * name the path only.
 */

const EODHD_BASE_URL = 'https://eodhd.com/api';
const REQUEST_TIMEOUT_MS = 30_000;

export const EODHD_PROVIDER = 'EODHD';

const ListingSchema = zod.object({
  Code: zod.string().min(1),
  Exchange: zod.string().min(1),
  Name: zod.string().nullish(),
  Type: zod.string().nullish(),
  Currency: zod.string().nullish(),
  ISIN: zod.string().nullish(),
  isPrimary: zod.boolean().nullish(),
});

const NumberLike = zod.union([zod.number(), zod.string().regex(/^-?\d+(\.\d+)?(e-?\d+)?$/i)]);

const EodRowSchema = zod.object({
  date: zod.string().regex(TIMELESS_DATE_REGEX),
  close: NumberLike,
  adjusted_close: NumberLike.nullish(),
  volume: NumberLike.nullish(),
});

export type EodhdListing = {
  /** The full symbol to ask prices of: code and exchange, e.g. `SPXS.LSE` */
  symbol: string;
  code: string;
  exchange: string;
  name: string | null;
  type: string | null;
  /** The price unit as EODHD reports it, e.g. USD or GBX (pence) */
  currency: string | null;
  isin: string | null;
  isPrimary: boolean;
};

export type EodhdEodPrice = {
  date: TimelessDateString;
  /** As traded on the day */
  close: number;
  /** Adjusted for later splits and dividends */
  adjustedClose: number | null;
  volume: number | null;
};

/** The token is missing, wrong, or the plan does not cover the request */
export class EodhdAuthError extends Error {}
/** The plan's daily quota is spent (or the rate limit hit): stop and try again tomorrow */
export class EodhdQuotaError extends Error {}
/**
 * EODHD could not answer: a network error, a timeout (or the caller's deadline), or a server error.
 * The next request would most likely fail the same way, so a run stops at the first.
 */
export class EodhdUnavailableError extends Error {}

/** A per-request deadline, or the caller's for a whole run, whichever ends first */
export type EodhdRequestOptions = { signal?: AbortSignal };

/**
 * Until when EODHD has said its quota is spent, for the whole process: the scheduled job and every
 * request share one client account. A request inside this window fails at once instead of
 * spending a call on another 402. A spent daily quota is blocked until the next 00:00 UTC (when
 * EODHD resets it), a rate limit (429) for a minute.
 */
let quotaBlockedUntil = 0;
const RATE_LIMIT_BLOCK_MS = 60_000;

/** Ends the quota block early: for tests, and after a plan upgrade without a restart */
export function clearEodhdQuotaBlock(): void {
  quotaBlockedUntil = 0;
}

function nextUtcMidnight(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}

export function parseEodhdListings(payload: unknown): EodhdListing[] {
  const rows = zod.array(ListingSchema).parse(payload);
  return rows.map(row => ({
    symbol: `${row.Code}.${row.Exchange}`,
    code: row.Code,
    exchange: row.Exchange,
    name: row.Name ?? null,
    type: row.Type ?? null,
    currency: row.Currency ?? null,
    isin: row.ISIN ?? null,
    isPrimary: row.isPrimary === true,
  }));
}

export function parseEodhdEodPrices(payload: unknown): EodhdEodPrice[] {
  const rows = zod.array(EodRowSchema).parse(payload);
  return rows
    .map(row => ({
      date: row.date as TimelessDateString,
      close: Number(row.close),
      adjustedClose: row.adjusted_close == null ? null : Number(row.adjusted_close),
      volume: row.volume == null ? null : Number(row.volume),
    }))
    .filter(row => Number.isFinite(row.close) && row.close > 0);
}

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class EodhdClient {
  private readonly apiToken: string | undefined;

  constructor(@Inject(ENVIRONMENT) env: Pick<Environment, 'eodhd'>) {
    this.apiToken = env.eodhd?.apiToken;
  }

  /** Whether a token is set; without one every request would fail */
  public get isConfigured(): boolean {
    return !!this.apiToken;
  }

  /** Every listing EODHD knows of a security, by ISIN. Empty when it has none. */
  public async searchByIsin(
    isin: string,
    options: EodhdRequestOptions = {},
  ): Promise<EodhdListing[]> {
    const payload = await this.getJson(`/search/${encodeURIComponent(isin)}`, {}, options);
    return parseEodhdListings(payload).filter(listing => !listing.isin || listing.isin === isin);
  }

  /**
   * The daily closes of a listing from `from` to `to`, both included, oldest first. Empty when the
   * range holds no trading day, or EODHD has no prices of the symbol.
   */
  public async getEndOfDayPrices(
    symbol: string,
    from: TimelessDateString,
    to: TimelessDateString,
    options: EodhdRequestOptions = {},
  ): Promise<EodhdEodPrice[]> {
    const payload = await this.getJson(
      `/eod/${encodeURIComponent(symbol)}`,
      { from, to, period: 'd', order: 'a' },
      options,
    );
    return parseEodhdEodPrices(payload);
  }

  private async getJson(
    path: string,
    params: Record<string, string>,
    { signal }: EodhdRequestOptions,
  ): Promise<unknown> {
    if (!this.apiToken) {
      throw new EodhdAuthError('EODHD is not configured: set EODHD_API_TOKEN');
    }
    if (Date.now() < quotaBlockedUntil) {
      throw new EodhdQuotaError(
        `EODHD quota spent until ${new Date(quotaBlockedUntil).toISOString()}; ${path} not sent`,
      );
    }
    if (signal?.aborted) {
      throw new EodhdUnavailableError(`Deadline passed before EODHD ${path} was sent`);
    }
    const url = new URL(`${EODHD_BASE_URL}${path}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set('fmt', 'json');
    url.searchParams.set('api_token', this.apiToken);

    let res: Response;
    try {
      const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      });
    } catch (error) {
      // Built from the path only: the URL carries the token
      throw new EodhdUnavailableError(`Failed fetching EODHD ${path}`, { cause: error });
    }

    if (res.status === 404) {
      // An unknown symbol: no prices, not a failure
      return [];
    }
    if (res.status === 401 || res.status === 403) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new EodhdAuthError(`EODHD refused ${path} (${res.status}): ${detail}`);
    }
    if (res.status === 402 || res.status === 429) {
      const now = Date.now();
      quotaBlockedUntil = Math.max(
        quotaBlockedUntil,
        res.status === 402 ? nextUtcMidnight(now) : now + RATE_LIMIT_BLOCK_MS,
      );
      throw new EodhdQuotaError(`EODHD quota or rate limit reached on ${path} (${res.status})`);
    }
    if (res.status >= 500) {
      throw new EodhdUnavailableError(`EODHD responded with ${res.status} for ${path}`);
    }
    if (!res.ok) {
      throw new Error(`EODHD responded with ${res.status} for ${path}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('json')) {
      throw new Error(
        `EODHD returned a non-JSON response (${contentType || 'no content type'}) for ${path}`,
      );
    }
    try {
      return await res.json();
    } catch (error) {
      const name = (error as Error).name;
      if (name === 'AbortError' || name === 'TimeoutError') {
        throw new EodhdUnavailableError(`EODHD ${path} timed out while answering`, {
          cause: error,
        });
      }
      throw new Error(`EODHD returned malformed JSON for ${path}`, { cause: error });
    }
  }
}
