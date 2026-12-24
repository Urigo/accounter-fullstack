import { compareTimelessDates } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

type Movement = {
  id: string;
  invoiceDate: TimelessDateString;
  amount: { raw: number };
};

/** Sorts an account's movements by invoice date, then by ID, and adds the balance after each. */
export function sortEntityRecordsAndAddBalance<T extends Movement>(
  openingBalance: number,
  records: T[],
): (T & { balance: number })[] {
  const sortedRecords = records.sort((a, b) => {
    const diff = compareTimelessDates(a.invoiceDate, b.invoiceDate);
    if (diff === 0) {
      return a.id.localeCompare(b.id);
    }
    return diff;
  });

  let balance = openingBalance;
  return sortedRecords.map(record => {
    balance += record.amount.raw;
    return {
      ...record,
      balance,
    };
  });
}
