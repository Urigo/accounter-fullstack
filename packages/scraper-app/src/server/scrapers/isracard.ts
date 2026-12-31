import { addMonths, format, startOfMonth } from 'date-fns';
import type { z } from 'zod';
import { init, type IsracardCardsTransactionsList } from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { isTooManyRequests } from '../too-many-requests.js';
import { validatePayload } from '../validate-payload.js';
import type { IsracardAmexAccountSchema } from '../vault.js';
import { pauseBeforeMonth } from './pace.js';

export type IsracardCreds = z.infer<typeof IsracardAmexAccountSchema>;

export type Emitter = (msg: ServerMessage) => void;

export type MonthlyIsracardPayload = {
  month: string;
  data: IsracardCardsTransactionsList;
};

function buildMonthList(dateFrom: Date, dateTo: Date): Date[] {
  const months: Date[] = [];
  let current = startOfMonth(dateFrom);
  const end = startOfMonth(addMonths(dateTo, 1));
  while (current <= end) {
    months.push(current);
    current = addMonths(current, 1);
  }
  return months;
}

function countIsracardTransactions(data: IsracardCardsTransactionsList): number {
  const bean = data.CardsTransactionsListBean;
  if (!bean) return 0;
  return Object.values(bean).reduce((sum, entry) => {
    if (
      entry &&
      typeof entry === 'object' &&
      !Array.isArray(entry) &&
      '@AllCards' in entry &&
      'CurrentCardTransactions' in entry
    ) {
      let txnCount = 0;
      for (const subEntry of Array.isArray(entry.CurrentCardTransactions)
        ? entry.CurrentCardTransactions
        : []) {
        if (!subEntry || typeof subEntry !== 'object' || Array.isArray(subEntry)) {
          continue;
        }
        // A group can list both, or list one and have the other as null
        txnCount += (subEntry.txnIsrael?.length ?? 0) + (subEntry.txnAbroad?.length ?? 0);
      }
      return sum + txnCount;
    }
    return sum;
  }, 0);
}

type Scrapers = Awaited<ReturnType<typeof init>>;
type ReadMonth = Awaited<ReturnType<Scrapers['isracard']>>['getMonthTransactions'];
type MonthResult = Awaited<ReturnType<ReadMonth>>;

/**
 * Called after each month with what it read, so accounts the user hasn't approved stop the scrape
 * early. It may hold the scrape open until the user deals with them. It gives back the cards the
 * user chose not to scrape.
 */
export type MonthGate = (
  payload: IsracardCardsTransactionsList,
  month: string,
) => Promise<ReadonlySet<string>>;

/** The first few unexpected values of an answer, for a message. */
function listErrors(errors: readonly string[]): string {
  const more = errors.length > 5 ? [`and ${errors.length - 5} more`] : [];
  return [...errors.slice(0, 5), ...more].join('; ');
}

/** What to tell about a month that was read, but not all of it as this app knows it. */
function monthWarnings(
  issuer: string,
  { data, errors, unreadCards }: MonthResult,
  ignored: ReadonlySet<string> | undefined,
): string[] {
  const warnings: string[] = [];
  const ofCards = new Set<string>();
  for (const { index, errors: cardErrors } of unreadCards ?? []) {
    for (const line of cardErrors) ofCards.add(line);
    const card = data?.CardsTransactionsListBean.cardNumberList[index]?.match(/\d{4}/)?.[0];
    if (card && ignored?.has(card)) continue;
    warnings.push(
      `The transactions of card ${card ?? `no. ${index + 1}`} were NOT uploaded: ${issuer} sent something this app doesn't recognise (${listErrors(cardErrors)}).`,
    );
  }
  const others = (errors ?? []).filter(line => !ofCards.has(line));
  if (others.length > 0) {
    warnings.push(
      `${issuer}'s answer changed shape; the transactions still upload: ${listErrors(others)}`,
    );
  }
  return warnings;
}

