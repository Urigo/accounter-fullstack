import type {
  HapoalimSecurityPricesResult,
  SecurityPriceTarget,
} from '@accounter/modern-poalim-scraper';
import type { RestatementEntry, ServerMessage } from '../shared/ws-protocol.js';
import { isBrowserGone } from './browser-gone.js';
import type { PoalimSecurityPriceInput } from './gql/index.js';
import type {
  PoalimSecurityPriceRestatement,
  PoalimSecurityPriceTarget,
  UploadClient,
} from './graphql/client.js';
import { UploadError } from './graphql/upload-error.js';
import type { RestatementsGate } from './restatements-gate.js';

/** The source-level step of the routine price fetch and upload, as the task row names it. */
export const SECURITY_PRICES_STEP = 'security prices';
/** The source-level step of applying the rewritten histories the user approved. */
export const SECURITY_PRICE_RESTATEMENTS_STEP = 'security price restatements';

/** How many issue lines of the bank's responses one run reports before it summarises the rest. */
const MAX_ISSUE_LINES = 30;
/** How many changed dates a security's review entry lists. */
const MAX_REVIEW_DATES = 10;

/** `yyyy-mm-dd` of a local calendar day, the way `getSecurityPrices` sends and checks ranges. */
export function isoDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** A server `TimelessDate` (`yyyy-mm-dd`) as the local midnight the scraper takes as `fromDate`. */
export function fromTimelessDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new RangeError(`Not a date: "${value}"`);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** How the histories' first entries sat against the ranges asked for: counts only. */
export type HistoryRangeStats = {
  /** First entry on the `fromDate` asked for. */
  startOnFromDate: number;
  /** First entry later than `fromDate` (a non-trading day, or a late start). */
  startLater: number;
  /** Entries dated before `fromDate`, dropped: normally the one prior close the bank adds. */
  entriesBeforeFrom: number;
  /** Entries dated after `toDate`, dropped. */
  entriesAfterTo: number;
  /** Readable, with no entry in the range. */
  empty: number;
  /** No usable data. */
  unreadable: number;
};

export type SecurityPriceUploadPlan = {
  prices: PoalimSecurityPriceInput[];
  /** For the user: what changed in the bank's responses, and what was NOT uploaded. No prices. */
  warnings: string[];
  rangeStats: HistoryRangeStats;
  /**
   * Per key, the dates in range with no usable close: every close null or not positive, or two
   * different closes. Only keys that have any, and only of keys whose prices are in `prices`.
   */
  unusableDates: Map<string, number>;
};

export type SecurityPricePlanOptions = {
  includeLastKnown: boolean;
  /**
   * `upload` (the default): the routine upload, whose warnings count what was NOT uploaded.
   * `apply`: an approved history, whose warnings say NOT applied; the dates with no usable close
   * are left to the caller, per security, in `unusableDates`.
   */
  purpose?: 'upload' | 'apply';
};

type TableInfo = {
  currencyCode: string | null;
  currencyDivider: number | null;
  lastKnownRate: number | null;
  lastKnownDate: string | null;
};

const isPrice = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** Issue lines, each once, cut at `MAX_ISSUE_LINES` with how many more there were. */
function issueWarnings(lines: string[]): string[] {
  const unique = [...new Set(lines)];
  if (unique.length <= MAX_ISSUE_LINES) return unique;
  return [
    ...unique.slice(0, MAX_ISSUE_LINES),
    `… and ${unique.length - MAX_ISSUE_LINES} more issue lines of the bank's price responses`,
  ];
}

