import type { BillingCycle, Currency, Product, SubscriptionPlan } from '../../gql/schema-types.js';
import type { ContractsOverview_contracts$data } from '../../relay/__generated__/ContractsOverview_contracts.graphql.js';

export type Contract = ContractsOverview_contracts$data[number];

/** A contract that ends within this many days is due for renewal. */
export const RENEWAL_NOTICE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from one `YYYY-MM-DD` date to another, whatever the time zone. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY_MS);
}

/** Why a contract needs someone to look at it. */
export type Attention =
  /** Past its end and still marked active, so a monthly one is still billed. */
  | { kind: 'ended'; days: number }
  /** Ends soon, and no later contract of the client takes over. */
  | { kind: 'ending'; days: number }
  /** No document can be drafted from it. */
  | { kind: 'blocked'; blocker: NonNullable<Contract['issueBlocker']> }
  /** It bills nothing. */
  | { kind: 'zero' };

/** What tells whether a contract needs attention: all that the header reads of one. */
export type ContractTerms = Pick<
  Contract,
  'id' | 'isActive' | 'product' | 'startDate' | 'endDate' | 'issueBlocker'
> & {
  readonly client: Pick<Contract['client'], 'id'>;
  readonly amount: Pick<Contract['amount'], 'raw'>;
};

export type DescribedContract<C extends ContractTerms> = {
  contract: C;
  /** Where today is in the term; a retired contract is `inactive` whatever its dates. */
  stage: 'inactive' | 'upcoming' | 'running' | 'ended';
  /** The contract that takes over when this one ends. */
  renewal: C | undefined;
  attention: Attention[];
};

export type ContractItem = DescribedContract<Contract>;

