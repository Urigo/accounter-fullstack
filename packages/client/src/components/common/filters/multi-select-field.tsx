import type { ReactElement } from 'react';
import { useWatch, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import {
  NegatableMultiSelect,
  type NegatableMultiSelectOption,
} from '../inputs/negatable-multi-select.js';

/** Stable identity for the "nothing selected" case, so it isn't a fresh array per render. */
const EMPTY_LIST: string[] = [];

type Props<TValues extends FieldValues> = {
  control: Control<TValues>;
  name: FieldPath<TValues>;
  label: string;
  options: NegatableMultiSelectOption[];
  loading?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
};

/**
 * A multi-select bound to a react-hook-form field.
 *
 * Renders from `useWatch` rather than the controller's own value: react-hook-form falls back
 * to the value a field mounted with whenever the stored value is `undefined`, which is exactly
 * what a cleared field holds here (an empty list would read as an active filter). See
 * `charges-filters/use-filter-value.ts`.
 */
export function MultiSelectField<TValues extends FieldValues>({
  control,
  name,
  label,
  options,
  loading,
  placeholder,
  searchPlaceholder,
}: Props<TValues>): ReactElement {
  const value = (useWatch({ control, name }) ?? EMPTY_LIST) as string[];

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }): ReactElement => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <NegatableMultiSelect
              ref={field.ref}
              onBlur={field.onBlur}
              options={options}
              value={value}
              onValueChange={(next): void => field.onChange(next.length ? next : undefined)}
              loading={loading}
              placeholder={placeholder}
              searchPlaceholder={searchPlaceholder}
              aria-label={label}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
