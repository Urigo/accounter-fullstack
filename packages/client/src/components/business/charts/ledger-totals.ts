/** What the charts need of a ledger line of the business. Credit is positive, debit negative. */
export interface LedgerLine {
  invoiceDate: string;
  amount: { raw: number };
  foreignAmount?: { raw: number; currency: string } | null;
  counterAccount?: {
    id: string;
    name: string;
    sortCode?: { key: number } | null;
  } | null;
}

/** An amount the business was charged for, or charged us for, always counted in one direction. */
export interface ChargedLine {
  date: string;
  /** Positive in the direction the business is mostly charged in, negative for what undoes it */
  amount: number;
  category: { id: string; name: string };
}

export interface ChargedLines {
  /** `THEM`: they charge us, a supplier. `US`: we charge them, a client. */
  chargedBy: 'THEM' | 'US';
  lines: ChargedLine[];
}

/** Amounts are added as floats; without this a total can end at 0.0000001. */
const toCents = (amount: number): number => Math.round(amount * 100) / 100 || 0;

/** Revenue (800) through income tax (999), as the server's `isProfitLossSortCode` has it. */
const isProfitOrLoss = (sortCode: number | undefined): boolean =>
  sortCode !== undefined && sortCode >= 800 && sortCode <= 999;

/**
 * The lines that say what the business was charged for: the ones booked against income or an
 * expense. Its payments are booked against a bank account or a card, and are left out.
 *
 * A line has the whole amount of its document, VAT included.
 *
 * @param currency count the lines in this foreign currency, by their amount in it, and no others
 */
export function chargedLines(lines: readonly LedgerLine[], currency?: string | null): ChargedLines {
  const charged = lines.flatMap(({ invoiceDate, amount, foreignAmount, counterAccount }) => {
    if (!counterAccount || !isProfitOrLoss(counterAccount.sortCode?.key)) {
      return [];
    }
    if (currency && foreignAmount?.currency !== currency) {
      return [];
    }
    return [
      {
        date: invoiceDate,
        amount: currency ? (foreignAmount?.raw ?? 0) : amount.raw,
        category: { id: counterAccount.id, name: counterAccount.name },
      },
    ];
  });
  const total = charged.reduce((sum, line) => sum + line.amount, 0);
  return total < 0
    ? { chargedBy: 'US', lines: charged.map(line => ({ ...line, amount: -line.amount })) }
    : { chargedBy: 'THEM', lines: charged };
}

/** The part of the amounts a foreign currency has to cover to stand for all of them */
const MAIN_CURRENCY_SHARE = 0.99;

/**
 * The foreign currency the business is charged in, or null when it is the local one or there are
 * several. Rounding and exchange differences are booked in the local currency, so a sliver of it is
 * allowed.
 */
export function mainForeignCurrency(
  lines: readonly LedgerLine[],
  localCurrency: string,
): string | null {
  const amounts = new Map<string, number>();
  let total = 0;
  for (const { amount, foreignAmount, counterAccount } of lines) {
    if (!isProfitOrLoss(counterAccount?.sortCode?.key)) {
      continue;
    }
    const currency = foreignAmount?.raw ? foreignAmount.currency : localCurrency;
    const size = Math.abs(amount.raw);
    amounts.set(currency, (amounts.get(currency) ?? 0) + size);
    total += size;
  }
  for (const [currency, amount] of amounts) {
    if (currency !== localCurrency && amount >= total * MAIN_CURRENCY_SHARE) {
      return currency;
    }
  }
  return null;
}

/** How many years the comparison draws: the latest and the ones before it */
const COMPARED_YEARS = 4;

export interface YearComparison {
  /** Latest first */
  years: number[];
  /** One entry a month, January first; `totals[year]` is null for a month that has not come yet */
  months: { month: number; totals: Record<number, number | null> }[];
  /** The latest year and the one before it, up to the same day when the latest is not over */
  latest: { year: number; total: number };
  previous: { year: number; total: number } | null;
  /** The latest year is the current one, so its total is so far */
  isPartial: boolean;
}

/**
 * Each year's charges added up month by month, to compare a year with the ones before it. Null when
 * there is nothing to compare. Lines dated after today wait for their day.
 */
