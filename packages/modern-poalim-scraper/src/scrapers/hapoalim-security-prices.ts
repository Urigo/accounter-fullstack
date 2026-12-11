/**
 * Market prices of securities from the Poalim "mytrade" API: the daily history of each security
 * (`market/history`, one request per security) and the latest known price of all of them
 * (`market/table/page`, in batches).
 *
 * The driver lives here, apart from the browser-driven scraper, so it can be exercised without a
 * bank session — see `__tests__`. The scraper hands it the session (one mytrade tab for every
 * call) and the two fetchers.
 */
import { MytradeSessionEndedError } from '../utils/fetch.js';
import {
  HapoalimMarketHistoryCoreSchema,
  HapoalimMarketHistoryStrictSchema,
  type HapoalimMarketHistory,
} from '../zod-schemas/hapoalim-market-history-schema.js';
import {
  HapoalimMarketTableCoreSchema,
  HapoalimMarketTableStrictSchema,
  type HapoalimMarketTable,
} from '../zod-schemas/hapoalim-market-table-schema.js';
import { MAX_ISSUE_LINES, parseTwoTier, summariseLines } from '../zod-schemas/two-tier.js';
import { toXmlList } from '../zod-schemas/xml-json-list.js';

/**
 * How many securities one `market/table/page` request asks for. The bank's own web app asks for
 * about 65 at once; the cap the endpoint really has is not known, so this stays below that.
 * Provisional.
 */
export const MYTRADE_TABLE_BATCH_SIZE = 50;

/** A security to fetch prices for: its mytrade key, and the first day wanted. */
export type SecurityPriceTarget = { key: string; fromDate: Date };

/**
 * The result of one request: the package's usual `{ data, isValid, errors }`, with the two-tier
 * meaning described on `HapoalimSecurityPricesResult`.
 */
export type SecurityPriceEnvelope<T> = {
  /** The usable response (core fields checked, the rest as sent), or null. */
  data: T | null;
  /** The strict verdict; null when validation is off. */
  isValid: boolean | null;
  /** Readable lines, one per issue; null or absent when there is none. */
  errors?: string[] | null;
};

/** One `market/history` response, for one security over `fromDate`..`toDate`. */
export type SecurityHistoryResult = {
  key: string;
  fromDate: Date;
  toDate: Date;
} & SecurityPriceEnvelope<HapoalimMarketHistory>;

/** One `market/table/page` response, for the batch of securities in `keys`. */
export type SecurityTableResult = { keys: string[] } & SecurityPriceEnvelope<HapoalimMarketTable>;

