import { useMemo, type ReactElement, type ReactNode } from 'react';
import { useForm, useWatch, type Control, type SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { clearFilterForm } from '../../common/filters/clear-filter-form.js';
import { NONE_OPTION_VALUE } from '../../common/filters/constants.js';
import { MultiSelectField } from '../../common/filters/multi-select-field.js';
import { TriStateField } from '../../common/filters/tri-state-field.js';
import { type NegatableMultiSelectOption } from '../../common/inputs/negatable-multi-select.js';
import { Button } from '../../ui/button.js';
import { DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog.js';
import { Form } from '../../ui/form.js';
import type { TaxCategoriesFilters } from '../table-state.js';
import {
  countActiveFilters,
  filterToFormValues,
  formValuesToFilters,
  taxCategoriesFiltersFormSchema,
  type TaxCategoriesFilterFormValues,
} from './schema.js';

type Props = {
  filter: TaxCategoriesFilters;
  setFilter: (next: TaxCategoriesFilters) => void;
  sortCodeOptions: readonly NegatableMultiSelectOption[];
  irsCodeOptions: readonly NegatableMultiSelectOption[];
  closeModal: () => void;
};

function FilterGroup({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

function ActiveCountLine(): ReactElement {
  const values = useWatch<TaxCategoriesFilterFormValues>();
  const count = countActiveFilters(formValuesToFilters(values ?? {}));
  return (
    <DialogDescription>
      {count
        ? `${count} filter${count === 1 ? '' : 's'} active`
        : 'Narrow the tax categories list. Search by name from the toolbar.'}
    </DialogDescription>
  );
}

export function TaxCategoriesFiltersForm({
  filter,
  setFilter,
  sortCodeOptions,
  irsCodeOptions,
  closeModal,
}: Props): ReactElement {
  const sortOptions = useMemo<NegatableMultiSelectOption[]>(
    () => [{ value: NONE_OPTION_VALUE, label: 'No sort code' }, ...sortCodeOptions],
    [sortCodeOptions],
  );
  const irsOptions = useMemo<NegatableMultiSelectOption[]>(
    () => [{ value: NONE_OPTION_VALUE, label: 'No IRS code' }, ...irsCodeOptions],
    [irsCodeOptions],
  );

  const form = useForm<TaxCategoriesFilterFormValues>({
    resolver: zodResolver(taxCategoriesFiltersFormSchema),
    defaultValues: filterToFormValues(filter),
  });
  const { control, handleSubmit } = form;

  const onSubmit: SubmitHandler<TaxCategoriesFilterFormValues> = values => {
    setFilter({ name: filter.name, ...formValuesToFilters(values) });
    closeModal();
  };

  return (
    <Form {...form}>
      <form onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
        <DialogHeader className="shrink-0 space-y-1 border-b px-5 py-4 text-left">
          <DialogTitle>Filter Tax Categories</DialogTitle>
          <ActiveCountLine />
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <FilterGroup title="Categorization">
            <MultiSelectField
              control={control}
              name="sortCodes"
              label="Sort code"
              options={sortOptions}
              placeholder="Any sort code"
              searchPlaceholder="Search sort codes..."
            />
            <MultiSelectField
              control={control}
              name="irsCodes"
              label="IRS code"
              options={irsOptions}
              placeholder="Any IRS code"
              searchPlaceholder="Search IRS codes..."
            />
          </FilterGroup>

          <FilterGroup title="Status">
            <div className="divide-y rounded-lg border">
              <TriStateField control={control} name="taxExcluded" label="Tax excluded" />
              <TriStateField control={control} name="usedByBusinesses" label="Used by businesses" />
            </div>
          </FilterGroup>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-secondary/30 px-5 py-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(): void => clearFilterForm(form)}
          >
            Clear all
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={closeModal}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Apply
            </Button>
          </div>
        </div>
      </form>
    </Form>
  );
}