/**
 * Turns `getSecurityPrices`' results into the rows of `uploadPoalimSecurityPrices`, following the
 * scraper's contract (see `HapoalimSecurityPricesResult`) and the server's checks, which refuse the
 * whole upload for one bad row:
 *
 * - every `isValid: false` response reports its issue lines; its `data` is still used when present;
 * - a history uses only its entries inside the range asked for, skips an entry whose close
 *   (`OrgLockRate`) is null or not positive, and keeps one close per (key, date): identical closes
 *   collapse, and a date with two different closes is dropped. Dates left with no usable close are
 *   counted, in the warnings and per key in `unusableDates`;
 * - a table batch uses only rows of keys it asked for, and skips a key with more than one row,
 *   counting a row another batch returned for it unasked (rows of keys nobody asked for are
 *   ignored);
 *   a readable batch's key with no row (the scraper drops an unreadable row, and every row of a
 *   key it got twice) is reported whether or not it has a history: without a row it has no
 *   divider, and no LAST_KNOWN. Among the latest-prices lines a key is reported once: for an
 *   unreadable batch, a repeated row, no row, or a latest price with no date, before a missing
 *   divider (it may also be on the unreadable-history line, or, on an apply, the caller's own);
 * - a key's prices go up only with its currency divider from the table, 1 or 100, and its currency
 *   code. A missing divider reads as 1 on the server, which would store a price quoted in agorot or
 *   cents 100 times too high; a missing currency code would overwrite the stored one with null
 *   when the same close is sent again. Such a key is not uploaded at all;
 * - `LAST_KNOWN` (with `includeLastKnown`): for a key whose history was readable and had no entry
 *   in the range, the table's last known price, dated by its `LastKnownRateDate`. Bonds and
 *   non-traded funds never have a history. A traded security bought today (an empty range) gets
 *   one too; its close replaces it on a later scrape, never the other way round. A last known
 *   price with no date (the scraper reads the bank's "no date" as null) is reported, NOT
 *   uploaded; a row with no price is not reported.
 *
 * The warnings give counts, never keys or prices; the issue lines are the scraper's own.
 */
