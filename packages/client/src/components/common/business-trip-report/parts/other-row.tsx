import { useState, type ReactElement } from 'react';
import { Check, Edit } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { BusinessTripReportOtherRowFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import {
  BusinessTripExpenseCategories,
  type UpdateBusinessTripOtherExpenseInput,
} from '../../../../gql/schema-types.js';
import { schoolMonthsLabel } from '../../../../helpers/business-trips.js';
import { useUpdateBusinessTripOtherExpense } from '../../../../hooks/use-update-business-trip-other-expense.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormMessage } from '../../../ui/form.js';
import { Input } from '../../../ui/input.js';
import { Switch } from '../../../ui/switch.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import { Tooltip } from '../../index.js';
import { CategorizeIntoExistingExpense } from '../buttons/categorize-into-existing-expense.js';
import { DeleteBusinessTripExpense } from '../buttons/delete-business-trip-expense.js';
import { MoveExpense } from '../buttons/move-expense.js';
import { CoreExpenseRow } from './core-expense-row.js';
import { EducationMonths } from './education-months.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportOtherRowFields on BusinessTripOtherExpense {
    id
    isFromEmployeeExpense
    canChangeCategory
    ...BusinessTripReportCoreExpenseRowFields
    payedByEmployee
    description
    deductibleExpense
    educationChildMonths
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportOtherRowFieldsFragmentDoc>;
  businessTripId: string;
  /** whether the trip is long enough for the school of children to be recognised */
  isLongStay: boolean;
  onChange: () => void;
}

export const OtherRow = ({ data, businessTripId, isLongStay, onChange }: Props): ReactElement => {
  const otherExpense = getFragmentData(BusinessTripReportOtherRowFieldsFragmentDoc, data);
  const [isEditMode, setIsEditMode] = useState(false);

  const form = useForm<UpdateBusinessTripOtherExpenseInput>({
    defaultValues: {
      id: otherExpense.id,
      businessTripId,
    },
  });
  const { control, handleSubmit } = form;

  const { updateBusinessTripOtherExpense, fetching: updatingInProcess } =
    useUpdateBusinessTripOtherExpense();

  const onSubmit: SubmitHandler<UpdateBusinessTripOtherExpenseInput> = data => {
    updateBusinessTripOtherExpense({ fields: data }).then(() => {
      onChange?.();
      setIsEditMode(false);
    });
  };

  return (
    <Form {...form}>
      <TableRow key={otherExpense.id}>
        <CoreExpenseRow
          data={otherExpense}
          isEditMode={isEditMode}
          control={control}
          businessTripId={businessTripId}
          onChange={onChange}
        />

        <TableCell>
          <form
            id={`form ${otherExpense.id}`}
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-2"
          >
            {isEditMode ? (
              <>
                <FormField
                  name="description"
                  control={control}
                  defaultValue={otherExpense.description}
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <Input
                          form={`form ${otherExpense.id}`}
                          {...field}
                          value={field.value ?? undefined}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {(isLongStay || otherExpense.educationChildMonths != null) && (
                  <EducationMonths
                    control={control}
                    defaultValue={otherExpense.educationChildMonths}
                    form={`form ${otherExpense.id}`}
                  />
                )}
              </>
            ) : (
              <>
                <div className={otherExpense.description ? undefined : 'text-red-500'}>
                  {otherExpense.description ?? t('Missing')}
                </div>
                {otherExpense.educationChildMonths != null && (
                  <div className="text-xs text-muted-foreground">
                    {schoolMonthsLabel(otherExpense.educationChildMonths)}
                  </div>
                )}
              </>
            )}
          </form>
        </TableCell>
        <TableCell>
          <div className="flex flex-col gap-2 justify-center">
            {isEditMode ? (
              <FormField
                name="deductibleExpense"
                control={form.control}
                defaultValue={otherExpense.deductibleExpense}
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Switch
                        form={`form ${otherExpense.id}`}
                        checked={field.value === true}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            ) : (
              <div className={otherExpense.deductibleExpense ? undefined : 'text-red-500'}>
                {otherExpense.deductibleExpense === true
                  ? t('Yes')
                  : otherExpense.deductibleExpense === false
                    ? t('No')
                    : t('Missing')}
              </div>
            )}
          </div>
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
                form={`form ${otherExpense.id}`}
                variant="outline"
                size="icon"
                className="size-7.5 text-green-500"
              >
                <Check className="size-5" />
              </Button>
            </Tooltip>
          )}

          <CategorizeIntoExistingExpense
            businessTripExpenseId={otherExpense.id}
            businessTripId={businessTripId}
            onChange={onChange}
          />

          {otherExpense.canChangeCategory && (
            <MoveExpense
              expenseId={otherExpense.id}
              category={BusinessTripExpenseCategories.Other}
              onMoved={onChange}
            />
          )}

          {!otherExpense.isFromEmployeeExpense && (
            <DeleteBusinessTripExpense
              businessTripExpenseId={otherExpense.id}
              onDelete={onChange}
            />
          )}
        </TableCell>
      </TableRow>
    </Form>
  );
};