/**
 * What `getSecurityPrices` returns: one result per request, `history` one per target and `table`
 * one per batch of keys, each with its own `{ data, isValid, errors }`, so one odd security does
 * not hide the prices of the others.
 *
 * Unlike the package's older getters, a schema failure does not by itself cost the data. Each
 * response is checked against two schemas (`zod-schemas/two-tier.ts`): a strict one that models
 * every field the bank sends, and a core one that checks only the fields callers use.
 *
 * - **Validation off** (`validateSchema` unset): `{ data: <the body as sent>, isValid: null }`.
 * - **`isValid`** is true only when the strict schema passes and so do the checks below. False
 *   means the API changed, or the answer is off; `errors` says how.
 * - **`data`** is the response parsed by the core schema (its fields typed and checked, every
 *   other field passed through as sent, empty and lone elements normalised to arrays) whenever the
 *   core schema passes, even when the strict one failed. It is null, and unusable, when:
 *   - the core schema failed anywhere in a history (a history is one unit: there is no partial
 *     data). That includes an entry whose `Date` is not the exchange's midnight (`T00:00:00` or
 *     `T00:00:01` with its offset, or a date alone): its day would be ambiguous, and a price on
 *     the wrong day is worse than none. A table batch is not one unit: see "Table batches";
 *   - a table batch has a row with no readable `-Key`, which could be any key's second row;
 *   - the body was an error (`Exception` or `messageCode`/`severity`), described in `errors`;
 *   - a history answered for another key than the one asked for (an error, after the strict
 *     issues, names both);
 *   - the response was empty (204). An empty history is `isValid: true` (no data, as the older
 *     getters treat it); an empty table batch is `isValid: false`, every key named as missing.
 * - **`errors`** is null when valid, else readable lines: first the driver's own check below, if
 *   it found a problem (one line, naming at most ten dates or keys, then "and N more"), then every
 *   strict issue, a path and a message (`History.Entry[3].NewField: unrecognized key`),
 *   summarised and cut to fit (see `two-tier.ts`). The strict issues are listed whether or not the
 *   data was usable: show them to the user.
 * - **Histories** are also checked against the range they asked for. The bank adds the latest
 *   close before the range, so one entry dated before `fromDate` is expected and not a problem
 *   (seen on the first live run, Dec 2026). Two or more entries before it, any entry after
 *   `toDate`, or two entries on one date make the history `isValid: false` but keep its `data`.
 *   Consumers must use only the entries inside the range (so drop that prior close too), keep one
 *   price per (key, date) (dedupe on that pair before storing), and skip an entry whose
 *   `OrgLockRate` (the close) is null.
 * - **Table batches** are also checked against the keys they asked for. Each row stands on its
 *   own: a row the core schema cannot read is dropped from `data` (the strict tier reports it) and
 *   its key reads as having no row. A key the bank sent more than one row for, counted on the rows
 *   as sent, has every one of its rows taken out of `data`, so dropping one of them never leaves
 *   the other looking certain. A missing key, a row for a key not asked for, a key with more than
 *   one row, or a `-Total` that is missing, not a number, or other than the number of rows sent
 *   make the batch `isValid: false` but keep the rest of its `data`. Consumers must use only the
 *   rows whose `-Key` is in `keys`, and skip any key that still has more than one row (with
 *   validation off nothing is taken out). A row's price fields may be absent or null (the strict
 *   tier flags a null); such a row has no latest price. Its `LastKnownRateDate` is null when the
 *   bank sends its "no date" (`isMytradeNoDate`); every other date field refuses that value.
 *
 * Open item, to tighten after the first live run: a table row's `LastKnownRateDate` is read by its
 * date part at any time of day, so intraday prices are used; an intraday time at UTC offset 0 is
 * only reported (in the strict tier), since a switch to UTC could move such a price's day.
 *
 * A body saying the session is dead is not an entry: it throws `MytradeSessionEndedError`.
 */
export type HapoalimSecurityPricesResult = {
  history: SecurityHistoryResult[];
  table: SecurityTableResult[];
};

/** The calls the driver makes, all on one mytrade session. Each resolves to the raw body. */
export type SecurityPriceFetchers = {
  fetchHistory: (request: { key: string; fromDate: Date; toDate: Date }) => Promise<unknown>;
  fetchTable: (keys: string[]) => Promise<unknown>;
};

export type FetchSecurityPricesOptions = {
  targets: ReadonlyArray<SecurityPriceTarget>;
  toDate: Date;
  /** Off: every body is returned as it came, with `isValid: null`, like the other getters. */
  validateSchema: boolean;
  /**
   * Opens one mytrade session, runs `work` on it and closes it. Not called when there is nothing
   * to fetch, or when the input is rejected.
   */
  withSession: (
    work: (fetchers: SecurityPriceFetchers) => Promise<HapoalimSecurityPricesResult>,
  ) => Promise<HapoalimSecurityPricesResult>;
  /** A body that reports an error, described; null for a healthy one. */
  describeError: (data: unknown) => string | null;
  /** Whether a body says the session itself is dead, so every later call would fail the same way. */
  isSessionError: (data: unknown) => boolean;
  /** How many keys one `market/table/page` request asks for; a positive integer. */
  batchSize?: number;
};

/** How many dates or keys a check line names before it says "and N more". */
const MAX_LISTED = 10;

