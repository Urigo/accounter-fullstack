import { useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import type { AddBusinessTripOtherExpenseInput } from '../../../../gql/schema-types.js';
import { useAddBusinessTripOtherExpense } from '../../../../hooks/use-add-business-trip-other-expense.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../ui/form.js';
import { Input } from '../../../ui/input.js';
import { LoadingOverlay } from '../../../ui/overlay.js';
import { Switch } from '../../../ui/switch.js';
import { PopUpModal, Tooltip } from '../../index.js';
import { EducationMonths } from '../parts/education-months.js';
import { AddExpenseFields } from './add-expense-fields.js';

export function AddOtherExpense(props: {
  businessTripId: string;
  /** whether the trip is long enough for the school of children to be recognised */
  isLongStay: boolean;
  onAdd?: () => void;
}): ReactElement {
  const { businessTripId, isLongStay, onAdd } = props;
  const [opened, setOpened] = useState(false);

  return (
    <>
      <Tooltip asChild content={t('Add Other Expense')}>
        <Button
          aria-label={t('Add Other Expense')}
          variant="outline"
          size="icon"
          className="size-7.5"
          onClick={(event): void => {
            event.stopPropagation();
            setOpened(true);
          }}
        >
          <Plus className="size-5" />
        </Button>
      </Tooltip>
      {opened && (
        <ModalContent
          businessTripId={businessTripId}
          isLongStay={isLongStay}
          opened={opened}
          close={() => setOpened(false)}
          onAdd={onAdd}
        />
      )}
    </>
  );
}

type ModalProps = {
  opened: boolean;
  close: () => void;
  onAdd?: () => void;
  businessTripId: string;
  isLongStay: boolean;
};

function ModalContent({
  businessTripId,
  isLongStay,
  opened,
  close,
  onAdd,
}: ModalProps): ReactElement {
  const form = useForm<AddBusinessTripOtherExpenseInput>({
    defaultValues: { businessTripId },
  });
  const { control, handleSubmit } = form;
  const [fetching, setFetching] = useState(false);

  const { addBusinessTripOtherExpense, fetching: addingInProcess } =
    useAddBusinessTripOtherExpense();

  const onSubmit: SubmitHandler<AddBusinessTripOtherExpenseInput> = data => {
    addBusinessTripOtherExpense({ fields: data }).then(() => {
      onAdd?.();
      close();
    });
  };

  return (
    <PopUpModal opened={opened} onClose={close} withCloseButton title={t('Add Other Expense')}>
      <Form {...form}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
          <AddExpenseFields
            businessTripId={businessTripId}
            control={control}
            setFetching={setFetching}
          />

          <FormField
            name="description"
            control={control}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Description')}</FormLabel>
                <FormControl>
                  <Input {...field} value={field.value ?? undefined} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {isLongStay && <EducationMonths control={control} />}

          <FormField
            control={form.control}
            name="deductibleExpense"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
                <div className="space-y-0.5">
                  <FormLabel>{t('Deductible Expense')}</FormLabel>
                </div>
                <FormControl>
                  <Switch checked={field.value === true} onCheckedChange={field.onChange} />
                </FormControl>
              </FormItem>
            )}
          />

          <div className="flex justify-center mt-5 gap-3">
            <Button type="submit">{t('Add')}</Button>
          </div>
        </form>
      </Form>
      <LoadingOverlay visible={addingInProcess || fetching} blur={1} />
    </PopUpModal>
  );
}
