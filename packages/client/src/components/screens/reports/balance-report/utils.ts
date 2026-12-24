import { format, startOfMonth, subMonths } from 'date-fns';
import {
  formatMonthYear,
  formatTimelessDate,
  type TimelessDateString,
} from '../../../../helpers/dates.js';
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
};

/** Whether the report counts only some counterparties or tags. */
export const hasPartyFilter = (filter: BalanceReportFilter): boolean =>
  [
    filter.includedCounterparties,
    filter.excludedCounterparties,
    filter.includedTags,
    filter.excludedTags,
  ].some(ids => ids.length > 0);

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
    includedCounterparties: [],
    excludedCounterparties: [],
    includedAccounts: [],
    excludedAccounts: [],
    includedTags: [],
    excludedTags: [],
  };
}

const readIds = (value: string | null): string[] => value?.split(',').filter(Boolean) ?? [];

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
  filter.businessId = searchParams.get('business') ?? undefined;
  filter.includeInternalTransfers = searchParams.get('ownTransfers') === 'show';
  if (searchParams.has('ownAccounts')) {
    filter.internalBusinessIds = readIds(searchParams.get('ownAccounts'));
  }
  for (const list of LIST_FILTERS) {
    filter[list] = readIds(searchParams.get(LIST_PARAMS[list]));
  }
  return filter;
}

/** The report's address: only what differs from the default report is in it. */
export function balanceReportHref(filter: BalanceReportFilter, openPeriod?: string | null): string {
  const defaults = defaultBalanceReportFilter();
  // Commas between ids stay as they are, which keeps the address readable.
  const params: string[] = [];
  const add = (name: string, value: string) =>
    params.push(`${name}=${encodeURIComponent(value).replaceAll('%2C', ',')}`);
  if (filter.businessId) {
    add('business', filter.businessId);
  }
  if (filter.fromDate !== defaults.fromDate) {
    add('from', filter.fromDate);
  }
  if (filter.toDate !== defaults.toDate) {
    add('to', filter.toDate);
  }
  if (filter.period !== defaults.period) {
    add('period', filter.period.toLowerCase().replace('_', '-'));
  }
  if (filter.includeInternalTransfers) {
    add('ownTransfers', 'show');
  } else if (filter.internalBusinessIds) {
    add('ownAccounts', filter.internalBusinessIds.join(','));
  }
  for (const list of LIST_FILTERS) {
    if (filter[list].length > 0) {
      add(LIST_PARAMS[list], filter[list].join(','));
    }
  }
  if (openPeriod) {
    add(OPEN_PERIOD_PARAM, openPeriod);
  }
  return `/reports/balance${params.length > 0 ? `?${params.join('&')}` : ''}`;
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
  let old: Record<string, unknown>;
  try {
    old = (JSON.parse(decodeURIComponent(param)) ?? {}) as Record<string, unknown>;
  } catch {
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

/** What the filter leaves out or narrows to, in words, for the line above the report. */
export function describeBalanceReportFilter(filter: BalanceReportFilter): string[] {
  const count = (list: ListFilter, one: string, many: (count: number) => string): string[] => {
    const { length } = filter[list];
    return length === 0 ? [] : [length === 1 ? one : many(length)];
  };
  return [
    ...(filter.includeInternalTransfers
      ? [t('Counting transfers between own accounts')]
      : filter.internalBusinessIds
        ? [t('Own accounts chosen by hand')]
        : []),
    ...count('includedCounterparties', t('Only 1 counterparty'), count =>
      t('Only {count} counterparties', { count }),
    ),
    ...(filter.includedCounterparties.length > 0
      ? []
      : count('excludedCounterparties', t('Without 1 counterparty'), count =>
          t('Without {count} counterparties', { count }),
        )),
    ...count('includedAccounts', t('Only 1 account'), count =>
      t('Only {count} accounts', { count }),
    ),
    ...(filter.includedAccounts.length > 0
      ? []
      : count('excludedAccounts', t('Without 1 account'), count =>
          t('Without {count} accounts', { count }),
        )),
    ...count('includedTags', t('Only 1 tag'), count => t('Only {count} tags', { count })),
    ...(filter.includedTags.length > 0
      ? []
      : count('excludedTags', t('Without 1 tag'), count => t('Without {count} tags', { count }))),
  ];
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
