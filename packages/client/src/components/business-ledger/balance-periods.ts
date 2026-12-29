/** What a ledger movement needs for the balance chart. Credit is positive, debit negative. */
interface Movement {
  invoiceDate: string;
  amount: { raw: number };
}

export type BalancePeriodLength = 'MONTHLY' | 'QUARTERLY';

/** One bar of the balance chart. */
export interface BalancePeriod {
  /** `2026-07` for a month, `2026-Q3` for a quarter */
  key: string;
  /** Sum of the positive movements */
  credit: number;
  /** Sum of the negative movements, kept negative */
  debit: number;
  /** The account's balance at the end of the period; null when its opening balance is unknown */
  balance: number | null;
}

/** Up to this many months are drawn a month each; a longer history is drawn by quarter. */
const MAX_MONTHS = 24;

/** Months since year 0, so months can be compared and counted */
const monthIndex = (date: string): number =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

function periodKey(month: number, length: BalancePeriodLength): string {
  const year = String(Math.floor(month / 12)).padStart(4, '0');
  const inYear = month % 12;
  return length === 'QUARTERLY'
    ? `${year}-Q${Math.floor(inYear / 3) + 1}`
    : `${year}-${String(inYear + 1).padStart(2, '0')}`;
}

/** Amounts are added as floats; without this a settled account ends at 0.0000001. */
const toCents = (amount: number): number => Math.round(amount * 100) / 100 || 0;

/**
 * An account's movements by month, or by quarter for a long history, with its balance at the end of
 * each. Periods without movements are kept, so the time axis has no gaps.
 *
 * The periods run over the dates asked for, up to today or the last movement, whichever is later.
 * With no dates they run from the first movement to the last.
 *
 * @param openingBalance the balance before the first period, or null when it is not known
 */
export function balancePeriods({
  movements,
  openingBalance,
  fromDate,
  toDate,
  today,
}: {
  movements: readonly Movement[];
  openingBalance: number | null;
  fromDate?: string | null;
  toDate?: string | null;
  today: string;
}): { length: BalancePeriodLength; periods: BalancePeriod[] } {
  const months = movements.map(movement => monthIndex(movement.invoiceDate));
  const firstMovement = months.reduce((a, b) => Math.min(a, b), Infinity);
  const lastMovement = months.reduce((a, b) => Math.max(a, b), -Infinity);

  const first = fromDate ? monthIndex(fromDate) : firstMovement;
  const last = toDate
    ? Math.min(monthIndex(toDate), Math.max(monthIndex(today), lastMovement))
    : lastMovement;
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) {
    return { length: 'MONTHLY', periods: [] };
  }

  const length = last - first < MAX_MONTHS ? 'MONTHLY' : 'QUARTERLY';
  const sums = new Map<string, { credit: number; debit: number }>();
  for (let month = first; month <= last; month++) {
    sums.set(periodKey(month, length), { credit: 0, debit: 0 });
  }
  for (const [index, { amount }] of movements.entries()) {
    const sum = sums.get(periodKey(months[index], length));
    if (sum) {
      sum[amount.raw < 0 ? 'debit' : 'credit'] += amount.raw;
    }
  }

  let running = openingBalance ?? 0;
  return {
    length,
    periods: [...sums].map(([key, { credit, debit }]) => {
      running += credit + debit;
      return {
        key,
        credit: toCents(credit),
        debit: toCents(debit),
        balance: openingBalance === null ? null : toCents(running),
      };
    }),
  };
}
