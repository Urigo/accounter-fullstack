import { useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { Controller, useForm, useWatch, type SubmitHandler } from 'react-hook-form';
import { useQuery } from 'urql';
import { AttendeesByBusinessTripDocument } from '../../../../gql/graphql.js';
import type { AddBusinessTripFlightsExpenseInput } from '../../../../gql/schema-types.js';
import { FLIGHT_CLASS_OPTIONS } from '../../../../helpers/business-trips.js';
import { useAddBusinessTripFlightsExpense } from '../../../../hooks/use-add-business-trip-flights-expense.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Form } from '../../../ui/form.js';
import { Label } from '../../../ui/label.js';
import { LoadingOverlay } from '../../../ui/overlay.js';
import { ComboBox, NegatableMultiSelect, PopUpModal, Tooltip } from '../../index.js';
import { BusinessClassPrice } from '../parts/business-class-price.js';
import { FlightPathInput } from '../parts/flight-path-input.js';
import { AddExpenseFields } from './add-expense-fields.js';

export function AddFlightExpense(props: {
  businessTripId: string;
  onAdd?: () => void;
}): ReactElement {
  const { businessTripId, onAdd } = props;
  const [opened, setOpened] = useState(false);

  return (
    <>
      <Tooltip asChild content={t('Add Flight Expense')}>
        <Button
          aria-label={t('Add Flight Expense')}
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
};

function ModalContent({ businessTripId, opened, close, onAdd }: ModalProps): ReactElement {
  const formManager = useForm<AddBusinessTripFlightsExpenseInput>({
    defaultValues: { businessTripId },
  });
  const { control, handleSubmit } = formManager;
  const flightClass = useWatch({ control, name: 'flightClass' });
  const [fetching, setFetching] = useState(false);

  const [{ data, fetching: fetchingAttendees }] = useQuery({
    query: AttendeesByBusinessTripDocument,
    variables: {
      businessTripId,
    },
  });

  const { addBusinessTripFlightsExpense, fetching: addingInProcess } =
    useAddBusinessTripFlightsExpense();

  const onSubmit: SubmitHandler<AddBusinessTripFlightsExpenseInput> = data => {
    addBusinessTripFlightsExpense({ fields: data }).then(() => {
      onAdd?.();
      close();
    });
  };

  const attendeesData =
    data?.businessTrip?.attendees.map(attendee => ({
      value: attendee.id,
      label: attendee.name,
    })) ?? [];

  return (
    <PopUpModal opened={opened} onClose={close} withCloseButton title={t('Add Flight Expense')}>
      <Form {...formManager}>
        <form onSubmit={handleSubmit(onSubmit)}>
          <AddExpenseFields
            businessTripId={businessTripId}
            control={control}
            setFetching={setFetching}
          />

          <FlightPathInput formManager={formManager} flightPathPath="path" />
          <Controller
            name="flightClass"
            control={control}
            render={({ field, fieldState }): ReactElement => (
              <ComboBox
                {...field}
                data={FLIGHT_CLASS_OPTIONS}
                value={field.value}
                label={t('Flight Class')}
                placeholder={t('Scroll to see all options')}
                error={fieldState.error?.message}
              />
            )}
          />
          <BusinessClassPrice control={control} flightClass={flightClass} />
          <Controller
            name="attendeeIds"
            control={control}
            render={({ field, fieldState }): ReactElement => (
              <div>
                <Label asChild className="mb-1">
                  <span id="flight-attendees-label">{t('Attendees')}</span>
                </Label>
                <NegatableMultiSelect
                  ref={field.ref}
                  onBlur={field.onBlur}
                  options={attendeesData}
                  value={field.value ?? []}
                  onValueChange={field.onChange}
                  loading={fetchingAttendees}
                  placeholder={t('Scroll to see all options')}
                  aria-labelledby="flight-attendees-label"
                  aria-invalid={!!fieldState.error}
                  aria-describedby={fieldState.error ? 'flight-attendees-error' : undefined}
                />
                {fieldState.error?.message ? (
                  <p id="flight-attendees-error" className="text-destructive mt-1 text-xs">
                    {fieldState.error.message}
                  </p>
                ) : null}
              </div>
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
