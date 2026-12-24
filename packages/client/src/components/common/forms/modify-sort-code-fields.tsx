import type { ReactElement } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { SortCodeTaxTreatment } from '../../../gql/graphql.js';
import {
  SORT_CODE_TAX_TREATMENT_DESCRIPTIONS,
  SORT_CODE_TAX_TREATMENT_LABELS,
} from '../../../helpers/sort-code-tax-treatment.js';
import { t } from '../../../i18n/index.js';
import type { UseAddSortCodeMutation } from '../../../relay/__generated__/UseAddSortCodeMutation.graphql.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { NumberInput } from '../index.js';
import { IrsCodeSelect } from '../inputs/irs-code-select.js';
import type { EditSortCodeVariables } from '../modals/edit-sort-code.js';

/** The select's value for "no tax treatment" (a select item cannot have an empty value) */
const NO_TAX_TREATMENT = 'NONE';

type ModalProps<T extends boolean> = {
  isInsert: T;
  formManager: UseFormReturn<
    T extends true ? UseAddSortCodeMutation['variables'] : EditSortCodeVariables,
    unknown,
    T extends true ? UseAddSortCodeMutation['variables'] : EditSortCodeVariables
  >;
};

export function ModifySortCodeFields({ isInsert, formManager }: ModalProps<boolean>): ReactElement {
  const { control } = formManager;

  return (
    <>
      <FormField
        name="key"
        control={control}
        disabled={!isInsert}
        rules={{
          required: 'Required',
          validate: {
            positive: value => Number(value) > 0 || t('Key must be a positive number'),
            integer: value => Number.isInteger(Number(value)) || t('Key must be an integer'),
          },
        }}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Key')}</FormLabel>
            <FormControl>
              <NumberInput
                {...field}
                value={field.value ?? undefined}
                hideControls
                decimalScale={0}
                thousandSeparator=""
                required
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        name="name"
        control={control}
        rules={{
          required: 'Required',
          minLength: { value: 2, message: t('Must be at least 2 characters') },
        }}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Name')}</FormLabel>
            <FormControl>
              <Input {...field} value={field.value ?? undefined} required />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        name="defaultIrsCode"
        control={control}
        render={({ field }): ReactElement => (
          <FormItem>
            <FormLabel>{t('Default IRS Code')}</FormLabel>
            <FormControl>
              <IrsCodeSelect
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
                formPart
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      {/* A new sort code gets the tax treatment of its key in the standard chart; change it here */}
      {!isInsert && (
        <FormField
          name="taxTreatment"
          control={control}
          render={({ field }): ReactElement => (
            <FormItem>
              <FormLabel>{t('Tax Treatment')}</FormLabel>
              <Select
                onValueChange={value =>
                  field.onChange(
                    value === NO_TAX_TREATMENT ? null : (value as SortCodeTaxTreatment),
                  )
                }
                value={field.value ?? NO_TAX_TREATMENT}
              >
                <FormControl>
                  <SelectTrigger className="w-full truncate">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={NO_TAX_TREATMENT}>{t('None')}</SelectItem>
                  {Object.values(SortCodeTaxTreatment).map(value => (
                    <SelectItem key={value} value={value}>
                      {SORT_CODE_TAX_TREATMENT_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormDescription>
                {field.value
                  ? SORT_CODE_TAX_TREATMENT_DESCRIPTIONS[field.value]
                  : t('No special treatment in the tax computation.')}
                <span className="mt-1 block">
                  {t(
                    'Changing it changes the tax report, the tax-expense charge and 6111 of every year.',
                  )}
                </span>
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
    </>
  );
}
