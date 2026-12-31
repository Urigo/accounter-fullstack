import { useState, type ReactElement } from 'react';
import { Check, Edit } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { BusinessTripReportTravelAndSubsistenceRowFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import {
  BusinessTripExpenseCategories,
  type UpdateBusinessTripTravelAndSubsistenceExpenseInput,
} from '../../../../gql/schema-types.js';
import { useUpdateBusinessTripTravelAndSubsistenceExpense } from '../../../../hooks/use-update-business-trip-travel-and-subsistence-expense.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormMessage } from '../../../ui/form.js';
import { Input } from '../../../ui/input.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import { Tooltip } from '../../index.js';
import { CategorizeIntoExistingExpense } from '../buttons/categorize-into-existing-expense.js';
import { DeleteBusinessTripExpense } from '../buttons/delete-business-trip-expense.js';
import { MoveExpense } from '../buttons/move-expense.js';
import { CoreExpenseRow } from './core-expense-row.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportTravelAndSubsistenceRowFields on BusinessTripTravelAndSubsistenceExpense {
    id
    isFromEmployeeExpense
    canChangeCategory
    ...BusinessTripReportCoreExpenseRowFields
    payedByEmployee
    expenseType
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportTravelAndSubsistenceRowFieldsFragmentDoc>;
  businessTripId: string;
  onChange: () => void;
}

export const TravelAndSubsistenceRow = ({
  data,
  businessTripId,
  onChange,
}: Props): ReactElement => {
  const travelAndSubsistenceExpense = getFragmentData(
    BusinessTripReportTravelAndSubsistenceRowFieldsFragmentDoc,
    data,
  );
  const [isEditMode, setIsEditMode] = useState(false);

  const form = useForm<UpdateBusinessTripTravelAndSubsistenceExpenseInput>({
    defaultValues: {
      id: travelAndSubsistenceExpense.id,
      businessTripId,
    },
  });
  const { control, handleSubmit } = form;

  const { updateBusinessTripTravelAndSubsistenceExpense, fetching: updatingInProcess } =
    useUpdateBusinessTripTravelAndSubsistenceExpense();

  const onSubmit: SubmitHandler<UpdateBusinessTripTravelAndSubsistenceExpenseInput> = data => {
    updateBusinessTripTravelAndSubsistenceExpense({ fields: data }).then(() => {
      onChange?.();
      setIsEditMode(false);
    });
  };

  return (
    <Form {...form}>
      <TableRow key={travelAndSubsistenceExpense.id}>
        <CoreExpenseRow
          data={travelAndSubsistenceExpense}
          isEditMode={isEditMode}
          control={control}
          businessTripId={businessTripId}
          onChange={onChange}
        />

        <TableCell>
          <form id={`form ${travelAndSubsistenceExpense.id}`} onSubmit={handleSubmit(onSubmit)}>
            {isEditMode ? (
              <FormField
                name="expenseType"
                control={control}
                defaultValue={travelAndSubsistenceExpense.expenseType}
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Input
                        form={`form ${travelAndSubsistenceExpense.id}`}
                        {...field}
                        value={field.value ?? undefined}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <div className={travelAndSubsistenceExpense.expenseType ? undefined : 'text-red-500'}>
                {travelAndSubsistenceExpense.expenseType ?? t('Missing')}
              </div>
            )}
          </form>
        </TableCell>
        <TableCell>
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
                form={`form ${travelAndSubsistenceExpense.id}`}
                variant="outline"
                size="icon"
                className="size-7.5 text-green-500"
              >
                <Check className="size-5" />
              </Button>
            </Tooltip>
          )}

          <CategorizeIntoExistingExpense
            businessTripExpenseId={travelAndSubsistenceExpense.id}
            businessTripId={businessTripId}
            onChange={onChange}
          />

          {travelAndSubsistenceExpense.canChangeCategory && (
            <MoveExpense
              expenseId={travelAndSubsistenceExpense.id}
              category={BusinessTripExpenseCategories.TravelAndSubsistence}
              onMoved={onChange}
            />
          )}

          {!travelAndSubsistenceExpense.isFromEmployeeExpense && (
            <DeleteBusinessTripExpense
              businessTripExpenseId={travelAndSubsistenceExpense.id}
              onDelete={onChange}
            />
          )}
        </TableCell>
      </TableRow>
    </Form>
  );
};
