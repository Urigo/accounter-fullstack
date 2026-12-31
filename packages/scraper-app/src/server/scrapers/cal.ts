import { addMonths, format, startOfMonth } from 'date-fns';
import type { z } from 'zod';
import { init } from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import type { CalPayload } from '../payload-schemas/cal.schema.js';
import { validatePayload } from '../validate-payload.js';
import type { CalAccountSchema } from '../vault.js';
import { pauseBeforeMonth } from './pace.js';

export type CalCreds = z.infer<typeof CalAccountSchema>;

export type Emitter = (msg: ServerMessage) => void;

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

export async function scrapeCal(
  creds: CalCreds,
  dateFrom: Date,
  dateTo: Date,
  emit: Emitter,
  headless = true,
  /** Called with each month as soon as it is read and validated, so it can be uploaded. */
  onMonth?: (entry: CalPayload[number]) => Promise<unknown>,
): Promise<CalPayload> {
  const { cal: calFn, close } = await init({ headless });

  try {
    const scraper = await calFn({
      username: creds.username,
      password: creds.password,
      last4Digits: creds.last4Digits,
    });

    const months = buildMonthList(dateFrom, dateTo);
    const results: CalPayload = [];

    for (const [index, month] of months.entries()) {
      await pauseBeforeMonth(index);

      const monthStr = format(month, 'yyyy-MM');
      emit({ type: 'task-month-fetching', sourceId: creds.id, month: monthStr });
      let read: CalPayload[number] | null = null;
      try {
        const transactions = await scraper.getMonthTransactions(creds.last4Digits, month);
        emit({
          type: 'task-month-fetched',
          sourceId: creds.id,
          month: monthStr,
          transactionCount: transactions.length,
        });
        read = { card: creds.last4Digits, month: monthStr, transactions };
      } catch (err) {
        emit({
          type: 'task-month-error',
          sourceId: creds.id,
          month: monthStr,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      if (!read) continue;
      // Outside the try: data that fails validation, or a failed upload, ends the scrape, not
      // just this month.
      const [entry] = validatePayload('cal', [read]);
      results.push(entry!);
      if (onMonth) await onMonth(entry!);
    }

    return results;
  } finally {
    await close();
  }
}
