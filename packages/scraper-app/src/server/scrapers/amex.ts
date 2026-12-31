import { addMonths, startOfMonth } from 'date-fns';
import type { z } from 'zod';
import { init } from '@accounter/modern-poalim-scraper';
import type { IsracardAmexAccountSchema } from '../vault.js';
import {
  readIsracardMonths,
  type Emitter,
  type MonthGate,
  type MonthlyIsracardPayload,
} from './isracard.js';

export type AmexCreds = z.infer<typeof IsracardAmexAccountSchema>;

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
  gate?: MonthGate,
): Promise<MonthlyIsracardPayload[]> {
  const { amex: amexFn, close } = await init({ headless });

  try {
    const scraper = await amexFn(
      { ID: creds.ownerId, password: creds.password, card6Digits: creds.last6Digits },
      { validateSchema: true },
    );
    return await readIsracardMonths({
      issuer: 'Amex',
      type: 'amex',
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