/** Of the same client and product, it starts later and runs longer: the one that takes over. */
function renewalOf<C extends ContractTerms>(contract: C, contracts: readonly C[]): C | undefined {
  return contracts
    .filter(
      other =>
        other.id !== contract.id &&
        other.isActive &&
        other.client.id === contract.client.id &&
        other.product === contract.product &&
        other.startDate > contract.startDate &&
        other.endDate > contract.endDate,
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
}

/** Each contract, judged against the others: pass all the active ones of the business. */
export function describeContracts<C extends ContractTerms>(
  contracts: readonly C[],
  today: string,
): DescribedContract<C>[] {
  return contracts.map(contract => {
    if (!contract.isActive) {
      return { contract, stage: 'inactive', renewal: undefined, attention: [] };
    }
    const renewal = renewalOf(contract, contracts);
    const daysLeft = daysBetween(today, contract.endDate);
    const attention: Attention[] = [];
    if (daysLeft < 0) {
      attention.push({ kind: 'ended', days: -daysLeft });
    } else if (daysLeft <= RENEWAL_NOTICE_DAYS && !renewal) {
      attention.push({ kind: 'ending', days: daysLeft });
    }
    if (contract.issueBlocker) {
      attention.push({ kind: 'blocked', blocker: contract.issueBlocker });
    }
    if (contract.amount.raw === 0) {
      attention.push({ kind: 'zero' });
    }
    const stage = daysLeft < 0 ? 'ended' : contract.startDate > today ? 'upcoming' : 'running';
    return { contract, stage, renewal, attention };
  });
}

export type CurrencyAmount = { currency: Currency; raw: number };

/** Sums by currency, the largest first: amounts in different currencies are never added up. */
export function sumByCurrency(amounts: readonly CurrencyAmount[]): CurrencyAmount[] {
  const sums = new Map<Currency, number>();
  for (const { currency, raw } of amounts) {
    sums.set(currency, (sums.get(currency) ?? 0) + raw);
  }
  return [...sums]
    .map(([currency, raw]) => ({ currency, raw }))
    .filter(({ raw }) => raw !== 0)
    .sort((a, b) => b.raw - a.raw);
}

export type ContractsSummary = {
  /** Active, less a renewal whose original is still active: the client counts once. */
  current: number;
  /** Of these, how many have not begun. */
  upcoming: number;
  annualValue: CurrencyAmount[];
  monthlyBilling: CurrencyAmount[];
  monthlyCount: number;
  ending: { count: number; annualValue: CurrencyAmount[] };
  /** Contracts with anything to look at, those ending soon among them. */
  attention: number;
};

export function summarizeContracts(items: readonly ContractItem[]): ContractsSummary {
  const renewals = new Set(items.map(({ renewal }) => renewal?.id));
  const current = items.filter(
    ({ contract, stage }) => stage !== 'inactive' && !renewals.has(contract.id),
  );
  const monthly = current.filter(({ contract }) => contract.billingCycle === 'MONTHLY');
  const ending = items.filter(({ attention }) => attention.some(({ kind }) => kind === 'ending'));
  const annualValueOf = (of: readonly ContractItem[]) =>
    sumByCurrency(of.map(({ contract }) => contract.annualValue));
  return {
    current: current.length,
    upcoming: current.filter(({ stage }) => stage === 'upcoming').length,
    annualValue: annualValueOf(current),
    monthlyBilling: sumByCurrency(monthly.map(({ contract }) => contract.amount)),
    monthlyCount: monthly.length,
    ending: { count: ending.length, annualValue: annualValueOf(ending) },
    attention: items.filter(({ attention }) => attention.length > 0).length,
  };
}

export const VIEWS = ['active', 'attention', 'inactive', 'all'] as const;
export type ContractsView = (typeof VIEWS)[number];
export const SORT_KEYS = ['client', 'start', 'end', 'value'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

/** What the list shows. It is kept in the page's address, so a link or a reload shows the same. */
export type ContractsFilter = {
  view: ContractsView;
  search: string;
  product?: Product;
  plan?: SubscriptionPlan;
  billingCycle?: BillingCycle;
  /** Undefined: the order that suits the view. */
  sort?: { by: SortKey; descending: boolean };
};

const oneOf = <T extends string>(value: string | null, options: readonly T[]): T | undefined =>
  options.find(option => option === value);

const PRODUCTS = ['HIVE', 'STELLATE'] as readonly Product[];
const PLANS = ['ENTERPRISE', 'PRO'] as readonly SubscriptionPlan[];
const CYCLES = ['MONTHLY', 'ANNUAL'] as readonly BillingCycle[];

export function readContractsFilter(params: URLSearchParams): ContractsFilter {
  const sort = params.get('sort');
  const by = oneOf(sort?.replace(/^-/, '') ?? null, SORT_KEYS);
  return {
    view: oneOf(params.get('view'), VIEWS) ?? 'active',
    search: params.get('q') ?? '',
    product: oneOf(params.get('product'), PRODUCTS),
    plan: oneOf(params.get('plan'), PLANS),
    billingCycle: oneOf(params.get('cycle'), CYCLES),
    sort: by && { by, descending: sort!.startsWith('-') },
  };
}

/** Only what differs from the page as it opens. */
export function contractsFilterParams(filter: ContractsFilter): URLSearchParams {
  const { view, search, product, plan, billingCycle, sort } = filter;
  const entries: [string, string | undefined][] = [
    ['view', view === 'active' ? undefined : view],
    ['q', search || undefined],
    ['product', product],
    ['plan', plan],
    ['cycle', billingCycle],
    ['sort', sort && `${sort.descending ? '-' : ''}${sort.by}`],
  ];
  return new URLSearchParams(
    entries.filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

/** The view's own order: what ends first on top, and the past the other way around. */
export function sortOf({ view, sort }: ContractsFilter): { by: SortKey; descending: boolean } {
  return sort ?? { by: 'end', descending: view === 'inactive' || view === 'all' };
}

export function isInView({ contract, attention }: ContractItem, view: ContractsView): boolean {
  switch (view) {
    case 'active':
      return contract.isActive;
    case 'attention':
      return attention.length > 0;
    case 'inactive':
      return !contract.isActive;
    case 'all':
      return true;
  }
}

/** Everything but the view, so each view's tab can count what it would show. */
export function matchesFilter({ contract }: ContractItem, filter: ContractsFilter): boolean {
  const words = filter.search.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [contract.client.originalBusiness.name, ...contract.purchaseOrders, contract.remarks]
    .join(' ')
    .toLowerCase();
  return (
    words.every(word => text.includes(word)) &&
    (!filter.product || contract.product === filter.product) &&
    (!filter.plan || contract.plan === filter.plan) &&
    (!filter.billingCycle || contract.billingCycle === filter.billingCycle)
  );
}

const compareBy: Record<SortKey, (a: Contract, b: Contract) => number> = {
  client: (a, b) => a.client.originalBusiness.name.localeCompare(b.client.originalBusiness.name),
  start: (a, b) => a.startDate.localeCompare(b.startDate),
  end: (a, b) => a.endDate.localeCompare(b.endDate),
  // By the number alone within a currency; currencies are kept apart.
  value: (a, b) =>
    a.annualValue.currency === b.annualValue.currency
      ? a.annualValue.raw - b.annualValue.raw
      : b.annualValue.currency.localeCompare(a.annualValue.currency),
};

export function sortContracts(
  items: readonly ContractItem[],
  { by, descending }: { by: SortKey; descending: boolean },
): ContractItem[] {
  return items.toSorted(
    (a, b) =>
      compareBy[by](a.contract, b.contract) * (descending ? -1 : 1) ||
      compareBy.client(a.contract, b.contract) ||
      a.contract.id.localeCompare(b.contract.id),
  );
}

/** The term that follows a contract's: it starts the day after, and runs for as many months. */
export function nextTerm(
  startDate: string,
  endDate: string,
): { startDate: string; endDate: string } {
  const [startYear, startMonth, startDay] = startDate.slice(0, 10).split('-').map(Number);
  const [year, month, day] = endDate.slice(0, 10).split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const months = (next.getUTCFullYear() - startYear) * 12 + (next.getUTCMonth() + 1 - startMonth);
  // Terms are whole months; one that is not is renewed for a year.
  const wholeMonths = next.getUTCDate() === startDay && months > 0 ? months : 12;
  const end = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + wholeMonths, next.getUTCDate() - 1),
  );
  return { startDate: next.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}