export function compareYears(lines: readonly ChargedLine[], today: string): YearComparison | null {
  const past = lines.filter(line => line.date <= today);
  if (past.length === 0) {
    return null;
  }
  const yearOf = (date: string): number => Number(date.slice(0, 4));
  const thisYear = yearOf(today);
  const lineYears = past.map(line => yearOf(line.date));
  const first = lineYears.reduce((a, b) => Math.min(a, b));
  const last = lineYears.reduce((a, b) => Math.max(a, b));
  // A business charged last year and not yet this year is worth showing at zero; one that stopped
  // earlier is compared as of its own last year.
  const latest = last >= thisYear - 1 ? thisYear : last;
  const isPartial = latest === thisYear;

  const years: number[] = [];
  for (let year = latest; year >= first && years.length < COMPARED_YEARS; year--) {
    years.push(year);
  }

  const byMonth = new Map<number, number[]>(years.map(year => [year, Array(12).fill(0)]));
  const toDate = new Map<number, number>();
  for (const { date, amount } of past) {
    const year = yearOf(date);
    const sums = byMonth.get(year);
    if (!sums) {
      continue;
    }
    sums[Number(date.slice(5, 7)) - 1] += amount;
    if (!isPartial || date.slice(5) <= today.slice(5)) {
      toDate.set(year, (toDate.get(year) ?? 0) + amount);
    }
  }

  const running = new Map<number, number>();
  const currentMonth = Number(today.slice(5, 7)) - 1;
  const months = Array.from({ length: 12 }, (_, month) => ({
    month,
    totals: Object.fromEntries(
      years.map(year => {
        const total = (running.get(year) ?? 0) + byMonth.get(year)![month];
        running.set(year, total);
        return [year, year === thisYear && month > currentMonth ? null : toCents(total)];
      }),
    ),
  }));

  return {
    years,
    months,
    latest: { year: latest, total: toCents(toDate.get(latest) ?? 0) },
    previous:
      years.length > 1 ? { year: years[1], total: toCents(toDate.get(years[1]) ?? 0) } : null,
    isPartial,
  };
}

/** Categories with a color of their own; the rest are added up as one */
const MAX_CATEGORIES = 5;
export const OTHER_CATEGORIES = 'other';

export interface CategoryBreakdown {
  /** Largest first; the last can be {@link OTHER_CATEGORIES}, whose name is null */
  categories: { id: string; name: string | null }[];
  /** Oldest first, with the years in between that have nothing */
  years: { year: number; total: number; amounts: Record<string, number> }[];
}

/** Each year's charges by the tax category they were booked to. */
export function breakDownByCategory(lines: readonly ChargedLine[]): CategoryBreakdown {
  if (lines.length === 0) {
    return { categories: [], years: [] };
  }
  const sizes = new Map<string, { name: string; size: number }>();
  let first = Infinity;
  let last = -Infinity;
  for (const { date, amount, category } of lines) {
    const known = sizes.get(category.id);
    sizes.set(category.id, {
      name: category.name,
      size: (known?.size ?? 0) + Math.abs(amount),
    });
    const year = Number(date.slice(0, 4));
    first = Math.min(first, year);
    last = Math.max(last, year);
  }

  const ranked = [...sizes].sort(([, a], [, b]) => b.size - a.size);
  // One category too many keeps its name: "Other" would take as much room as it does.
  const named = ranked.length <= MAX_CATEGORIES + 1 ? ranked : ranked.slice(0, MAX_CATEGORIES);
  const shown = new Set(named.map(([id]) => id));
  const categories: CategoryBreakdown['categories'] = named.map(([id, { name }]) => ({ id, name }));
  if (named.length < ranked.length) {
    categories.push({ id: OTHER_CATEGORIES, name: null });
  }

  const years = Array.from({ length: last - first + 1 }, (_, index) => ({
    year: first + index,
    total: 0,
    amounts: Object.fromEntries(categories.map(({ id }) => [id, 0])),
  }));
  for (const { date, amount, category } of lines) {
    const year = years[Number(date.slice(0, 4)) - first];
    year.total += amount;
    year.amounts[shown.has(category.id) ? category.id : OTHER_CATEGORIES] += amount;
  }
  return {
    categories,
    years: years.map(({ year, total, amounts }) => ({
      year,
      total: toCents(total),
      amounts: Object.fromEntries(
        Object.entries(amounts).map(([id, amount]) => [id, toCents(amount)]),
      ),
    })),
  };
}