export function planSecurityPriceUpload(
  result: HapoalimSecurityPricesResult,
  options: SecurityPricePlanOptions,
): SecurityPriceUploadPlan {
  const apply = options.purpose === 'apply';
  const notDone = apply ? 'NOT applied' : 'NOT uploaded';
  const warnings: string[] = [];
  const unusableDates = new Map<string, number>();
  const issueLines: string[] = [];
  const rangeStats: HistoryRangeStats = {
    startOnFromDate: 0,
    startLater: 0,
    entriesBeforeFrom: 0,
    entriesAfterTo: 0,
    empty: 0,
    unreadable: 0,
  };

  // ── Latest prices, currency and divider, from the table batches ──
  const tableRows = new Map<string, TableInfo[]>();
  /** Keys already on a latest-prices line: unreadable batch, listed twice, no row, no date. */
  const reportedKeys = new Set<string>();
  let unreadableBatches = 0;
  // Every key some batch asked for. A row for one of them in a batch that did not ask for it makes
  // the key repeated: two batches may disagree on its divider, and neither can be trusted.
  const targetKeys = new Set(result.table.flatMap(batch => batch.keys));
  const strayKeys = new Set<string>();
  for (const batch of result.table) {
    if (batch.isValid === false && batch.errors?.length) {
      issueLines.push(...batch.errors.map(line => `Latest prices: ${line}`));
    }
    if (!batch.data) {
      unreadableBatches++;
      for (const key of batch.keys) reportedKeys.add(key);
      continue;
    }
    const asked = new Set(batch.keys);
    for (const row of batch.data.Table.Security) {
      const key = row['-Key'];
      if (!asked.has(key)) {
        if (targetKeys.has(key)) strayKeys.add(key);
        continue;
      }
      const rows = tableRows.get(key) ?? [];
      rows.push({
        currencyCode: row.CurrencyCode ?? null,
        currencyDivider: row.CurrencyDivider ?? null,
        lastKnownRate: row.LastKnownRate ?? null,
        lastKnownDate: row.LastKnownRateDate ? row.LastKnownRateDate.slice(0, 10) : null,
      });
      tableRows.set(key, rows);
    }
  }
  const table = new Map<string, TableInfo>();
  let repeatedTableKeys = 0;
  for (const key of new Set([...tableRows.keys(), ...strayKeys])) {
    const rows = tableRows.get(key) ?? [];
    if (rows.length > 1 || strayKeys.has(key)) {
      if (!reportedKeys.has(key)) repeatedTableKeys++;
      reportedKeys.add(key);
    } else {
      table.set(key, rows[0]!);
    }
  }
  // Keys a readable batch asked for and came back without a row (as the scraper hands them on).
  const noRowKeys = new Set<string>();
  for (const batch of result.table) {
    if (!batch.data) continue;
    for (const key of batch.keys) {
      if (!tableRows.has(key) && !reportedKeys.has(key)) noRowKeys.add(key);
    }
  }
  for (const key of noRowKeys) reportedKeys.add(key);

  // ── Daily closes, one history per key ──
  const prices: PoalimSecurityPriceInput[] = [];
  let unreadableHistories = 0;
  let noDivider = 0; // no divider of 1 or 100, or no currency code
  let undatedLastKnownKeys = 0;
  let conflictingDates = 0;
  let noCloseDates = 0;
  for (const history of result.history) {
    if (history.isValid === false && history.errors?.length) {
      issueLines.push(...history.errors.map(line => `Price history: ${line}`));
    }
    if (!history.data) {
      rangeStats.unreadable++;
      unreadableHistories++;
      continue;
    }
    const from = isoDay(history.fromDate);
    const to = isoDay(history.toDate);
    const closes = new Map<string, number | null>(); // null: two different closes, dropped
    const inRangeDates = new Set<string>();
    let inRange = 0;
    let first: string | undefined;
    for (const entry of history.data.History.Entry) {
      const date = entry.Date.slice(0, 10);
      if (date < from) {
        rangeStats.entriesBeforeFrom++;
        continue;
      }
      if (date > to) {
        rangeStats.entriesAfterTo++;
        continue;
      }
      inRange++;
      inRangeDates.add(date);
      if (first === undefined || date < first) first = date;
      const close = entry.OrgLockRate;
      if (!isPrice(close)) continue;
      if (!closes.has(date)) {
        closes.set(date, close);
      } else if (closes.get(date) !== close) {
        closes.set(date, null);
      }
    }
    // The first live run (Dec 2026) showed that the bank adds the latest close before `fromDate`
    // as one extra entry. Like any entry outside the range asked for, it is dropped above and
    // counted in `entriesBeforeFrom`; nothing is padded.
    if (first === undefined) rangeStats.empty++;
    else if (first === from) rangeStats.startOnFromDate++;
    else rangeStats.startLater++;

    const info = table.get(history.key);
    const divider = info?.currencyDivider;
    const currencyCode = info?.currencyCode;
    const usable =
      (divider === 1 || divider === 100) &&
      typeof currencyCode === 'string' &&
      currencyCode.trim() !== '';
    const rows: PoalimSecurityPriceInput[] = [];
    let conflicts = 0;
    for (const [date, close] of closes) {
      if (close === null) {
        conflicts++;
        continue;
      }
      rows.push({
        securityKey: history.key,
        date,
        closePrice: close,
        currencyCode: currencyCode ?? null,
        currencyDivider: divider ?? null,
        source: 'HISTORY',
      });
    }
    if (options.includeLastKnown && inRange === 0 && info && isPrice(info.lastKnownRate)) {
      if (info.lastKnownDate) {
        rows.push({
          securityKey: history.key,
          date: info.lastKnownDate,
          closePrice: info.lastKnownRate,
          currencyCode: currencyCode ?? null,
          currencyDivider: divider ?? null,
          source: 'LAST_KNOWN',
        });
      } else if (!reportedKeys.has(history.key)) {
        // A latest price the bank gave no date for (its "no date"): it cannot be stored by date.
        undatedLastKnownKeys++;
        reportedKeys.add(history.key);
      }
    }
    // Dates in range whose every close was null or not positive.
    const noClose = inRangeDates.size - closes.size;
    if (rows.length === 0 && conflicts === 0 && noClose === 0) continue;
    if (!usable) {
      if (!reportedKeys.has(history.key)) noDivider++;
      continue;
    }
    if (conflicts + noClose > 0) unusableDates.set(history.key, conflicts + noClose);
    conflictingDates += conflicts;
    noCloseDates += noClose;
    prices.push(...rows);
  }

  warnings.push(...issueWarnings(issueLines));
  if (unreadableHistories > 0) {
    warnings.push(
      `${unreadableHistories} ${plural(unreadableHistories, "security's price history", "securities' price histories")} could not be read and ${plural(unreadableHistories, 'was', 'were')} ${notDone}.`,
    );
  }
  if (unreadableBatches > 0) {
    warnings.push(
      `${unreadableBatches} ${plural(unreadableBatches, 'batch', 'batches')} of latest prices could not be read; the securities in ${plural(unreadableBatches, 'it', 'them')} have no currency divider and were ${notDone}.`,
    );
  }
  if (repeatedTableKeys > 0) {
    warnings.push(
      `The bank listed ${repeatedTableKeys} ${plural(repeatedTableKeys, 'security', 'securities')} more than once in its latest prices; ${plural(repeatedTableKeys, 'its', 'their')} prices were ${notDone}.`,
    );
  }
  if (noRowKeys.size > 0) {
    const count = noRowKeys.size;
    warnings.push(
      `${count} ${plural(count, 'security', 'securities')} had no single readable row in the bank's latest prices; ${plural(count, 'its', 'their')} prices were ${notDone}.`,
    );
  }
  if (undatedLastKnownKeys > 0) {
    const count = undatedLastKnownKeys;
    warnings.push(
      `${count} ${plural(count, 'security', 'securities')} had a latest price with no date from the bank; ${plural(count, 'it was', 'they were')} ${notDone}.`,
    );
  }
  if (noDivider > 0) {
    warnings.push(
      `${noDivider} ${plural(noDivider, 'security has', 'securities have')} no currency code, or no currency divider of 1 or 100, from the bank, so ${plural(noDivider, 'its', 'their')} prices were ${notDone}.`,
    );
  }
  // On an apply, the caller reports these per security: such a history is not applied at all.
  if (!apply && noCloseDates > 0) {
    warnings.push(
      `${noCloseDates} ${plural(noCloseDates, 'date had', 'dates had')} no usable close (null or not positive) and ${plural(noCloseDates, 'was', 'were')} NOT uploaded.`,
    );
  }
  if (!apply && conflictingDates > 0) {
    warnings.push(
      `${conflictingDates} ${plural(conflictingDates, 'date', 'dates')} came back with two different closes for one security; ${plural(conflictingDates, 'it was', 'they were')} NOT uploaded.`,
    );
  }
  return { prices, warnings, rangeStats, unusableDates };
}

