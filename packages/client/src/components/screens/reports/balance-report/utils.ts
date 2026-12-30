import { format, startOfMonth, subMonths } from 'date-fns';
import {
  formatMonthYear,
  formatTimelessDate,
  type TimelessDateString,
} from '../../../../helpers/dates.js';
import {
  readIdsParam,
  readLegacyReportFilter,
  REPORT_BUSINESS_PARAM,
  reportHref,
} from '../../../../helpers/report-address.js';
import { t } from '../../../../i18n/index.js';
import type {
  BalanceReportFilters,
  BalanceReportPeriodLength,
} from '../../../../relay/__generated__/BalanceReportQuery.graphql.js';

export type { BalanceReportPeriodLength };

/** The period lengths, shortest first, as the pickers list them. */
export const PERIOD_LENGTHS = [
  'MONTHLY',
  'BI_MONTHLY',
  'QUARTERLY',
  'SEMI_ANNUALLY',
  'ANNUALLY',
] as const satisfies readonly BalanceReportPeriodLength[];

const LIST_PARAMS = {
  includedCounterparties: 'counterparties',
  excludedCounterparties: 'notCounterparties',
  includedAccounts: 'accounts',
  excludedAccounts: 'notAccounts',
  includedTags: 'tags',
  excludedTags: 'notTags',
} as const;
type ListFilter = keyof typeof LIST_PARAMS;
const LIST_FILTERS = Object.keys(LIST_PARAMS) as ListFilter[];

/** What the report counts. The URL holds only what differs from the default report. */
export type BalanceReportFilter = Record<ListFilter, string[]> & {
  /** A business of the user other than the admin business. */
  businessId?: string;
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  period: BalanceReportPeriodLength;
  /** Count moves between the business's own accounts too. */
  includeInternalTransfers: boolean;
  /** The counterparties that stand for its own accounts; left out, the ones of its settings. */
  internalBusinessIds?: string[];
  /** Show the same days a year earlier next to these. It changes nothing in what is counted. */
  compareYearBefore: boolean;
  /** Draw the bank balance of every day, not of each period's end. It changes no figure. */
  dailyBankBalance: boolean;
};

/** One counterparty or tag to narrow the report to, or to leave out of it. */
export type ReportNarrowing = {
  by: 'counterparty' | 'tag';
  id: string;
  mode: 'only' | 'without';
};

/** The filter with one counterparty or tag alone, or without it. */
export function narrowReport(
  filter: BalanceReportFilter,
  { by, id, mode }: ReportNarrowing,
): BalanceReportFilter {
  const [included, excluded] =
    by === 'counterparty'
      ? (['includedCounterparties', 'excludedCounterparties'] as const)
      : (['includedTags', 'excludedTags'] as const);
  if (mode === 'only') {
    return { ...filter, [included]: [id], [excluded]: [] };
  }
  const rest = filter[included].filter(other => other !== id);
  // The server ignores what is left out while some are asked for by name.
  return rest.length > 0
    ? { ...filter, [included]: rest }
    : { ...filter, [included]: [], [excluded]: [...new Set([...filter[excluded], id])] };
}

/** The parameter that names the open period. It is not part of the filter. */
export const OPEN_PERIOD_PARAM = 'open';
/** The old URL form: the whole filter as JSON in one parameter. Still read, then replaced. */
export const LEGACY_FILTERS_PARAM = 'balanceReportFilters';

const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isDate = (value: unknown): value is TimelessDateString =>
  typeof value === 'string' && DATE_PATTERN.test(value);

/** The last 12 calendar months, the current one included up to today. */
export function defaultBalanceReportFilter(today = new Date()): BalanceReportFilter {
  return {
    fromDate: format(startOfMonth(subMonths(today, 11)), 'yyyy-MM-dd') as TimelessDateString,
    toDate: format(today, 'yyyy-MM-dd') as TimelessDateString,
    period: 'MONTHLY',
    includeInternalTransfers: false,
    compareYearBefore: false,
    dailyBankBalance: false,
    includedCounterparties: [],
    excludedCounterparties: [],
    includedAccounts: [],
    excludedAccounts: [],
    includedTags: [],
    excludedTags: [],
  };
}

