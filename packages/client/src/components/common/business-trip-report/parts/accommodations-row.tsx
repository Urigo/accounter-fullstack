import { useState, type ReactElement } from 'react';
import { Check, Edit } from 'lucide-react';
import { useForm, type Control, type SubmitHandler } from 'react-hook-form';
import { BusinessTripReportAccommodationsRowFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import {
  BusinessTripExpenseCategories,
  type UpdateBusinessTripAccommodationsExpenseInput,
  type UpdateBusinessTripFlightsExpenseInput,
} from '../../../../gql/schema-types.js';
import { CountryCode } from '../../../../helpers/countries.js';
import { useUpdateBusinessTripAccommodationsExpense } from '../../../../hooks/use-update-business-trip-accommodations-expense.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormMessage } from '../../../ui/form.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import { ComboBox, NumberInput, Tooltip } from '../../index.js';
import { CategorizeIntoExistingExpense } from '../buttons/categorize-into-existing-expense.js';
import { DeleteBusinessTripExpense } from '../buttons/delete-business-trip-expense.js';
import { MoveExpense } from '../buttons/move-expense.js';
import { AttendeesStayInput } from './attendee-stay-input.js';
import { CoreExpenseRow } from './core-expense-row.js';
import { MissingDetail } from './missing-detail.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportAccommodationsRowFields on BusinessTripAccommodationExpense {
    id
    isFromEmployeeExpense
    canChangeCategory
    ...BusinessTripReportCoreExpenseRowFields
    amount {
      raw
    }
    payedByEmployee
    country {
      id
      name
    }
    nightsCount
    attendeesStay {
      id
      attendee {
        id
        name
      }
      nightsCount
    }
  }
`;

const countries = Object.entries(CountryCode).map(([label, value]) => ({ value, label }));

interface Props {
  data: FragmentType<typeof BusinessTripReportAccommodationsRowFieldsFragmentDoc>;
  businessTripId: string;
  onChange?: () => void;
}

export const AccommodationsRow = ({ data, businessTripId, onChange }: Props): ReactElement => {
  const accommodationExpense = getFragmentData(
    BusinessTripReportAccommodationsRowFieldsFragmentDoc,
    data,
  );
  const [isEditMode, setIsEditMode] = useState(false);

  const formManager = useForm<UpdateBusinessTripAccommodationsExpenseInput>({
    defaultValues: {
      id: accommodationExpense.id,
      businessTripId,
      attendeesStay: accommodationExpense.attendeesStay.map(attendeeStay => ({
        attendeeId: attendeeStay.id,
        nightsCount: attendeeStay.nightsCount,
      })),
    },
  });
  const { control, handleSubmit } = formManager;

  const { updateBusinessTripAccommodationsExpense, fetching: updatingInProcess } =
    useUpdateBusinessTripAccommodationsExpense();

  const onSubmit: SubmitHandler<UpdateBusinessTripAccommodationsExpenseInput> = data => {
    updateBusinessTripAccommodationsExpense({ fields: data }).then(() => {
      onChange?.();
      setIsEditMode(false);
    });
  };

  return (
    <Form {...formManager}>
      <TableRow key={accommodationExpense.id}>
        <CoreExpenseRow
          data={accommodationExpense}
          isEditMode={isEditMode}
          control={control as unknown as Control<UpdateBusinessTripFlightsExpenseInput, unknown>}
          businessTripId={businessTripId}
          onChange={onChange}
        />

        <TableCell>
          <form id={`form ${accommodationExpense.id}`} onSubmit={handleSubmit(onSubmit)}>
            {isEditMode ? (
              <FormField
                name="country"
                control={control}
                defaultValue={accommodationExpense.country?.id ?? undefined}
                render={({ field }) => (
                  <FormItem>
                    <ComboBox
                      form={`form ${accommodationExpense.id}`}
                      onChange={field.onChange}
                      data={countries}
                      value={field.value ?? null}
                      placeholder={t('Select country')}
                      formPart
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              (accommodationExpense.country?.name ?? (
                <MissingDetail amount={accommodationExpense.amount} />
              ))
            )}
          </form>
        </TableCell>
        <TableCell>
          <div className="flex flex-col gap-2 justify-center">
            {isEditMode ? (
              <FormField
                name="nightsCount"
                control={control}
                defaultValue={accommodationExpense.nightsCount}
                render={({ field }): ReactElement => (
                  <FormItem>
                    <FormControl>
                      <NumberInput
                        {...field}
                        value={field.value ?? undefined}
                        form={`form ${accommodationExpense.id}`}
                        hideControls
                        decimalScale={0}
                        thousandSeparator=","
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <div>
                {accommodationExpense.nightsCount || (
                  <MissingDetail amount={accommodationExpense.amount} />
                )}
              </div>
            )}
          </div>
        </TableCell>
        <TableCell>
          {isEditMode ? (
            <AttendeesStayInput
              formManager={formManager}
              attendeesStayPath="attendeesStay"
              businessTripId={businessTripId}
            />
          ) : (
            <ul className="list-disc list-inside">
              {accommodationExpense.attendeesStay?.length ? (
                accommodationExpense.attendeesStay.map(attendeeStay => (
                  <li key={attendeeStay.id}>
                    {attendeeStay.attendee.name} ({attendeeStay.nightsCount})
                  </li>
                ))
              ) : (
                <li className="list-none text-sm">
                  <MissingDetail amount={accommodationExpense.amount} />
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
                    form={`form ${accommodationExpense.id}`}
                    variant="outline"
                    size="icon"
                    className="size-7.5 text-green-500"
                  >
                    <Check className="size-5" />
                  </Button>
                </Tooltip>
              )}

              <CategorizeIntoExistingExpense
                businessTripExpenseId={accommodationExpense.id}
                businessTripId={businessTripId}
                onChange={onChange}
              />

              {accommodationExpense.canChangeCategory && (
                <MoveExpense
                  expenseId={accommodationExpense.id}
                  category={BusinessTripExpenseCategories.Accommodation}
                  onMoved={onChange}
                />
              )}

              {!accommodationExpense.isFromEmployeeExpense && (
                <DeleteBusinessTripExpense
                  businessTripExpenseId={accommodationExpense.id}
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
