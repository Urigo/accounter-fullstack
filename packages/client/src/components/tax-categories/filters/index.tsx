import { useEffect, useState, type ReactElement } from 'react';
import { ListFilter, Search } from 'lucide-react';
import type { NegatableMultiSelectOption } from '../../common/inputs/negatable-multi-select.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Dialog, DialogContent, DialogTrigger } from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import type { TaxCategoriesFilters } from '../table-state.js';
import { TaxCategoriesFiltersForm } from './filters-form.js';
import { countActiveFilters, hasActiveFilters } from './schema.js';

const NAME_DEBOUNCE_MS = 600;

type Props = {
  filter: TaxCategoriesFilters;
  setFilter: (next: TaxCategoriesFilters) => void;
  sortCodeOptions: readonly NegatableMultiSelectOption[];
  irsCodeOptions: readonly NegatableMultiSelectOption[];
};

/**
 * The tax categories toolbar filters: an inline name search (also matching sort code name/key and
 * effective IRS code) next to a Filters dialog for the rest, like the businesses screen.
 */
export function TaxCategoriesToolbarFilters({
  filter,
  setFilter,
  sortCodeOptions,
  irsCodeOptions,
}: Props): ReactElement {
  const [opened, setOpened] = useState(false);
  const [inputName, setInputName] = useState(filter.name ?? '');
  const activeCount = countActiveFilters(filter);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const name = inputName.trim() || undefined;
      if ((filter.name ?? undefined) !== name) {
        setFilter({ ...filter, name });
      }
    }, NAME_DEBOUNCE_MS);
    return () => {
      clearTimeout(timeout);
    };
  }, [inputName, setFilter, filter]);

  useEffect(() => {
    const name = filter.name ?? '';
    setInputName(current => (current.trim() === name ? current : name));
  }, [filter.name]);

  return (
    <div className="flex flex-row items-center gap-2">
      <div className="relative w-72">
        <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          className="ps-8"
          placeholder="Search name, sort code or IRS code"
          aria-label="Search tax categories"
          value={inputName}
          onChange={event => setInputName(event.target.value)}
        />
      </div>
      <Dialog open={opened} onOpenChange={setOpened}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className="relative">
            <ListFilter />
            Filters
            {activeCount > 0 && (
              <Badge className="absolute -end-1.5 -top-1.5 size-4 justify-center rounded-full p-0 text-xs tabular-nums">
                {activeCount}
              </Badge>
            )}
            {activeCount > 0 && <span className="sr-only">({activeCount} active)</span>}
          </Button>
        </DialogTrigger>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <TaxCategoriesFiltersForm
            filter={filter}
            setFilter={setFilter}
            sortCodeOptions={sortCodeOptions}
            irsCodeOptions={irsCodeOptions}
            closeModal={(): void => setOpened(false)}
          />
        </DialogContent>
      </Dialog>
      {hasActiveFilters(filter) && (
        <Button variant="ghost" size="sm" onClick={(): void => setFilter({})}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