/** The filter a URL asks for. Anything missing or broken in it falls back to the default. */
export function readBalanceReportFilter(searchParams: URLSearchParams): BalanceReportFilter {
  const filter = defaultBalanceReportFilter();
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  if (isDate(from) && (isDate(to) ? from <= to : from <= filter.toDate)) {
    filter.fromDate = from;
  }
  if (isDate(to) && filter.fromDate <= to) {
    filter.toDate = to;
  }
  const period = searchParams.get('period')?.toUpperCase().replace('-', '_');
  filter.period = PERIOD_LENGTHS.find(length => length === period) ?? filter.period;
  filter.businessId = searchParams.get(REPORT_BUSINESS_PARAM) ?? undefined;
  filter.compareYearBefore = searchParams.get('compare') === 'year-before';
  filter.dailyBankBalance = searchParams.get('balances') === 'daily';
  filter.includeInternalTransfers = searchParams.get('ownTransfers') === 'show';
  if (searchParams.has('ownAccounts')) {
    filter.internalBusinessIds = readIdsParam(searchParams, 'ownAccounts');
  }
  for (const list of LIST_FILTERS) {
    filter[list] = readIdsParam(searchParams, LIST_PARAMS[list]);
  }
  return filter;
}

/** The report's address: only what differs from the default report is in it. */
export function balanceReportHref(filter: BalanceReportFilter, openPeriod?: string | null): string {
  const defaults = defaultBalanceReportFilter();
  return reportHref('/reports/balance', {
    [REPORT_BUSINESS_PARAM]: filter.businessId || null,
    from: filter.fromDate !== defaults.fromDate && filter.fromDate,
    to: filter.toDate !== defaults.toDate && filter.toDate,
    period: filter.period !== defaults.period && filter.period.toLowerCase().replace('_', '-'),
    ownTransfers: filter.includeInternalTransfers && 'show',
    // With none chosen it is still in the address: no list means the ones of the settings.
    ownAccounts: filter.includeInternalTransfers ? null : filter.internalBusinessIds?.join(','),
    ...Object.fromEntries(LIST_FILTERS.map(list => [LIST_PARAMS[list], filter[list]])),
    compare: filter.compareYearBefore && 'year-before',
    balances: filter.dailyBankBalance && 'daily',
    [OPEN_PERIOD_PARAM]: openPeriod || null,
  });
}

/** Whether two lists hold the same ids, in any order. */
export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const ids = new Set(a);
  return ids.size === new Set(b).size && b.every(id => ids.has(id));
}

const LEGACY_PERIODS: Record<string, BalanceReportPeriodLength> = {
  Monthly: 'MONTHLY',
  'Bi-monthly': 'BI_MONTHLY',
  Quarterly: 'QUARTERLY',
  'Semi-Annually': 'SEMI_ANNUALLY',
  Annually: 'ANNUALLY',
};

/**
 * Where an old link (`?balanceReportFilters=<json>`) now points, or null for any other URL. Old
 * links spell out the business's own accounts even when they are the default ones; those are left
 * out, so the link follows the settings.
 */