/** `Dec 2026 to Jan 2027`, or the one month there is. */
function monthRange(months: readonly Date[]): string {
  const first = format(months[0]!, 'MMM yyyy');
  const last = format(months.at(-1)!, 'MMM yyyy');
  return first === last ? first : `${first} to ${last}`;
}

/**
 * Reads the months of an Isracard login one after another, or of an Amex one, which answers the
 * same. A month that fails is reported and the rest are still read, until the site refuses more
 * requests: that ends the scrape with what was read, and the message names the months that weren't.
 */
export async function readIsracardMonths({
  issuer,
  type,
  sourceId,
  months,
  readMonth,
  emit,
  gate,
}: {
  issuer: string;
  type: 'isracard' | 'amex';
  sourceId: string;
  months: readonly Date[];
  readMonth: ReadMonth;
  emit: Emitter;
  gate: MonthGate | undefined;
}): Promise<MonthlyIsracardPayload[]> {
  const results: MonthlyIsracardPayload[] = [];
  let refusal: unknown;

  for (const [index, month] of months.entries()) {
    await pauseBeforeMonth(index);

    const monthStr = format(month, 'yyyy-MM');
    emit({ type: 'task-month-fetching', sourceId, month: monthStr });
    let fetched: { result: MonthResult; data: IsracardCardsTransactionsList } | null = null;
    try {
      const result = await readMonth(month);
      const { data, isValid, errors } = result;

      if (!data) {
        throw new Error(
          isValid === false
            ? `Invalid ${issuer} data for ${monthStr}: ${listErrors(errors ?? [])}`
            : `${issuer} returned no data for ${monthStr}`,
        );
      }

      if (data.Header?.Status !== '1') {
        throw new Error(
          `${issuer} login/password issue (Header.Status=${data.Header?.Status}) for ${monthStr}`,
        );
      }

      const validated = validatePayload(type, data);
      const txnCount = countIsracardTransactions(validated);
      emit({
        type: 'task-month-fetched',
        sourceId,
        month: monthStr,
        transactionCount: txnCount,
      });
      results.push({ month: monthStr, data: validated });
      fetched = { result, data: validated };
    } catch (err) {
      const refused = isTooManyRequests(err);
      const message = err instanceof Error ? err.message : String(err);
      emit({
        type: 'task-month-error',
        sourceId,
        month: monthStr,
        error: refused
          ? `${issuer} refused more requests for now (HTTP 429), so the scrape stopped here. NOT read: ${monthRange(months.slice(index))}. Wait about 10 minutes, then run those months again.`
          : message,
      });
      if (refused) {
        refusal = err;
        break;
      }
    }
    if (!fetched) continue;

    // Outside the try: a stop from the gate ends the scrape, not just this month.
    const ignored = await gate?.(fetched.data, monthStr);
    for (const message of monthWarnings(issuer, fetched.result, ignored)) {
      emit({ type: 'task-step-warning', sourceId, step: monthStr, message });
    }
  }

  if (results.length === 0) throw refusal ?? new Error('All months failed to scrape');
  return results;
}

export async function scrapeIsracard(
  creds: IsracardCreds,
  dateFrom: Date,
  dateTo: Date,
  emit: Emitter,
  headless = true,
  gate?: MonthGate,
): Promise<MonthlyIsracardPayload[]> {
  const { isracard: isracardFn, close } = await init({ headless });

  try {
    const scraper = await isracardFn(
      { ID: creds.ownerId, password: creds.password, card6Digits: creds.last6Digits },
      { validateSchema: true },
    );
    return await readIsracardMonths({
      issuer: 'Isracard',
      type: 'isracard',
      sourceId: creds.id,
      months: buildMonthList(dateFrom, dateTo),
      readMonth: scraper.getMonthTransactions,
      emit,
      gate,
    });
  } finally {
    await close();
  }
}

export { countIsracardTransactions };
