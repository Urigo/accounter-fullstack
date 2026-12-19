import type { ReactElement } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { AddSortCodeMutationVariables } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { NumberInput } from '../index.js';
import { IrsCodeSelect } from '../inputs/irs-code-select.js';
import type { EditSortCodeVariables } from '../modals/edit-sort-code.js';

type ModalProps<T extends boolean> = {
  isInsert: T;
  formManager: UseFormReturn<
    T extends true ? AddSortCodeMutationVariables : EditSortCodeVariables,
    unknown,
    T extends true ? AddSortCodeMutationVariables : EditSortCodeVariables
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
    </>
  );
}
