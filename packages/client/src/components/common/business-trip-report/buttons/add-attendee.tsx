import { useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { Controller, useForm, type SubmitHandler } from 'react-hook-form';
import type { InsertBusinessTripAttendeeInput } from '../../../../gql/graphql.js';
import { TIMELESS_DATE_REGEX } from '../../../../helpers/index.js';
import { useGetBusinesses } from '../../../../hooks/use-get-businesses.js';
import { useInsertBusinessTripAttendee } from '../../../../hooks/use-insert-business-trip-attendee.js';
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
import { LoadingOverlay } from '../../../ui/overlay.js';
import { ComboBox, PopUpModal, Tooltip } from '../../index.js';
import { DatePickerInput } from '../../inputs/date-picker-input.js';

export function AddAttendee(props: { businessTripId: string; onAdd?: () => void }): ReactElement {
  const { businessTripId, onAdd } = props;
  const [opened, setOpened] = useState(false);

  return (
    <>
      <Tooltip content={t('Add Attendee')}>
        <Button
          variant="outline"
          size="icon"
          onClick={event => {
            event.stopPropagation();
            setOpened(true);
          }}
          className="size-7.5"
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
  const { selectableBusinesses: businesses, fetching: fetchingBusinesses } = useGetBusinesses();

  const form = useForm<InsertBusinessTripAttendeeInput>({
    defaultValues: { businessTripId },
  });
  const { control, handleSubmit } = form;

  const { insertBusinessTripAttendee, fetching: addingInProcess } = useInsertBusinessTripAttendee();

  const onSubmit: SubmitHandler<InsertBusinessTripAttendeeInput> = data => {
    insertBusinessTripAttendee({ fields: data }).then(() => {
      onAdd?.();
      close();
    });
  };

  return (
    <PopUpModal opened={opened} onClose={close} withCloseButton title={t('Add Attendee')}>
      <Form {...form}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-2">
          <Controller
            name="attendeeId"
            control={control}
            render={({ field, fieldState }): ReactElement => (
              <ComboBox
                {...field}
                data={businesses}
                value={field.value}
                disabled={fetchingBusinesses}
                label={t('Attendee')}
                required
                placeholder={t('Scroll to see all options')}
                error={fieldState.error?.message}
              />
            )}
          />

          <FormField
            name="arrivalDate"
            control={control}
            rules={{
              pattern: {
                value: TIMELESS_DATE_REGEX,
                message: t('Date must be in format yyyy-mm-dd'),
              },
            }}
            render={({ field, fieldState }): ReactElement => (
              <FormItem className="h-min">
                <FormLabel htmlFor="arrival-date">{t('Arrival')}</FormLabel>
                <FormControl>
                  <DatePickerInput
                    id="arrival-date"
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
            name="departureDate"
            control={control}
            rules={{
              pattern: {
                value: TIMELESS_DATE_REGEX,
                message: t('Date must be in format yyyy-mm-dd'),
              },
            }}
            render={({ field, fieldState }): ReactElement => (
              <FormItem className="h-min">
                <FormLabel htmlFor="departure-date">{t('Departure')}</FormLabel>
                <FormControl>
                  <DatePickerInput
                    id="departure-date"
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

          <div className="flex justify-center mt-5 gap-3">
            <button
              type="submit"
              className="text-white bg-indigo-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-indigo-600 rounded-sm text-lg"
            >
              {t('Add')}
            </button>
          </div>
        </form>
      </Form>
      <LoadingOverlay visible={addingInProcess || fetchingBusinesses} blur={1} />
    </PopUpModal>
  );
}
