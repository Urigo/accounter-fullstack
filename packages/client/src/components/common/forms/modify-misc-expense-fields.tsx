import type { ReactElement } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import type { InsertMiscExpenseInput, UpdateMiscExpenseInput } from '../../../gql/schema-types.js';
import { TIMELESS_DATE_REGEX } from '../../../helpers/consts.js';
import { useGetFinancialEntities } from '../../../hooks/use-get-financial-entities.js';
import { t } from '../../../i18n/index.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { ComboBox, CurrencyInput, DatePickerInput, DateTimePickerInput } from '../index.js';

interface Props<T extends boolean> {
  isInsert: T;
  formManager: UseFormReturn<
    InsertMiscExpenseInput | UpdateMiscExpenseInput,
    unknown,
    InsertMiscExpenseInput | UpdateMiscExpenseInput
  >;
}

export const ModifyMiscExpenseFields = ({
  formManager,
  isInsert,
}: Props<boolean>): ReactElement => {
  const { control, setValue } = formManager;

  const { selectableFinancialEntities: financialEntities, fetching: fetchingFinancialEntities } =
    useGetFinancialEntities();

  return (
    <>
      <FormField
        name="creditorId"
        control={control}
        rules={{
          required: isInsert ? t('Required') : undefined,
        }}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Creditor')}</FormLabel>
            <ComboBox
              {...field}
              data={financialEntities}
              value={field.value ?? undefined}
              disabled={fetchingFinancialEntities}
              placeholder={t('Select creditor')}
              formPart
            />
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        name="debtorId"
        control={control}
        rules={{
          required: isInsert ? t('Required') : undefined,
        }}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Debtor')}</FormLabel>
            <ComboBox
              {...field}
              data={financialEntities}
              value={field.value ?? undefined}
              disabled={fetchingFinancialEntities}
              placeholder={t('Select debtor')}
              formPart
            />
            <FormMessage />
          </FormItem>
        )}
      />
      <Controller
        name="amount"
        control={control}
        rules={{
          required: isInsert ? t('Required') : undefined,
        }}
        render={({ field: amountField, fieldState: amountFieldState }): ReactElement => (
          <Controller
            name="currency"
            control={control}
            rules={{
              required: isInsert ? t('Required') : undefined,
            }}
            render={({
              field: currencyCodeField,
              fieldState: currencyCodeFieldState,
            }): ReactElement => (
              <CurrencyInput
                {...amountField}
                required={isInsert}
                value={amountField.value ?? undefined}
                error={amountFieldState.error?.message || currencyCodeFieldState.error?.message}
                label={t('Amount')}
                currencyCodeProps={{
                  ...currencyCodeField,
                  required: isInsert,
                  label: t('Currency'),
                }}
              />
            )}
          />
        )}
      />
      <FormField
        name="invoiceDate"
        control={control}
        rules={{
          ...(isInsert ? { required: 'Required' } : {}),
          pattern: {
            value: TIMELESS_DATE_REGEX,
            message: t('Date must be in format yyyy-mm-dd'),
          },
        }}
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel htmlFor="misc-expense-invoice-date">{t('Invoice Date')}</FormLabel>
            <FormControl>
              <DatePickerInput
                id="misc-expense-invoice-date"
                required={isInsert}
                onChange={date => {
                  if (date !== field.value) field.onChange(date);
                }}
                value={field.value ?? undefined}
                aria-invalid={!!fieldState.error}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        name="valueDate"
        control={control}
        rules={{
          ...(isInsert ? { required: 'Required' } : {}),
          validate: (value?: Date | null) => {
            if (!value) return true;
            return !Number.isNaN(value.getTime()) || t('Invalid date and time format');
          },
        }}
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel htmlFor="misc-expense-value-date">{t('Value Date')}</FormLabel>
            <FormControl>
              <DateTimePickerInput
                id="misc-expense-value-date"
                value={field.value ?? null}
                onChange={(date?: Date | null): void => {
                  setValue('valueDate', date);
                  field.onChange(date);
                }}
                required={isInsert}
                aria-invalid={!!fieldState.error}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        name="description"
        control={control}
        rules={{
          required: isInsert ? t('Required') : undefined,
        }}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Description')}</FormLabel>
            <FormControl>
              <Input {...field} required={isInsert} value={field.value ?? undefined} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  );
};
