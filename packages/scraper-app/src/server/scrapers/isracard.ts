import { addMonths, format, startOfMonth } from 'date-fns';
import type { z } from 'zod';
import { init, type IsracardCardsTransactionsList } from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { validatePayload } from '../validate-payload.js';
import type { IsracardAmexAccountSchema } from '../vault.js';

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
        if ('txnIsrael' in subEntry) {
          txnCount += subEntry.txnIsrael?.length ?? 0;
        } else if ('txnAbroad' in subEntry) {
          txnCount += subEntry.txnAbroad?.length ?? 0;
        }
      }
      return sum + txnCount;
    }
    return sum;
  }, 0);
}

type MonthResult = {
  data: IsracardCardsTransactionsList | null;
  isValid: boolean | null;
  errors?: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> | null;
};

/**
 * Checks one month's result from the Isracard platform (Isracard and Amex). Returns the month's
 * data, `null` when the site had nothing for the month, and throws when the month failed.
 *
 * The scraper returns `data: null` in two cases: the site answered 204 (nothing for that month,
 * usually the newest one), or the response failed the schema. Validity is checked first, so a
 * schema failure is reported as an error and not mistaken for an empty month. The caller must
 * still report an empty month to the UI: one left unreported stays on "Fetching".
 */
function checkMonthResult(
  site: 'Isracard' | 'Amex',
  monthStr: string,
  result: MonthResult,
): IsracardCardsTransactionsList | null {
  if (result.isValid === false) {
    const issues = (result.errors ?? [])
      .slice(0, 3)
      .map(issue => `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid ${site} data for ${monthStr}${issues ? ` (${issues})` : ''}`);
  }
  const { data } = result;
  if (!data) return null;
  if (data.Header?.Status !== '1') {
    throw new Error(
      `${site} login/password issue (Header.Status=${data.Header?.Status}) for ${monthStr}`,
    );
  }
  return data;
}

export async function scrapeIsracard(
  creds: IsracardCreds,
  dateFrom: Date,
  dateTo: Date,
  emit: Emitter,
  headless = true,
  /**
   * Called after each month with what it read, so accounts the user hasn't approved stop the
   * scrape early. It may hold the scrape open until the user deals with them.
   */
  gate?: (payload: IsracardCardsTransactionsList) => Promise<unknown>,
): Promise<MonthlyIsracardPayload[]> {
  const { isracard: isracardFn, close } = await init({ headless });

  try {
    const scraper = await isracardFn(
      { ID: creds.ownerId, password: creds.password, card6Digits: creds.last6Digits },
      { validateSchema: true },
    );

    const months = buildMonthList(dateFrom, dateTo);
    const results: MonthlyIsracardPayload[] = [];

    for (const month of months) {
      // delay for 2-5 seconds, so we can avoid being blocked by Isracard
      await new Promise(resolve => setTimeout(resolve, 2000 + Math.random() * 3000));

      const monthStr = format(month, 'yyyy-MM');
      emit({ type: 'task-month-fetching', sourceId: creds.id, month: monthStr });
      let fetched: IsracardCardsTransactionsList | null = null;
      try {
        const data = checkMonthResult(
          'Isracard',
          monthStr,
          await scraper.getMonthTransactions(month),
        );
        if (!data) {
          emit({
            type: 'task-month-fetched',
            sourceId: creds.id,
            month: monthStr,
            transactionCount: 0,
          });
          continue;
        }

        const validated = validatePayload('isracard', data);
        const txnCount = countIsracardTransactions(validated);
        emit({
          type: 'task-month-fetched',
          sourceId: creds.id,
          month: monthStr,
          transactionCount: txnCount,
        });
        results.push({ month: monthStr, data: validated });
        fetched = validated;
      } catch (err) {
        emit({
          type: 'task-month-error',
          sourceId: creds.id,
          month: monthStr,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      // Outside the try: a stop from the gate ends the scrape, not just this month.
      if (fetched && gate) await gate(fetched);
    }

    if (results.length === 0) throw new Error('All months failed to scrape');
    return results;
  } finally {
    await close();
  }
}

export { checkMonthResult, countIsracardTransactions };