export function legacyBalanceReportHref(
  searchParams: URLSearchParams,
  user: { adminBusinessId?: string; financialAccountsBusinessesIds?: string[] | null } | null,
): string | null {
  const param = searchParams.get(LEGACY_FILTERS_PARAM);
  if (param === null) {
    return null;
  }
  const filter = defaultBalanceReportFilter();
  const old = readLegacyReportFilter(param);
  if (!old) {
    return balanceReportHref(filter);
  }
  const ids = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  if (isDate(old['fromDate']) && isDate(old['toDate']) && old['fromDate'] <= old['toDate']) {
    filter.fromDate = old['fromDate'];
    filter.toDate = old['toDate'];
  }
  filter.period = LEGACY_PERIODS[String(old['period'])] ?? filter.period;
  if (typeof old['ownerId'] === 'string' && old['ownerId'] !== user?.adminBusinessId) {
    filter.businessId = old['ownerId'];
  }
  filter.includeInternalTransfers = old['filterFinancialAccounts'] === false;
  if (Array.isArray(old['financialAccountsBusinesses'])) {
    const own = ids(old['financialAccountsBusinesses']);
    if (!sameIds(own, user?.financialAccountsBusinessesIds ?? [])) {
      filter.internalBusinessIds = own;
    }
  }
  for (const list of LIST_FILTERS) {
    filter[list] = ids(old[list]);
  }
  return balanceReportHref(filter);
}

/**
 * Where a link to one of the two removed chart screens now points: this report, on the same dates.
 * The first screen kept the dates chosen in its dialog under `fromAnyDate` and `toAnyDate`, next to
 * the ones it opened with. The currency the second one offered is dropped: this report is in USD.
 */
export function legacyChartsHref(searchParams: URLSearchParams): string {
  const filter = defaultBalanceReportFilter();
  const param =
    searchParams.get('ChargeMonthlyChartsFilters') ??
    searchParams.get('MonthlyIncomeExpenseChartFilters');
  const old = param === null ? null : readLegacyReportFilter(param);
  const from = old?.['fromAnyDate'] ?? old?.['fromDate'];
  const to = old?.['toAnyDate'] ?? old?.['toDate'];
  if (isDate(from) && isDate(to) && from <= to) {
    filter.fromDate = from;
    filter.toDate = to;
  }
  return balanceReportHref(filter);
}

/**
 * The report query's variables for a filter. One function for the route loader and the screen, so
 * the screen joins the loader's request instead of sending its own.
 */
export function balanceReportVariables(
  filter: BalanceReportFilter,
  adminBusinessId: string | undefined,
): { filters: BalanceReportFilters } {
  const filters: BalanceReportFilters = {
    fromDate: filter.fromDate,
    toDate: filter.toDate,
    period: filter.period,
    ownerId: filter.businessId ?? adminBusinessId,
  };
  if (filter.includeInternalTransfers) {
    filters.includeInternalTransfers = true;
  } else if (filter.internalBusinessIds) {
    filters.internalBusinessIds = filter.internalBusinessIds;
  }
  for (const list of LIST_FILTERS) {
    if (filter[list].length > 0) {
      filters[list] = filter[list];
    }
  }
  return { filters };
}

/** The names of what the filters hold by id. Empty until they are known. */
export type FilterNames = ReadonlyMap<string, string>;

/** One thing the filter narrows the report by, in words, and the filter without it. */
export type FilterCondition = { key: string; label: string; without: BalanceReportFilter };

type ListWords = {
  named: (name: string) => string;
  one: string;
  many: (count: number) => string;
};
const only = (name: string) => t('Only {name}', { name });
const allBut = (name: string) => t('Without {name}', { name });
const LIST_WORDS: Record<ListFilter, ListWords> = {
  includedCounterparties: {
    named: only,
    one: t('Only 1 counterparty'),
    many: count => t('Only {count} counterparties', { count }),
  },
  excludedCounterparties: {
    named: allBut,
    one: t('Without 1 counterparty'),
    many: count => t('Without {count} counterparties', { count }),
  },
  includedAccounts: {
    named: only,
    one: t('Only 1 account'),
    many: count => t('Only {count} accounts', { count }),
  },
  excludedAccounts: {
    named: allBut,
    one: t('Without 1 account'),
    many: count => t('Without {count} accounts', { count }),
  },
  includedTags: {
    named: only,
    one: t('Only 1 tag'),
    many: count => t('Only {count} tags', { count }),
  },
  excludedTags: {
    named: allBut,
    one: t('Without 1 tag'),
    many: count => t('Without {count} tags', { count }),
  },
};
/** Ignored by the server while the other list has something in it. */
const OVERRULED_BY: Partial<Record<ListFilter, ListFilter>> = {
  excludedCounterparties: 'includedCounterparties',
  excludedAccounts: 'includedAccounts',
  excludedTags: 'includedTags',
};
/** Up to this many of a list are named; a longer one is counted. */
const NAMED = 2;

