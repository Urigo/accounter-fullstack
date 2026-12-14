import { type ReactElement } from 'react';
import { useWatch, type UseFormReturn } from 'react-hook-form';
import type { InsertTaxCategoryInput, UpdateTaxCategoryInput } from '../../../gql/graphql.js';
import { dirtyFieldMarker } from '../../../helpers/index.js';
import { formatIrsCode, getIrsCodeSource } from '../../../helpers/irs-codes.js';
import { useGetSortCodes } from '../../../hooks/use-get-sort-codes.js';
import { Button } from '../../ui/button.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Switch } from '../../ui/switch.js';
import { IrsCodeSelect } from '../inputs/irs-code-select.js';
import { SortCodeSelect, type SortCode } from '../inputs/sort-code-select.js';

type ModalProps<T extends boolean> = {
  isInsert: T;
  formManager: UseFormReturn<
    T extends true ? InsertTaxCategoryInput : UpdateTaxCategoryInput,
    unknown,
    T extends true ? InsertTaxCategoryInput : UpdateTaxCategoryInput
  >;
  setFetching: (fetching: boolean) => void;
  ownerId?: string;
  /** The fields only show the stored values: no action is offered. */
  readOnly?: boolean;
};

function sortCodeLabel(sortCode: Pick<SortCode, 'key' | 'name'>): string {
  return sortCode.name ? `${sortCode.name} (${sortCode.key})` : String(sortCode.key);
}

/**
 * Says where the IRS code comes from. Most tax categories leave it empty and follow their sort
 * code's default IRS code; only a few should override it.
 */
function IrsCodeSourceNote({
  irsCode,
  sortCode,
  onUseDefault,
}: {
  irsCode: number | null | undefined;
  sortCode: SortCode | undefined;
  /** Clears the category's own IRS code, so it follows the sort code's default. */
  onUseDefault?: () => void;
}): ReactElement | null {
  const defaultIrsCode = sortCode?.defaultIrsCode ?? null;
  const source = getIrsCodeSource(irsCode, defaultIrsCode);
  if (!sortCode || source === 'none') {
    return null;
  }
  if (source === 'derived') {
    return (
      <FormDescription data-testid="irs-code-source" data-source={source}>
        Derived from sort code {sortCodeLabel(sortCode)}: {formatIrsCode(defaultIrsCode!)}
      </FormDescription>
    );
  }
  if (source === 'override' && defaultIrsCode == null) {
    return null;
  }
  const redundant = source === 'redundant';
  return (
    <div
      data-testid="irs-code-source"
      data-source={source}
      className={`flex flex-wrap items-center gap-x-2 text-sm ${
        redundant ? 'text-amber-700 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'
      }`}
    >
      <span>
        {redundant
          ? `Redundant override: sort code ${sortCodeLabel(sortCode)} already defaults to this IRS code. Clear it to follow the sort code.`
          : `Overrides the default of sort code ${sortCodeLabel(sortCode)}: ${formatIrsCode(defaultIrsCode!)}`}
      </span>
      {onUseDefault && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 text-inherit underline"
          onClick={onUseDefault}
        >
          {redundant ? 'Clear override' : "Use the sort code's default"}
        </Button>
      )}
    </div>
  );
}

export function ModifyTaxCategoryFields({
  formManager,
  setFetching,
  isInsert,
  ownerId,
  readOnly = false,
}: ModalProps<boolean>): ReactElement {
  const { control, setValue } = formManager;

  // The select fetches the same sort codes: urql sends one request for both.
  const { sortCodes } = useGetSortCodes({ ownerId });
  const [sortCodeKey, irsCode] = useWatch({ control, name: ['sortCode', 'irsCode'] });
  const selectedSortCode =
    sortCodeKey == null
      ? undefined
      : sortCodes.find(sortCode => Number(sortCode.key) === Number(sortCodeKey));

  return (
    <>
      <FormField
        name="name"
        control={control}
        rules={{
          required: 'Required',
          minLength: { value: 2, message: 'Must be at least 2 characters' },
        }}
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>Name</FormLabel>
            <FormControl>
              <Input
                {...field}
                value={field.value ?? undefined}
                required
                className={isInsert ? '' : dirtyFieldMarker(fieldState)}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        name="sortCode"
        control={control}
        render={({ field, fieldState }): ReactElement => (
          <FormItem>
            <FormLabel>Sort Code</FormLabel>
            <FormControl>
              <SortCodeSelect
                ownerId={ownerId}
                value={field.value}
                onChange={(value, sortCode) => {
                  field.onChange(value);
                  // A sort code with a default IRS code replaces the category's own: the category
                  // follows the new default rather than keeping a copy of it.
                  if (sortCode?.defaultIrsCode != null) {
                    setValue('irsCode', null, { shouldDirty: true });
                  }
                }}
                onFetchingChange={setFetching}
                formPart
                triggerClassName={isInsert ? undefined : dirtyFieldMarker(fieldState)}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        name="irsCode"
        control={control}
        render={({ field, fieldState }): ReactElement => (
          <FormItem>
            <FormLabel>IRS Code</FormLabel>
            <FormControl>
              <IrsCodeSelect
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
                formPart
                placeholder={
                  selectedSortCode?.defaultIrsCode == null
                    ? undefined
                    : `Sort code default: ${formatIrsCode(selectedSortCode.defaultIrsCode)}`
                }
                triggerClassName={isInsert ? undefined : dirtyFieldMarker(fieldState)}
              />
            </FormControl>
            <IrsCodeSourceNote
              irsCode={irsCode}
              sortCode={selectedSortCode}
              onUseDefault={
                readOnly ? undefined : () => setValue('irsCode', null, { shouldDirty: true })
              }
            />
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="taxExcluded"
        render={({ field }) => (
          <FormItem className="flex flex-row items-center justify-between">
            <div className="space-y-0.5">
              <FormLabel>Tax excluded category</FormLabel>
            </div>
            <FormControl>
              <Switch onCheckedChange={field.onChange} checked={!!field.value} />
            </FormControl>
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="revalueAtYearEnd"
        render={({ field }) => (
          <FormItem className="flex flex-row items-center justify-between">
            <div className="space-y-0.5">
              <FormLabel>Revalue at year-end</FormLabel>
              <FormDescription>
                The year-end exchange revaluation charge revalues this category&apos;s
                foreign-currency balance, as it does the accounts&apos;.
              </FormDescription>
            </div>
            <FormControl>
              <Switch onCheckedChange={field.onChange} checked={!!field.value} />
            </FormControl>
          </FormItem>
        )}
      />

      {!isInsert && (
        <FormField
          control={control}
          name="isActive"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>Active</FormLabel>
              </div>
              <FormControl>
                <Switch onCheckedChange={field.onChange} checked={!!field.value} />
              </FormControl>
            </FormItem>
          )}
        />
      )}
    </>
  );
}