/**
 * One review entry per security, from every open restatement of the business: the user approves a
 * security's rewritten history as a whole. `basedOnRestatementId` is the security's newest open
 * restatement, the last of its in the server's order (detection time, then id), which is the one
 * the apply checks against. The full history is fetched from the earliest `fetchFrom`.
 */
export type SecurityRestatementReview = {
  securityKey: string;
  basedOnRestatementId: string;
  fetchFrom: string;
  entry: RestatementEntry;
};

/** `new ÷ stored` in words, and whether it reads as a forward split (2-for-1 shows as 0.5). */
function describeRatio(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return 'no ratio';
  const rounded = Number(ratio.toPrecision(6));
  const inverse = 1 / ratio;
  const whole = Math.round(inverse);
  const split =
    whole >= 2 && Math.abs(inverse - whole) <= whole * 0.02
      ? ` (looks like a ${whole}-for-1 split)`
      : '';
  return `new ÷ stored ≈ ${rounded}${split}`;
}

export function reviewSecurityRestatements(
  pending: readonly PoalimSecurityPriceRestatement[],
): SecurityRestatementReview[] {
  const byKey = new Map<string, PoalimSecurityPriceRestatement[]>();
  for (const restatement of pending) {
    const list = byKey.get(restatement.securityKey) ?? [];
    list.push(restatement);
    byKey.set(restatement.securityKey, list);
  }
  return [...byKey].map(([securityKey, restatements]) => {
    const newest = restatements.at(-1)!;
    const fetchFrom = restatements.map(r => String(r.fetchFrom)).reduce((a, b) => (b < a ? b : a));
    const changes = restatements.flatMap(r => r.changes);
    const changedCount = restatements.reduce((sum, r) => sum + r.changedCount, 0);
    const listed = changes.slice(0, MAX_REVIEW_DATES);
    const notes = restatements.map(
      r =>
        `${r.changedCount} ${plural(r.changedCount, 'date', 'dates')} up to ${String(r.lastChangedDate)}, ${describeRatio(r.impliedRatio)}`,
    );
    const more = changedCount - listed.length;
    return {
      securityKey,
      basedOnRestatementId: newest.id,
      fetchFrom,
      entry: {
        id: securityKey,
        title: `Security ${securityKey}`,
        note: [
          ...notes,
          ...(more > 0 ? [`${more} more changed ${plural(more, 'date', 'dates')} not listed`] : []),
        ].join('; '),
        changedFields: listed.map(change => ({
          field: String(change.date),
          oldValue: String(change.storedPrice),
          newValue: String(change.newPrice),
        })),
      },
    };
  });
}

