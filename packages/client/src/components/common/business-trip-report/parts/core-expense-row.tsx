import { useEffect, useState, type ReactElement } from 'react';
import { type Control } from 'react-hook-form';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { useQuery } from 'urql';
import { ROUTES } from '@/router/routes.js';
import {
  AttendeesByBusinessTripDocument,
  BusinessTripReportCoreExpenseRowFieldsFragmentDoc,
  Currency,
} from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import type { UpdateBusinessTripTravelAndSubsistenceExpenseInput } from '../../../../gql/schema-types.js';
import { TIMELESS_DATE_REGEX } from '../../../../helpers/consts.js';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../../ui/form.js';
import { TableCell, TableHead } from '../../../ui/table.js';
import { ComboBox, CurrencyInput, DatePickerInput } from '../../index.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportCoreExpenseRowFields on BusinessTripExpense {
    id
    date
    valueDate
    amount {
      formatted
      raw
      currency
    }
    employee {
      id
      name
    }
    payedByEmployee
    charges {
      id
    }
  }
`;

export type UpdateBusinessTripExpenseInput = Omit<
  UpdateBusinessTripTravelAndSubsistenceExpenseInput,
  'expenseType'
>;

interface Props {
  data: FragmentType<typeof BusinessTripReportCoreExpenseRowFieldsFragmentDoc>;
  isEditMode: boolean;
  control: Control<UpdateBusinessTripExpenseInput, unknown>;
  businessTripId: string;
}

export const CoreExpenseRow = ({
  data,
  isEditMode = false,
  control,
  businessTripId,
}: Props): ReactElement => {
  const businessTripExpense = getFragmentData(
    BusinessTripReportCoreExpenseRowFieldsFragmentDoc,
    data,
  );

  const [attendees, setAttendees] = useState<Array<{ value: string; label: string }>>([]);

  const [{ data: attendeesData, fetching: fetchingAttendees, error }] = useQuery({
    query: AttendeesByBusinessTripDocument,
    variables: { businessTripId },
  });

  // On every new data fetch, reorder results by name
  useEffect(() => {
    if (attendeesData?.businessTrip?.attendees.length) {
      setAttendees(
        attendeesData.businessTrip.attendees
          .map(attendee => ({
            value: attendee.id,
            label: attendee.name,
          }))
          .sort((a, b) => (a.label > b.label ? 1 : -1)),
      );
    }
  }, [attendeesData, setAttendees]);

  useEffect(() => {
    if (error) {
      toast.error(t('Error'), {
        description: t('Oops, we have an error fetching attendees'),
      });
    }
  }, [error]);

  const linkedChargeIds = Array.from(new Set(businessTripExpense.charges?.map(c => c.id)));

  return (
    <>
      <TableCell>
        <div className="flex flex-col gap-2 justify-center">
          {isEditMode && businessTripExpense.payedByEmployee ? (
            <>
              <FormField
                name="date"
                control={control}
                defaultValue={businessTripExpense.date}
                rules={{
                  pattern: {
                    value: TIMELESS_DATE_REGEX,
                    message: t('Date must be in format yyyy-mm-dd'),
                  },
                }}
                render={({ field, fieldState }): ReactElement => (
                  <FormItem className="h-min">
                    <FormLabel htmlFor={`business-trip-expense-date-${businessTripExpense.id}`}>
                      {t('Date')}
                    </FormLabel>
                    <FormControl>
                      <DatePickerInput
                        id={`business-trip-expense-date-${businessTripExpense.id}`}
                        form={`form ${businessTripExpense.id}`}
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
                defaultValue={businessTripExpense.valueDate}
                rules={{
                  pattern: {
                    value: TIMELESS_DATE_REGEX,
                    message: t('Date must be in format yyyy-mm-dd'),
                  },
                }}
                render={({ field, fieldState }): ReactElement => (
                  <FormItem className="h-min">
                    <FormLabel>{t('Value Date')}</FormLabel>
                    <FormControl>
                      <DatePickerInput
                        form={`form ${businessTripExpense.id}`}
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
            </>
          ) : (
            <>
              {businessTripExpense.date && formatTimelessDate(businessTripExpense.date)}
              <div className="text-sm text-gray-500">
                {businessTripExpense.valueDate && formatTimelessDate(businessTripExpense.valueDate)}
              </div>
            </>
          )}
        </div>
      </TableCell>
      <TableCell>
        {isEditMode && businessTripExpense.payedByEmployee ? (
          <FormField
            name="amount"
            control={control}
            defaultValue={businessTripExpense.amount?.raw ?? undefined}
            render={({ field: amountField, fieldState: amountFieldState }): ReactElement => (
              <FormField
                name="currency"
                control={control}
                defaultValue={businessTripExpense.amount?.currency ?? Currency.Ils}
                render={({
                  field: currencyCodeField,
                  fieldState: currencyCodeFieldState,
                }): ReactElement => (
                  <CurrencyInput
                    form={`form ${businessTripExpense.id}`}
                    {...amountField}
                    value={amountField.value ?? undefined}
                    error={amountFieldState.error?.message || currencyCodeFieldState.error?.message}
                    label={t('Amount')}
                    currencyCodeProps={{
                      ...currencyCodeField,
                      label: t('Currency'),
                      form: `form ${businessTripExpense.id}`,
                    }}
                  />
                )}
              />
            )}
          />
        ) : (
          <div>
            <bdi dir="ltr">{businessTripExpense.amount?.formatted}</bdi>
          </div>
        )}
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-2 justify-center">
          {isEditMode && businessTripExpense.payedByEmployee ? (
            <FormField
              name="employeeBusinessId"
              control={control}
              defaultValue={businessTripExpense.employee?.id}
              render={({ field, fieldState }): ReactElement => (
                <ComboBox
                  form={`form ${businessTripExpense.id}`}
                  {...field}
                  data={attendees}
                  value={field.value}
                  disabled={fetchingAttendees}
                  label={t('Attendee')}
                  placeholder={t('Scroll to see all options')}
                  error={fieldState.error?.message}
                />
              )}
            />
          ) : (
            <div className="flex flex-row gap-2 items-center">
              {businessTripExpense.payedByEmployee && (
                <div className={businessTripExpense.employee?.name ? undefined : 'text-red-500'}>
                  {businessTripExpense.employee?.name ?? t('Missing')}
                </div>
              )}
            </div>
          )}
        </div>
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-2">
          {linkedChargeIds.map(id => (
            <Link
              key={id}
              to={ROUTES.CHARGES.DETAIL(id)}
              target="_blank"
              rel="noreferrer"
              onClick={event => event.stopPropagation()}
              className="inline-flex items-center font-semibold"
            >
              {t('To Charge')}
            </Link>
          ))}
        </div>
      </TableCell>
    </>
  );
};

export const CoreExpenseHeader = (): ReactElement => {
  return (
    <>
      <TableHead>{t('Date')}</TableHead>
      <TableHead>{t('Amount')}</TableHead>
      <TableHead>{t('Payed By Attendee')}</TableHead>
      <TableHead>{t('Charges')}</TableHead>
    </>
  );
};