/** What the filter leaves out or narrows to, for the line above the report. */
export function filterConditions(
  filter: BalanceReportFilter,
  names: FilterNames = new Map(),
): FilterCondition[] {
  const conditions: FilterCondition[] = [];
  if (filter.includeInternalTransfers) {
    conditions.push({
      key: 'includeInternalTransfers',
      label: t('Counting transfers between own accounts'),
      without: { ...filter, includeInternalTransfers: false },
    });
  } else if (filter.internalBusinessIds) {
    conditions.push({
      key: 'internalBusinessIds',
      label: t('Own accounts chosen by hand'),
      without: { ...filter, internalBusinessIds: undefined },
    });
  }
  for (const list of LIST_FILTERS) {
    const ids = filter[list];
    const overruledBy = OVERRULED_BY[list];
    if (ids.length === 0 || (overruledBy && filter[overruledBy].length > 0)) {
      continue;
    }
    const known = ids.map(id => names.get(id)).filter(name => name !== undefined);
    const words = LIST_WORDS[list];
    conditions.push({
      key: list,
      label:
        ids.length <= NAMED && known.length === ids.length
          ? words.named(known.join(', '))
          : ids.length === 1
            ? words.one
            : words.many(ids.length),
      without: { ...filter, [list]: [] },
    });
  }
  return conditions;
}

/** A period's name from its key: `Jul 2026`, `Jul – Aug 2026`, `Q3 2026`, `H2 2026` or `2026`. */
export function balancePeriodLabel(
  key: string,
  length: BalanceReportPeriodLength,
  style: 'long' | 'short' | 'compact' = 'short',
): string {
  const [year, part] = key.split('-');
  if (!part) {
    return year;
  }
  if (!/^\d+$/.test(part)) {
    return `${part} ${year}`;
  }
  const first = new Date(Number(year), Number(part) - 1, 1);
  if (length !== 'BI_MONTHLY') {
    return formatMonthYear(first, style);
  }
  const second = new Date(Number(year), Number(part), 1);
  const [firstMonth] = formatMonthYear(first, style).split(' ');
  return `${firstMonth} – ${formatMonthYear(second, style)}`;
}

const lastDayOfMonth = (date: string): string => {
  const [year, month] = date.split('-').map(Number);
  return String(new Date(year, month, 0).getDate()).padStart(2, '0');
};

/**
 * The dates of a period the report covers only in part (its first or last one), else null. A year
 * that ends today is not a whole year, and should not be read as one.
 */
export function partialPeriodDates(
  period: { key: string; fromDate: string; toDate: string },
  length: BalanceReportPeriodLength,
): string | null {
  const months = { MONTHLY: 1, BI_MONTHLY: 2, QUARTERLY: 3, SEMI_ANNUALLY: 6, ANNUALLY: 12 }[
    length
  ];
  const startsWhole =
    period.fromDate.endsWith('-01') && (Number(period.fromDate.slice(5, 7)) - 1) % months === 0;
  const endsWhole =
    period.toDate.slice(8, 10) === lastDayOfMonth(period.toDate) &&
    Number(period.toDate.slice(5, 7)) % months === 0;
  if (startsWhole && endsWhole) {
    return null;
  }
  const from = formatTimelessDate(period.fromDate as TimelessDateString);
  const to = formatTimelessDate(period.toDate as TimelessDateString);
  return `${from} – ${to}`;
}