export type SecurityPricesDeps = {
  sourceId: string;
  /** The business the prices are uploaded to, when the source's accounts go to several. */
  businessName?: string;
  emit: (msg: ServerMessage) => void;
  uploadClient: Pick<
    UploadClient,
    | 'poalimSecurityPriceTargets'
    | 'uploadPoalimSecurityPrices'
    | 'applyPoalimSecurityPriceRestatements'
  >;
  restatementsGate: Pick<RestatementsGate, 'askForAnswer'>;
  getSecurityPrices: (
    targets: ReadonlyArray<SecurityPriceTarget>,
    options: { toDate: Date },
  ) => Promise<HapoalimSecurityPricesResult>;
  now?: () => Date;
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Two businesses' price steps are two rows of the same source, so each names its business. */
const stepFor = (step: string, businessName: string | undefined) =>
  businessName ? `${step} (${businessName})` : step;

/** A sentence ends with one full stop. */
const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/**
 * Why an apply of one security's history did not go through, for the user. A refusal
 * (`BAD_USER_INPUT`) gives the server's own reason: the bank rewrote the history again since it was
 * fetched, the history starts after the oldest stored close, or it stops short of a close stored
 * before the rewrite. Anything else says the apply could not reach Accounter or failed there.
 */
function applyFailure(error: unknown): string {
  if (error instanceof UploadError && error.code === 'BAD_USER_INPUT' && error.serverMessage) {
    return `Accounter refused it: ${sentence(error.serverMessage)}`;
  }
  return `the apply failed: ${sentence(errorMessage(error))}`;
}

/**
 * The price step of a Poalim scrape, run once per business the source's accounts go to, after
 * they uploaded, on the scrape's open bank session: asks Accounter what to fetch, fetches it on
 * one mytrade session, uploads it, and asks the user about any history the bank rewrote.
 *
 * It never throws, except for a closed browser: securities are opt-in, so a failure here
 * (Accounter, the bank, a schema change) is a warning that says what was NOT uploaded, and the
 * step still ends as done. The rest of the scrape is uploaded by then. A browser that is gone
 * fails the scrape, as it does everywhere else, so the task shows the prices were not fetched.
 */
export async function runPoalimSecurityPrices(deps: SecurityPricesDeps): Promise<void> {
  const { sourceId, emit, uploadClient } = deps;
  const now = deps.now ?? (() => new Date());
  const warn = (step: string, message: string) =>
    emit({ type: 'task-step-warning', sourceId, step, message });
  const done = (step: string, inserted: number, skipped: number) =>
    emit({ type: 'task-month-uploaded', sourceId, month: step, inserted, skipped });

  const step = stepFor(SECURITY_PRICES_STEP, deps.businessName);
  emit({ type: 'task-month-fetching', sourceId, month: step });

  let targets: PoalimSecurityPriceTarget[];
  try {
    targets = await uploadClient.poalimSecurityPriceTargets();
  } catch (error) {
    warn(
      step,
      `Security prices were NOT fetched or uploaded: Accounter did not say which securities to fetch (${errorMessage(error)}).`,
    );
    done(step, 0, 0);
    return;
  }
  if (targets.length === 0) {
    emit({ type: 'task-month-fetched', sourceId, month: step, transactionCount: 0 });
    done(step, 0, 0);
    return;
  }

  let result: HapoalimSecurityPricesResult;
  try {
    result = await deps.getSecurityPrices(
      targets.map(target => ({
        key: target.securityKey,
        fromDate: fromTimelessDate(String(target.fetchFrom)),
      })),
      { toDate: now() },
    );
  } catch (error) {
    if (isBrowserGone(error)) throw error;
    warn(
      step,
      `Security prices were NOT uploaded: fetching them from the bank failed (${errorMessage(error)}).`,
    );
    done(step, 0, 0);
    return;
  }

  const plan = planSecurityPriceUpload(result, { includeLastKnown: true });
  const stats = plan.rangeStats;
  console.info(
    `[poalim] security prices: ${targets.length} securities, ${plan.prices.length} prices to upload; histories starting on their fromDate ${stats.startOnFromDate}, later ${stats.startLater}, empty ${stats.empty}, unreadable ${stats.unreadable}; entries dropped before fromDate ${stats.entriesBeforeFrom}, after toDate ${stats.entriesAfterTo}`,
  );
  for (const message of plan.warnings) warn(step, message);
  emit({ type: 'task-month-fetched', sourceId, month: step, transactionCount: plan.prices.length });

  if (plan.prices.length === 0) {
    done(step, 0, 0);
    return;
  }
  emit({
    type: 'task-month-uploading',
    sourceId,
    month: step,
    transactionCount: plan.prices.length,
  });
  let pending: PoalimSecurityPriceRestatement[];
  try {
    const uploaded = await uploadClient.uploadPoalimSecurityPrices(plan.prices);
    done(step, uploaded.inserted + uploaded.updated, uploaded.unchanged);
    pending = uploaded.pendingRestatements;
  } catch (error) {
    warn(step, `Security prices were NOT uploaded: ${errorMessage(error)}`);
    done(step, 0, 0);
    return;
  }

  if (pending.length > 0) {
    await applyApprovedRestatements(deps, pending, now);
  }
}

/**
 * Asks the user about every open restatement, then for the approved securities fetches the full
 * history and applies it, one security per call so that a refusal stays with its security.
 *
 * The history runs from the security's earliest `fetchFrom` to today, read when the user has
 * answered: the server refuses a history that starts after the oldest stored close, or that stops
 * short of a close stored before the rewrite, so it is never cut to a shorter range. A refusal is
 * that security's warning, and the restatement is offered again on the next scrape.
 */
async function applyApprovedRestatements(
  deps: SecurityPricesDeps,
  pending: readonly PoalimSecurityPriceRestatement[],
  now: () => Date,
): Promise<void> {
  const { sourceId, emit, uploadClient } = deps;
  const step = stepFor(SECURITY_PRICE_RESTATEMENTS_STEP, deps.businessName);
  const warn = (message: string) => emit({ type: 'task-step-warning', sourceId, step, message });
  const done = (inserted: number, skipped: number) =>
    emit({ type: 'task-month-uploaded', sourceId, month: step, inserted, skipped });
  const offeredAgain = 'It is offered again on the next scrape.';

  const reviews = reviewSecurityRestatements(pending);
  const answer = await deps.restatementsGate.askForAnswer({
    sourceId,
    emit,
    kind: 'security-prices',
    ...(deps.businessName && { businessName: deps.businessName }),
    restatements: reviews.map(review => review.entry),
  });
  if (!answer.answered) {
    // The timeout, the window going away, or a cancel: unlike an explicit skip, say so.
    const count = reviews.length;
    warn(
      `${count} price-history ${plural(count, 'rewrite was', 'rewrites were')} NOT applied: no answer was given; ${plural(count, 'it', 'they')} will be offered again on the next scrape.`,
    );
    return;
  }
  const approvedKeys = new Set(answer.updateIds);
  const approved = reviews.filter(review => approvedKeys.has(review.securityKey));
  if (approved.length === 0) return;

  emit({ type: 'task-month-fetching', sourceId, month: step });
  let result: HapoalimSecurityPricesResult;
  try {
    result = await deps.getSecurityPrices(
      approved.map(review => ({
        key: review.securityKey,
        fromDate: fromTimelessDate(review.fetchFrom),
      })),
      { toDate: now() },
    );
  } catch (error) {
    if (isBrowserGone(error)) throw error;
    warn(
      `The rewritten price histories were NOT applied: fetching them from the bank failed (${errorMessage(error)}). ${offeredAgain}`,
    );
    done(0, 0);
    return;
  }

  const plan = planSecurityPriceUpload(result, { includeLastKnown: false, purpose: 'apply' });
  for (const message of plan.warnings) warn(message);
  emit({ type: 'task-month-fetched', sourceId, month: step, transactionCount: plan.prices.length });
  emit({
    type: 'task-month-uploading',
    sourceId,
    month: step,
    transactionCount: plan.prices.length,
  });

  let written = 0;
  let unchanged = 0;
  for (const review of approved) {
    // The server deletes every stored close up to the last applied date that the history does
    // not bring back, so a date dropped here would lose a stored close, or, as the newest date,
    // be refused on every scrape. Such a history is not applied at all.
    const unusable = plan.unusableDates.get(review.securityKey) ?? 0;
    if (unusable > 0) {
      warn(
        `The rewritten price history of security ${review.securityKey} was NOT applied: the bank's full history has ${unusable} ${plural(unusable, 'date', 'dates')} with no usable close. It is offered again on the next scrape, and stays NOT applied until the bank publishes a close for ${plural(unusable, 'that date', 'those dates')}.`,
      );
      continue;
    }
    const prices = plan.prices.filter(
      price => price.securityKey === review.securityKey && price.source === 'HISTORY',
    );
    if (prices.length === 0) {
      warn(
        `The rewritten price history of security ${review.securityKey} was NOT applied: the bank's full history could not be used. ${offeredAgain}`,
      );
      continue;
    }
    try {
      const applied = await uploadClient.applyPoalimSecurityPriceRestatements([
        {
          securityKey: review.securityKey,
          basedOnRestatementId: review.basedOnRestatementId,
          prices,
        },
      ]);
      written += applied.inserted + applied.updated;
      unchanged += applied.unchanged;
      if (applied.removed > 0) {
        // Legitimate when the bank's new history lacks a date; the user should still see it.
        warn(
          `Applying the rewritten price history of security ${review.securityKey} removed ${applied.removed} stored ${plural(applied.removed, 'close', 'closes')}: the bank's new history has no close on ${plural(applied.removed, 'that date', 'those dates')}.`,
        );
      }
    } catch (error) {
      warn(
        `The rewritten price history of security ${review.securityKey} was NOT applied: ${applyFailure(error)} ${offeredAgain}`,
      );
    }
  }
  done(written, unchanged);
}
