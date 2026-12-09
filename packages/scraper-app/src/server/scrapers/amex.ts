import { addMonths, format, startOfMonth } from 'date-fns';
import type { z } from 'zod';
import { init, type IsracardCardsTransactionsList } from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { validatePayload } from '../validate-payload.js';
import type { IsracardAmexAccountSchema } from '../vault.js';
import { countIsracardTransactions } from './isracard.js';

export type AmexCreds = z.infer<typeof IsracardAmexAccountSchema>;

export type Emitter = (msg: ServerMessage) => void;

export type MonthlyIsracardPayload = {
  month: string;
  data: IsracardCardsTransactionsList;
};

function buildMonthList(dateFrom: Date, dateTo: Date): Date[] {
  const months: Date[] = [];
  let current = startOfMonth(dateFrom);
  const end = startOfMonth(dateTo);
  while (current <= end) {
    months.push(current);
    current = addMonths(current, 1);
  }
  return months;
}

export async function scrapeAmex(
  creds: AmexCreds,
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
  const { amex: amexFn, close } = await init({ headless });

  try {
    const scraper = await amexFn(
      { ID: creds.ownerId, password: creds.password, card6Digits: creds.last6Digits },
      { validateSchema: true },
    );

    const months = buildMonthList(dateFrom, dateTo);
    const results: MonthlyIsracardPayload[] = [];

    for (const month of months) {
      // delay for 2-5 seconds, so we can avoid being blocked by Amex
      await new Promise(resolve => setTimeout(resolve, 2000 + Math.random() * 3000));

      const monthStr = format(month, 'yyyy-MM');
      emit({ type: 'task-month-fetching', sourceId: creds.id, month: monthStr });
      let fetched: IsracardCardsTransactionsList | null = null;
      try {
        const { data, isValid, errors } = await scraper.getMonthTransactions(month);

        if (isValid === false) {
          const issues = (errors ?? [])
            .slice(0, 5)
            .map(issue => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ');
          throw new Error(`Invalid Amex data for ${monthStr}: ${issues}`);
        }

        if (!data) {
          throw new Error(`Amex returned no data for ${monthStr}`);
        }

        if (data.Header?.Status !== '1') {
          throw new Error(
            `Amex login/password issue (Header.Status=${data.Header?.Status}) for ${monthStr}`,
          );
        }

        const validated = validatePayload('amex', data);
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
