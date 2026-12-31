import { Fragment, useState, type ReactElement } from 'react';
import { Check, Edit } from 'lucide-react';
import { Controller, useForm, useWatch, type SubmitHandler } from 'react-hook-form';
import { BusinessTripReportFlightsRowFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import {
  BusinessTripExpenseCategories,
  type FlightClass,
  type UpdateBusinessTripFlightsExpenseInput,
} from '../../../../gql/schema-types.js';
import {
  FLIGHT_CLASS_OPTIONS,
  flightClassLabel,
  isRefund,
} from '../../../../helpers/business-trips.js';
import { useUpdateBusinessTripFlightsExpense } from '../../../../hooks/use-update-business-trip-flights-expense.js';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import { Button } from '../../../ui/button.js';
import { Form } from '../../../ui/form.js';
import { Label } from '../../../ui/label.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import { ComboBox, NegatableMultiSelect, Tooltip } from '../../index.js';
import { CategorizeIntoExistingExpense } from '../buttons/categorize-into-existing-expense.js';
import { DeleteBusinessTripExpense } from '../buttons/delete-business-trip-expense.js';
import { MoveExpense } from '../buttons/move-expense.js';
import { BusinessClassPrice } from './business-class-price.js';
import { CoreExpenseRow } from './core-expense-row.js';
import { FlightPathInput } from './flight-path-input.js';
import { MissingDetail } from './missing-detail.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportFlightsRowFields on BusinessTripFlightExpense {
    id
    isFromEmployeeExpense
    canChangeCategory
    payedByEmployee
    ...BusinessTripReportCoreExpenseRowFields
    amount {
      raw
    }
    path
    class
    businessClassPriceUsd
    attendees {
      id
      name
    }
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportFlightsRowFieldsFragmentDoc>;
  businessTripId: string;
  onChange?: () => void;
  attendees: { id: string; name: string }[];
}