/** `items`, comma-separated, cut at `MAX_LISTED` with how many more there were. */
function listed(items: readonly string[]): string {
  if (items.length <= MAX_LISTED) return items.join(', ');
  return `${items.slice(0, MAX_LISTED).join(', ')} and ${items.length - MAX_LISTED} more`;
}

/** The local calendar day of `date`, as a sortable number (yyyymmdd). */
const localDay = (date: Date) =>
  date.getFullYear() * 10_000 + (date.getMonth() + 1) * 100 + date.getDate();

/** The local calendar day of `date`, as `yyyy-mm-dd`: the form of a mytrade timestamp's date part. */
const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const isValidDate = (date: unknown): date is Date =>
  date instanceof Date && !Number.isNaN(date.getTime());

/**
 * Rejects input that can only be a caller's mistake, before any request is made: a missing key, a
 * key with surrounding whitespace, a key asked for twice, an invalid date, or a range that ends
 * before it starts. Days are compared as local calendar days, the way they are sent.
 */
export function checkSecurityPriceTargets(
  targets: ReadonlyArray<SecurityPriceTarget>,
  toDate: Date,
): void {
  if (!isValidDate(toDate)) {
    throw new RangeError('getSecurityPrices: toDate is not a valid date.');
  }
  const seen = new Set<string>();
  for (const { key, fromDate } of targets) {
    if (typeof key !== 'string' || key.trim() === '') {
      throw new RangeError('getSecurityPrices: every target needs a non-empty key.');
    }
    // Sent as is, a padded key would ask the bank for another security than the one meant.
    if (key !== key.trim()) {
      throw new RangeError(`getSecurityPrices: key "${key}" has surrounding whitespace.`);
    }
    if (seen.has(key)) {
      throw new RangeError(`getSecurityPrices: key ${key} is asked for more than once.`);
    }
    seen.add(key);
    if (!isValidDate(fromDate)) {
      throw new RangeError(`getSecurityPrices: fromDate of key ${key} is not a valid date.`);
    }
    if (localDay(fromDate) > localDay(toDate)) {
      throw new RangeError(
        `getSecurityPrices: fromDate of key ${key} (${fromDate.toDateString()}) is after toDate (${toDate.toDateString()}).`,
      );
    }
  }
}

/** `items` in consecutive chunks of at most `size`. */
function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

/**
 * Fetches the history of every target and then the latest prices of all of them in batches, one
 * call at a time on a single mytrade session.
 *
 * Each response becomes its own `{ data, isValid, errors }`, checked the way the other mytrade
 * getters check theirs: an error in the body first, then the schema. Such a failure stays on its
 * own entry and the run goes on. The one exception is a body that says the session is dead: every
 * later call would fail the same way, so the run stops with `MytradeSessionEndedError`. A thrown
 * error (a page or fetch failure) stops the run as well.
 */
