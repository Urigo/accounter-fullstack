import { useMemo, type ReactElement } from 'react';
import { X } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { useFilterOptions } from './filter-options.js';
import { filterConditions, type BalanceReportFilter } from './utils.js';

/** What the report is narrowed to, by name. Each can be taken off by itself. */
export function FilterChips({
  filter,
  setFilter,
}: {
  filter: BalanceReportFilter;
  setFilter: (filter: BalanceReportFilter) => void;
}): ReactElement | null {
  const isNarrowed = filterConditions(filter).length > 0;
  // The names come with the filter's own lists; an unfiltered report does not ask for them.
  const { names } = useFilterOptions({ pause: !isNarrowed, quiet: true });
  const conditions = useMemo(() => filterConditions(filter, names), [filter, names]);
  if (!isNarrowed) {
    return null;
  }
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label={t('Filters')}>
      {conditions.map(({ key, label, without }) => (
        <li
          key={key}
          className="inline-flex max-w-full items-center gap-1 rounded-md border py-0.5 ps-2 pe-1 text-xs font-medium"
        >
          <span className="truncate">{label}</span>
          <button
            type="button"
            className="rounded-sm p-0.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('Remove the filter: {filter}', { filter: label })}
            onClick={() => setFilter(without)}
          >
            <X className="size-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}
