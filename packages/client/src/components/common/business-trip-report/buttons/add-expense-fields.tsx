import { useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { type Control } from 'react-hook-form';
import { toast } from 'sonner';
import { useQuery } from 'urql';
import { AttendeesByBusinessTripDocument, Currency } from '../../../../gql/graphql.js';
import type { AddBusinessTripTravelAndSubsistenceExpenseInput } from '../../../../gql/schema-types.js';
import { TIMELESS_DATE_REGEX } from '../../../../helpers/index.js';
import { t } from '../../../../i18n/index.js';
import { UserContext } from '../../../../providers/user-context.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../../ui/form.js';
import { ComboBox, CurrencyInput, DatePickerInput } from '../../index.js';

export type AddBusinessTripExpenseInput = Omit<
  AddBusinessTripTravelAndSubsistenceExpenseInput,
  'expenseType'
>;

type ModalProps = {
  businessTripId: string;
  control: Control<AddBusinessTripExpenseInput, unknown>;
  setFetching: (fetching: boolean) => void;
};

export function AddExpenseFields({
  businessTripId,
  control,
  setFetching,
}: ModalProps): ReactElement {
  const [attendees, setAttendees] = useState<Array<{ value: string; label: string }>>([]);
  const [{ data, fetching: fetchingAttendees, error }] = useQuery({
    query: AttendeesByBusinessTripDocument,
    variables: { businessTripId },
  });
  const { userContext } = useContext(UserContext);

  // On every new data fetch, reorder results by name
  useEffect(() => {
    if (data?.businessTrip?.attendees.length) {
      setAttendees(
        data.businessTrip.attendees
          .map(attendee => ({
            value: attendee.id,
            label: attendee.name,
          }))
          .sort((a, b) => (a.label > b.label ? 1 : -1)),
      );
    }
  }, [data, setAttendees]);

  useEffect(() => {
    setFetching(fetchingAttendees);
  }, [setFetching, fetchingAttendees]);

  useEffect(() => {
    if (error) {
      toast.error(t('Error'), {
        description: t('Oops, we have an error fetching attendees'),
      });
    }
  }, [error]);

  const ledgerLock = useMemo(() => userContext?.context.ledgerLock, [userContext]);

  return (
    <>
      <FormField
        name="date"
        control={control}
        rules={{
          min: ledgerLock
            ? {
                value: ledgerLock,
                message: t('Date must be after {date}', { date: ledgerLock }),
              }
            : undefined,
          pattern: {
            value: TIMELESS_DATE_REGEX,
            message: t('Date must be in format yyyy-mm-dd'),
          },
        }}
        render={({ field, fieldState }): ReactElement => (
          <FormItem>
            <FormLabel htmlFor="expense-date">{t('Date')}</FormLabel>
            <FormControl>
              <DatePickerInput
                id="expense-date"
                data-autofocus
                value={field.value ?? undefined}
                onChange={date => {
                  if (date !== field.value) field.onChange(date);
                }}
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
          pattern: {
            value: TIMELESS_DATE_REGEX,
            message: t('Date must be in format yyyy-mm-dd'),
          },
          min: ledgerLock
            ? {
                value: ledgerLock,
                message: t('Date must be after {date}', { date: ledgerLock }),
              }
            : undefined,
        }}
        render={({ field, fieldState }): ReactElement => (
          <FormItem>
            <FormLabel htmlFor="expense-value-date">{t('Value Date')}</FormLabel>
            <FormControl>
              <DatePickerInput
                id="expense-value-date"
                value={field.value ?? undefined}
                onChange={date => {
                  if (date !== field.value) field.onChange(date);
                }}
                aria-invalid={!!fieldState.error}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        name="amount"
        control={control}
        render={({ field: amountField, fieldState: amountFieldState }): ReactElement => (
          <FormField
            name="currency"
            control={control}
            defaultValue={
              (userContext?.context.defaultLocalCurrency as Currency | undefined) ?? Currency.Ils
            }
            render={({
              field: currencyCodeField,
              fieldState: currencyCodeFieldState,
            }): ReactElement => (
              <CurrencyInput
                {...amountField}
                value={amountField.value ?? undefined}
                error={amountFieldState.error?.message || currencyCodeFieldState.error?.message}
                label={t('Amount')}
                currencyCodeProps={{
                  ...currencyCodeField,
                  label: t('Currency'),
                }}
              />
            )}
          />
        )}
      />
      <FormField
        name="employeeBusinessId"
        control={control}
        render={({ field }): ReactElement => (
          <FormItem>
            <FormLabel>{t('Attendee')}</FormLabel>
            <FormControl>
              <ComboBox
                {...field}
                data={attendees}
                value={field.value}
                disabled={fetchingAttendees}
                placeholder={t('Scroll to see all options')}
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
