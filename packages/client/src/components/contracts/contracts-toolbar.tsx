import type { ReactElement } from 'react';
import { Receipt, Search, X } from 'lucide-react';
import { BillingCycle, Product, SubscriptionPlan } from '../../gql/schema-types.js';
import { productName, standardBillingCycle, standardPlan } from '../../helpers/contracts.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { Button } from '../ui/button.js';
import { Input } from '../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.js';
import { VIEWS, type ContractsFilter, type ContractsView } from './contracts-model.js';

const VIEW_LABELS: Record<ContractsView, string> = {
  active: t('Active'),
  attention: t('Needs attention'),
  inactive: t('Inactive'),
  all: t('All'),
};

/** No option of a `Select` may have an empty value. */
const ANY = 'ANY';

function FilterSelect<T extends string>({
  label,
  value,
  options,
  nameOf,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: readonly T[];
  nameOf: (option: T) => string;
  onChange: (value: T | undefined) => void;
}): ReactElement {
  return (
    <Select
      value={value ?? ANY}
      onValueChange={next => onChange(options.find(option => option === next))}
    >
      <SelectTrigger className="w-auto gap-2" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{t('{label}: any', { label })}</SelectItem>
        {options.map(option => (
          <SelectItem key={option} value={option}>
            {nameOf(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type Props = {
  filter: ContractsFilter;
  counts: Record<ContractsView, number>;
  setFilter: (filter: ContractsFilter) => void;
};

/** The views with their counts, the search and the filters. */
export function ContractsToolbar({ filter, counts, setFilter }: Props): ReactElement {
  const narrowed = filter.search || filter.product || filter.plan || filter.billingCycle;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label={t('Show')}
        className="flex max-w-full overflow-x-auto rounded-md border p-0.5"
      >
        {VIEWS.map(view => (
          <button
            key={view}
            type="button"
            aria-pressed={filter.view === view}
            className={cn(
              'rounded-sm px-3 py-1 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring',
              filter.view === view
                ? 'bg-accent font-medium text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
            // Each view has its own order.
            onClick={() => setFilter({ ...filter, view, sort: undefined })}
          >
            {VIEW_LABELS[view]} <span className="tabular-nums opacity-70">{counts[view]}</span>
          </button>
        ))}
      </div>
      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          className="ps-8"
          value={filter.search}
          placeholder={t('Client, PO or remark')}
          aria-label={t('Search contracts')}
          onChange={event => setFilter({ ...filter, search: event.target.value })}
        />
      </div>
      <FilterSelect
        label={t('Product')}
        value={filter.product}
        options={Object.values(Product)}
        nameOf={productName}
        onChange={product => setFilter({ ...filter, product })}
      />
      <FilterSelect
        label={t('Plan')}
        value={filter.plan}
        options={Object.values(SubscriptionPlan)}
        nameOf={standardPlan}
        onChange={plan => setFilter({ ...filter, plan })}
      />
      <FilterSelect
        label={t('Billing')}
        value={filter.billingCycle}
        options={Object.values(BillingCycle)}
        nameOf={standardBillingCycle}
        onChange={billingCycle => setFilter({ ...filter, billingCycle })}
      />
      {narrowed && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setFilter({ view: filter.view, search: '', sort: filter.sort })}
        >
          <X className="size-4" />
          {t('Clear filters')}
        </Button>
      )}
    </div>
  );
}

/** What can be done with the selected rows. It stays in sight, and moves nothing when it appears. */
export function SelectionBar({
  count,
  onClear,
  onIssue,
}: {
  count: number;
  onClear: () => void;
  onIssue: () => void;
}): ReactElement {
  return (
    <div className="sticky bottom-4 z-10 mx-auto flex items-center gap-2 rounded-lg border bg-card px-4 py-2 shadow-lg">
      <span role="status" className="text-sm whitespace-nowrap tabular-nums">
        {t('{count} selected', { count })}
      </span>
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t('Clear')}
      </Button>
      <Button size="sm" onClick={onIssue}>
        <Receipt className="size-4" />
        {t('Issue Documents')}
      </Button>
    </div>
  );
}
