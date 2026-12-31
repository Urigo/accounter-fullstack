import { useEffect, useState, type ReactElement } from 'react';
import { ListPlus, Trash2 } from 'lucide-react';
import {
  Controller,
  type ArrayPath,
  type FieldValues,
  type Path,
  type UseFormReturn,
} from 'react-hook-form';
import { useQuery } from 'urql';
import { AttendeesByBusinessTripDocument } from '../../../../gql/graphql.js';
import {
  useControlledFieldArray,
  type FieldArrayItem,
} from '../../../../hooks/use-controlled-field-array.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Label } from '../../../ui/label.js';
import { ComboBox } from '../../inputs/combo-box.js';
import { NumberInput } from '../../inputs/number-input.js';

type Props<T extends FieldValues> = {
  formManager: UseFormReturn<T, unknown>;
  attendeesStayPath: ArrayPath<T>;
  attendeesData?: {
    value: string;
    label: string;
  }[];
  fetchingAttendees?: boolean;
  businessTripId?: string;
};

export function AttendeesStayInput<T extends FieldValues>({
  formManager,
  attendeesStayPath,
  attendeesData,
  fetchingAttendees = false,
  businessTripId,
}: Props<T>): ReactElement {
  const { control, trigger } = formManager;
  const { controlledFields, append, remove } = useControlledFieldArray(
    formManager,
    attendeesStayPath,
  );
  const [fetching, setFetching] = useState(fetchingAttendees);
  const [attendees, setAttendees] = useState(attendeesData ?? []);

  useEffect(() => {
    if (attendeesData) {
      setAttendees(attendeesData);
    }
  }, [attendeesData]);

  useEffect(() => {
    setFetching(fetchingAttendees);
  }, [fetchingAttendees]);

  const [{ data, fetching: locallyFetchingAttendees }, fetchAttendees] = useQuery({
    query: AttendeesByBusinessTripDocument,
    pause: true,
    variables: {
      businessTripId: businessTripId ?? '',
    },
  });

  useEffect(() => {
    if (data?.businessTrip?.attendees.length) {
      const attendeesData =
        data.businessTrip.attendees.map(attendee => ({
          value: attendee.id,
          label: attendee.name,
        })) ?? [];

      setAttendees(attendeesData);
    }
  }, [data?.businessTrip?.attendees]);

  useEffect(() => {
    setFetching(locallyFetchingAttendees);
  }, [locallyFetchingAttendees]);

  useEffect(() => {
    if (!attendeesData && !data && !fetchingAttendees && !locallyFetchingAttendees) {
      fetchAttendees({ businessTripId });
    }
  }, [
    attendeesData,
    fetchingAttendees,
    locallyFetchingAttendees,
    fetchAttendees,
    businessTripId,
    data,
  ]);

  if (!businessTripId && !attendeesData) {
    return <div>{t('Cannot edit attendees stay, lacking some mandatory information!')}</div>;
  }

  return (
    <div>
      {/* Was styled by Mantine's own `mantine-InputWrapper-label` class, which stops
          existing once Mantine goes; this is the same look from `ui/label`. */}
      <Label asChild>
        <span>{t('Employees Stay')}</span>
      </Label>
      <div className="h-full flex flex-col overflow-hidden">
        {controlledFields?.map((record, index) => (
          <div key={record.id} className="flex items-end gap-2 text-gray-600 mb-2">
            <div className="w-full mt-1 relative rounded-md shadow-xs">
              <Controller
                name={`${attendeesStayPath}.${index}.attendeeId` as Path<T>}
                control={control}
                rules={{
                  required: t('Required'),
                }}
                render={({ field, fieldState }): ReactElement => (
                  <ComboBox
                    {...field}
                    disabled={fetching}
                    data={attendees}
                    value={field.value ?? undefined}
                    label={t('Attendee')}
                    placeholder={t('Scroll to see all options')}
                    error={fieldState.error?.message}
                    required
                  />
                )}
              />
            </div>
            <div className="w-full mt-1 relative rounded-md shadow-xs">
              <Controller
                control={control}
                name={`${attendeesStayPath}.${index}.nightsCount` as Path<T>}
                render={({ field, fieldState }): ReactElement => (
                  <NumberInput
                    className="w-full"
                    {...field}
                    min={0}
                    label={t('Nights Count')}
                    value={field.value ?? undefined}
                    hideControls
                    decimalScale={0}
                    fixedDecimalScale
                    error={fieldState.error?.message}
                    required
                    onChange={amount =>
                      field.onChange(amount && typeof amount === 'number' ? amount : undefined)
                    }
                  />
                )}
              />
            </div>
            <Button
              aria-label={t('Remove Attendee')}
              type="button"
              variant="ghost"
              size="icon"
              className="mb-2 size-7.5"
              onClick={(): void => {
                remove(index);
                trigger(attendeesStayPath as Path<T>);
              }}
            >
              <Trash2 className="size-5" />
            </Button>
          </div>
        ))}
        <Button
          aria-label={t('Add Attendee')}
          type="button"
          variant="ghost"
          size="icon"
          className="size-7.5"
          onClick={(): void => {
            append({} as FieldArrayItem<T>);
            trigger(attendeesStayPath as Path<T>);
          }}
        >
          <ListPlus className="size-5" />
        </Button>
      </div>
    </div>
  );
}