export const FlightsRow = ({ data, businessTripId, onChange, attendees }: Props): ReactElement => {
  const flightExpense = getFragmentData(BusinessTripReportFlightsRowFieldsFragmentDoc, data);
  const [isEditMode, setIsEditMode] = useState(false);

  const formManager = useForm<UpdateBusinessTripFlightsExpenseInput>({
    defaultValues: {
      id: flightExpense.id,
      businessTripId,
      attendeeIds: flightExpense.attendees?.map(attendee => attendee.id) ?? [],
      path: flightExpense.path ?? [],
      flightClass: flightExpense.class as FlightClass | null | undefined,
    },
  });
  const { control, handleSubmit } = formManager;
  const chosenClass = useWatch({ control, name: 'flightClass' });

  const { updateBusinessTripFlightsExpense, fetching: updatingInProcess } =
    useUpdateBusinessTripFlightsExpense();

  const onSubmit: SubmitHandler<UpdateBusinessTripFlightsExpenseInput> = data => {
    updateBusinessTripFlightsExpense({ fields: data }).then(() => {
      onChange?.();
      setIsEditMode(false);
    });
  };

  const attendeesData = attendees.map(attendee => ({
    value: attendee.id,
    label: attendee.name,
  }));

  return (
    <Form {...formManager}>
      <TableRow key={flightExpense.id}>
        <CoreExpenseRow
          data={flightExpense}
          isEditMode={isEditMode}
          control={control}
          businessTripId={businessTripId}
          onChange={onChange}
        />

        <TableCell>
          <form id={`form ${flightExpense.id}`} onSubmit={handleSubmit(onSubmit)}>
            <div className="flex flex-col gap-2 justify-center">
              {isEditMode ? (
                <FlightPathInput formManager={formManager} flightPathPath="path" />
              ) : (
                <div className="flex gap-2 items-center">
                  {flightExpense.path?.length ? (
                    flightExpense.path.map((destination, i) => (
                      // Keyed on the fragment, not the inner div: the fragment is what `.map`
                      // returns. The index is the key because a path can repeat a destination,
                      // which is exactly the case the separator below distinguishes.
                      <Fragment key={i}>
                        <div className="font-bold">{destination}</div>
                        {i < flightExpense.path!.length - 1 &&
                          (destination === flightExpense.path![i + 1] ? ' | ' : ' → ')}
                      </Fragment>
                    ))
                  ) : (
                    <div className="font-bold">
                      <MissingDetail amount={flightExpense.amount} />
                    </div>
                  )}
                </div>
              )}
              {isEditMode ? (
                <>
                  <Controller
                    name="flightClass"
                    control={control}
                    render={({ field, fieldState }): ReactElement => (
                      <ComboBox
                        form={`form ${flightExpense.id}`}
                        {...field}
                        data={FLIGHT_CLASS_OPTIONS}
                        value={field.value}
                        label={t('Flight Class')}
                        placeholder={t('Scroll to see all options')}
                        error={fieldState.error?.message}
                      />
                    )}
                  />
                  <BusinessClassPrice
                    control={control}
                    flightClass={chosenClass}
                    defaultValue={flightExpense.businessClassPriceUsd}
                    form={`form ${flightExpense.id}`}
                  />
                </>
              ) : (
                (flightExpense.class || !isRefund(flightExpense.amount)) && (
                  <div className={cn('text-sm', flightExpense.class ? undefined : 'text-red-500')}>
                    {t('Class: {class}', {
                      class: flightClassLabel(flightExpense.class) ?? t('Missing'),
                    })}
                  </div>
                )
              )}
            </div>
          </form>
        </TableCell>
        <TableCell>
          {isEditMode ? (
            <Controller
              name="attendeeIds"
              control={control}
              defaultValue={flightExpense.attendees?.map(attendee => attendee.id) ?? undefined}
              render={({ field, fieldState }): ReactElement => (
                <div>
                  {/*
                  `form` is not carried over: the replacement renders no native form control to
                  associate, and the value reaches submission through react-hook-form either way.
                  The label is a span wired by `aria-labelledby` — the trigger is a div, so
                  `htmlFor` would associate nothing.
                */}
                  <Label asChild className="mb-1">
                    <span id={`flight-attendees-label-${flightExpense.id}`}>{t('Attendees')}</span>
                  </Label>
                  <NegatableMultiSelect
                    ref={field.ref}
                    onBlur={field.onBlur}
                    options={attendeesData}
                    value={field.value ?? []}
                    onValueChange={field.onChange}
                    placeholder={t('Scroll to see all options')}
                    aria-labelledby={`flight-attendees-label-${flightExpense.id}`}
                    aria-invalid={!!fieldState.error}
                  />
                  {fieldState.error?.message ? (
                    <p className="text-destructive mt-1 text-xs">{fieldState.error.message}</p>
                  ) : null}
                </div>
              )}
            />
          ) : (
            <ul className="list-disc list-inside">
              {flightExpense.attendees?.length ? (
                flightExpense.attendees.map(attendee => <li key={attendee.id}>{attendee.name}</li>)
              ) : (
                <li className="list-none text-sm">
                  <MissingDetail amount={flightExpense.amount} />
                </li>
              )}
            </ul>
          )}
        </TableCell>
        <TableCell>
          {onChange && (
            <>
              <Tooltip asChild content={t('Edit')}>
                <Button
                  aria-label={t('Edit')}
                  disabled={updatingInProcess}
                  variant={isEditMode ? 'default' : 'outline'}
                  size="icon"
                  className="size-7.5"
                  onClick={(event): void => {
                    event.stopPropagation();
                    setIsEditMode(curr => !curr);
                  }}
                >
                  <Edit className="size-5" />
                </Button>
              </Tooltip>
              {isEditMode && (
                <Tooltip asChild content={t('Confirm Changes')}>
                  <Button
                    aria-label={t('Confirm Changes')}
                    type="submit"
                    form={`form ${flightExpense.id}`}
                    variant="outline"
                    size="icon"
                    className="size-7.5 text-green-500"
                  >
                    <Check className="size-5" />
                  </Button>
                </Tooltip>
              )}

              <CategorizeIntoExistingExpense
                businessTripExpenseId={flightExpense.id}
                businessTripId={businessTripId}
                onChange={onChange}
              />

              {flightExpense.canChangeCategory && (
                <MoveExpense
                  expenseId={flightExpense.id}
                  category={BusinessTripExpenseCategories.Flight}
                  onMoved={onChange}
                />
              )}

              {!flightExpense.isFromEmployeeExpense && (
                <DeleteBusinessTripExpense
                  businessTripExpenseId={flightExpense.id}
                  onDelete={onChange}
                />
              )}
            </>
          )}
        </TableCell>
      </TableRow>
    </Form>
  );
};
