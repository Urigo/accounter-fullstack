import { useContext, useEffect, useState, type ReactElement } from 'react';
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
import { inOneLine, t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { UserContext } from '../../../../providers/user-context.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../../ui/form.js';
import { TableCell, TableHead } from '../../../ui/table.js';
import { ComboBox, CurrencyInput, DatePickerInput } from '../../index.js';
import { SplitExpense, splitLines } from '../buttons/split-expense.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportCoreExpenseRowFields on BusinessTripExpense {
    id
    date
    valueDate
    amount {
      formatted
      currency
    }
    paidAmount {
      formatted
      raw
      currency
    }
    employee {
      id
      name
    }
    payedByEmployee
    isFromEmployeeExpense
    companyCost {
      supplier
      reference
    }
    shares {
      attendee {
        id
      }
      portion
    }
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
  /** Left out where the expenses are only shown */
  onChange?: () => void;
}

export const CoreExpenseRow = ({
  data,
  isEditMode = false,
  control,
  businessTripId,
  onChange,
}: Props): ReactElement => {
  const businessTripExpense = getFragmentData(
    BusinessTripReportCoreExpenseRowFieldsFragmentDoc,
    data,
  );

  const [attendees, setAttendees] = useState<Array<{ value: string; label: string }>>([]);
  const { userContext } = useContext(UserContext);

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
  const { amount, paidAmount, companyCost, isFromEmployeeExpense } = businessTripExpense;
  // an expense that the employee sent in is corrected where it was approved
  const canEditPayment =
    isEditMode && businessTripExpense.payedByEmployee && !isFromEmployeeExpense;
  const travellers = attendees.map(({ value, label }) => ({ id: value, name: label }));
  const portions = new Map(
    businessTripExpense.shares.map(({ attendee, portion }) => [attendee.id, portion]),
  );

  return (
    <>
      <TableCell>
        <div className={cn('flex flex-col gap-2 justify-center', canEditPayment && 'min-w-36')}>
          {canEditPayment ? (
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
        {canEditPayment ? (
          <FormField
            name="amount"
            control={control}
            defaultValue={paidAmount?.raw ?? undefined}
            render={({ field: amountField, fieldState: amountFieldState }): ReactElement => (
              <FormField
                name="currency"
                control={control}
                defaultValue={
                  paidAmount?.currency ??
                  (userContext?.context.defaultLocalCurrency as Currency | undefined) ??
                  Currency.Ils
                }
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
          <div className="flex items-center gap-1">
            <div>
              <bdi dir="ltr">{amount?.formatted}</bdi>
              {paidAmount && paidAmount.currency !== amount?.currency && (
                <div className="text-sm text-gray-500">
                  <bdi dir="ltr">{paidAmount.formatted}</bdi>
                </div>
              )}
              {splitLines(travellers, portions).map(line => (
                <div key={line} className="text-sm text-gray-500">
                  <bdi>{line}</bdi>
                </div>
              ))}
            </div>
            {onChange && travellers.length > 1 && (
              <SplitExpense
                expenseId={businessTripExpense.id}
                travellers={travellers}
                portions={portions}
                paid={paidAmount ?? null}
                onSaved={onChange}
              />
            )}
          </div>
        )}
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-2 justify-center">
          {canEditPayment ? (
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
            <div>
              {businessTripExpense.payedByEmployee ? (
                <>
                  <div className={businessTripExpense.employee?.name ? undefined : 'text-red-500'}>
                    {businessTripExpense.employee?.name ?? t('Missing')}
                  </div>
                  {isFromEmployeeExpense && (
                    <Link
                      to={`${ROUTES.EXPENSES.ROOT}?status=all&trip=${businessTripId}`}
                      className="text-sm text-blue-700 hover:underline"
                    >
                      {t('Employee expenses')}
                    </Link>
                  )}
                </>
              ) : (
                <>
                  <div>{t('The company')}</div>
                  <div className="text-sm text-gray-500">
                    {inOneLine([companyCost?.supplier, companyCost?.reference])}
                  </div>
                </>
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
      <TableHead>{t('Paid by')}</TableHead>
      <TableHead>{t('Charges')}</TableHead>
    </>
  );
};
