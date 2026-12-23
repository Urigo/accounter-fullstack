import { type ReactElement } from 'react';
import { useWatch, type UseFormReturn } from 'react-hook-form';
import type { InsertTaxCategoryInput, UpdateTaxCategoryInput } from '../../../gql/graphql.js';
import { dirtyFieldMarker } from '../../../helpers/index.js';
import { formatIrsCode, shouldClearIrsCodeOnSortCodeChange } from '../../../helpers/irs-codes.js';
import { useGetSortCodes } from '../../../hooks/use-get-sort-codes.js';
import { t } from '../../../i18n/index.js';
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
import { IrsCodeSourceNote } from '../inputs/irs-code-source-note.js';
import { SortCodeSelect } from '../inputs/sort-code-select.js';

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
          minLength: { value: 2, message: t('Must be at least 2 characters') },
        }}
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('Name')}</FormLabel>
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
            <FormLabel>{t('Sort Code')}</FormLabel>
            <FormControl>
              <SortCodeSelect
                ownerId={ownerId}
                value={field.value}
                onChange={(value, sortCode) => {
                  // `selectedSortCode` is still the sort code being replaced
                  if (
                    shouldClearIrsCodeOnSortCodeChange({
                      irsCode,
                      previousDefaultIrsCode: selectedSortCode?.defaultIrsCode,
                      nextDefaultIrsCode: sortCode?.defaultIrsCode,
                    })
                  ) {
                    setValue('irsCode', null, { shouldDirty: true });
                  }
                  field.onChange(value);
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
            <FormLabel>{t('IRS Code')}</FormLabel>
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
                    : t('Sort code default: {code}', {
                        code: formatIrsCode(selectedSortCode.defaultIrsCode),
                      })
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
              <FormLabel>{t('Tax excluded category')}</FormLabel>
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
              <FormLabel>{t('Revalue at year-end')}</FormLabel>
              <FormDescription>
                {t(
                  "The year-end exchange revaluation charge revalues this category's foreign-currency balance, as it does the accounts'.",
                )}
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
                <FormLabel>{t('Active')}</FormLabel>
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