export async function fetchSecurityPrices({
  targets,
  toDate,
  validateSchema,
  withSession,
  describeError,
  isSessionError,
  batchSize = MYTRADE_TABLE_BATCH_SIZE,
}: FetchSecurityPricesOptions): Promise<HapoalimSecurityPricesResult> {
  checkSecurityPriceTargets(targets, toDate);
  // `chunk` would loop forever on 0 and make no batches for a negative or fractional size.
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new RangeError(
      `getSecurityPrices: batchSize must be a positive integer, got ${batchSize}.`,
    );
  }
  if (targets.length === 0) {
    return { history: [], table: [] };
  }

  const stopOnDeadSession = (data: unknown, request: string) => {
    if (data != null && isSessionError(data)) {
      throw new MytradeSessionEndedError(
        `The mytrade session ended during the security prices run, at ${request}: ${
          describeError(data) ?? 'session error'
        }. The remaining requests were not made.`,
      );
    }
  };

  return withSession(async ({ fetchHistory, fetchTable }) => {
    const history: SecurityHistoryResult[] = [];
    for (const { key, fromDate } of targets) {
      const raw = await fetchHistory({ key, fromDate, toDate });
      stopOnDeadSession(raw, `the history of key ${key}`);
      history.push({ key, fromDate, toDate, ...checkHistory(raw, key, fromDate) });
    }

    const table: SecurityTableResult[] = [];
    for (const keys of chunk(
      targets.map(target => target.key),
      batchSize,
    )) {
      const raw = await fetchTable(keys);
      stopOnDeadSession(raw, `the latest prices of keys ${keys[0]}..${keys.at(-1)}`);
      table.push({ keys, ...checkTable(raw, keys) });
    }

    return { history, table };
  });

  /**
   * A history must answer for the key it asked for (else its data is dropped), with one entry per
   * date, each inside the range asked for (else it is marked invalid and keeps its data; see
   * `HapoalimSecurityPricesResult`). Dates are compared by the date part of the bank's timestamp
   * against the local days sent.
   */
  function checkHistory(
    raw: unknown,
    key: string,
    fromDate: Date,
  ): SecurityPriceEnvelope<HapoalimMarketHistory> {
    const settled = precheck<HapoalimMarketHistory>(raw);
    if (settled) return settled;
    const { data, isValid, lines } = parseTwoTier(
      raw,
      HapoalimMarketHistoryStrictSchema,
      HapoalimMarketHistoryCoreSchema,
    );
    if (data == null) return envelope<HapoalimMarketHistory>(null, false, null, lines);
    // A history of another security than the one asked for must not pass as this one's prices.
    const answeredKey = data.History['-Key'];
    if (answeredKey !== key) {
      return envelope<HapoalimMarketHistory>(
        null,
        false,
        `Poalim mytrade history asked for key ${key} but answered for key ${answeredKey}.`,
        lines,
      );
    }
    const first = isoDay(fromDate);
    const last = isoDay(toDate);
    const dates = data.History.Entry.map(entry => entry.Date.slice(0, 10));
    // The bank adds the latest close before the range (seen on the first live run, Dec 2026): one
    // entry before `fromDate` is expected. Two or more, or any after `toDate`, are not.
    const before = dates.filter(date => date < first);
    const after = dates.filter(date => date > last);
    const outside = [...new Set([...(before.length > 1 ? before : []), ...after])].sort();
    const repeated = [...new Set(dates.filter((date, index) => dates.indexOf(date) !== index))];
    const problems = [
      ...(outside.length > 0
        ? [`entries dated outside ${first}..${last}: ${listed(outside)}`]
        : []),
      ...(repeated.length > 0 ? [`more than one entry for dates ${listed(repeated)}`] : []),
    ];
    const checkLine =
      problems.length > 0 ? `Poalim mytrade history for key ${key}: ${problems.join('; ')}.` : null;
    return envelope(data, isValid, checkLine, lines);
  }

  /**
   * A batch must answer for exactly the keys it asked for, once each, and hold as many securities
   * as its `-Total` counts; otherwise some latest prices are missing, or belong to keys nobody asked
   * for. Such a batch is marked invalid and keeps its data (see `HapoalimSecurityPricesResult`).
   * A row the core schema cannot read is dropped from the data, so its key reads as having no row,
   * and every row of a key sent more than once is taken out. An empty (204) response answers for
   * none of its keys, so it is invalid too, with no data.
   */
  function checkTable(raw: unknown, keys: string[]): SecurityPriceEnvelope<HapoalimMarketTable> {
    const batch = (problems: string[]) =>
      `Poalim mytrade latest prices for keys ${keys[0]}..${keys.at(-1)}: ${problems.join('; ')}.`;
    const settled = precheck<HapoalimMarketTable>(raw);
    if (settled) {
      // Validation off, or an error body, as it is; an empty response is a problem of the batch.
      if (settled.isValid !== true) return settled;
      return envelope<HapoalimMarketTable>(
        null,
        false,
        batch(['the response was empty', `no row for keys ${listed(keys)}`]),
        [],
      );
    }
    const { data, isValid, lines } = parseTwoTier(
      raw,
      HapoalimMarketTableStrictSchema,
      HapoalimMarketTableCoreSchema,
    );
    if (data == null) return envelope<HapoalimMarketTable>(null, false, null, lines);
    // The rows as the bank sent them, before the core dropped any it could not read: `-Total`
    // counts them, and a key's rows are counted on them, so a dropped row never makes a key look
    // more certain than it was.
    const sentRows = toXmlList((raw as { Table?: { Security?: unknown } } | null)?.Table?.Security);
    const sentKeys = sentRows.map(row =>
      row !== null && typeof row === 'object'
        ? (row as Record<string, unknown>)['-Key']
        : undefined,
    );
    // A row that cannot be told apart could be any key's second row: no row can be trusted.
    if (sentKeys.some(key => typeof key !== 'string')) {
      return envelope<HapoalimMarketTable>(
        null,
        false,
        batch(['a row has no readable -Key, so no row of the batch is used']),
        lines,
      );
    }
    const rowsPerKey = new Map<string, number>();
    for (const key of sentKeys as string[]) rowsPerKey.set(key, (rowsPerKey.get(key) ?? 0) + 1);
    // Two rows for one key leave it unclear which price is the latest, even if the core dropped
    // one of them: every row of such a key is taken out of the data.
    const repeated = [...rowsPerKey].filter(([, count]) => count > 1).map(([key]) => key);
    const securities = data.Table.Security.filter(row => !repeated.includes(row['-Key']));
    const kept = new Set(securities.map(row => row['-Key']));
    const asked = new Set(keys);
    const missing = keys.filter(key => !kept.has(key) && !repeated.includes(key));
    const extra = [...rowsPerKey.keys()].filter(key => !asked.has(key));
    const problems = [
      ...(missing.length > 0 ? [`no row for keys ${listed(missing)}`] : []),
      ...(extra.length > 0 ? [`rows for keys not asked for: ${listed(extra)}`] : []),
      ...(repeated.length > 0 ? [`more than one row for keys ${listed(repeated)}`] : []),
      ...totalProblems(data.Table['-Total'], sentRows.length),
    ];
    const checked =
      securities.length === data.Table.Security.length
        ? data
        : { ...data, Table: { ...data.Table, Security: securities } };
    return envelope(checked, isValid, problems.length > 0 ? batch(problems) : null, lines);
  }

  /** The checks that settle a response before its schemas: validation off, empty, an error body. */
  function precheck<T>(raw: unknown): SecurityPriceEnvelope<T> | null {
    if (!validateSchema) {
      return { data: raw as T | null, isValid: null };
    }
    // An empty (204) response, as the other mytrade getters treat it.
    if (raw == null) {
      return { data: null, isValid: true, errors: null };
    }
    const error = describeError(raw);
    return error ? { data: null, isValid: false, errors: [error] } : null;
  }
}

/**
 * A response's envelope. The driver's own check line, when there is one, comes first, so it is
 * never cut; the strict issues follow, summarised in the room that is left.
 */
function envelope<T>(
  data: T | null,
  isValid: boolean,
  checkLine: string | null,
  lines: readonly string[],
): SecurityPriceEnvelope<T> {
  const errors =
    checkLine === null
      ? summariseLines(lines)
      : [checkLine, ...summariseLines(lines, MAX_ISSUE_LINES - 1)];
  return {
    data,
    isValid: isValid && checkLine === null,
    errors: errors.length > 0 ? errors : null,
  };
}

/** What is wrong with a batch's `-Total`, given the rows that came back; [] when it is right. */
function totalProblems(total: unknown, rowCount: number): string[] {
  const rows = `${rowCount} ${rowCount === 1 ? 'row' : 'rows'}`;
  if (typeof total !== 'number') {
    return [
      total === undefined
        ? '-Total is missing'
        : `-Total is not a number (${JSON.stringify(total)})`,
    ];
  }
  if (total === rowCount) return [];
  // Fewer rows than counted lose prices; more mean the count, or the rows, cannot be trusted.
  return [
    total > rowCount
      ? `-Total is ${total} but only ${rows} came back`
      : `-Total is ${total} but ${rows} came back`,
  ];
}
