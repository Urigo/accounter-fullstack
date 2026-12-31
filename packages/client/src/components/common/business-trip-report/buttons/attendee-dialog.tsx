import { useState, type FormEvent, type ReactElement } from 'react';
import type { TimelessDateString } from '../../../../helpers/dates.js';
import { useInsertBusinessTripAttendee } from '../../../../hooks/use-insert-business-trip-attendee.js';
import { useTripPeople } from '../../../../hooks/use-trip-people.js';
import { useUpdateBusinessTripAttendee } from '../../../../hooks/use-update-business-trip-attendee.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import { Spinner } from '../../../ui/spinner.js';
import { ComboBox } from '../../inputs/combo-box.js';
import { DatePickerInput } from '../../inputs/date-picker-input.js';

export type TripAttendee = {
  id: string;
  name: string;
  arrivalDate?: TimelessDateString | null;
  departureDate?: TimelessDateString | null;
  jobTitle?: string | null;
  privateDays: number;
  travelNumber?: string | null;
};

type Props = {
  businessTripId: string;
  /** The traveller to change; left out to add one */
  attendee?: TripAttendee;
  /** The dates a new traveller starts with: usually everyone travels together */
  tripDates?: { from: TimelessDateString | null; to: TimelessDateString | null };
  onClose: () => void;
  onSaved: () => void;
};

/** Adds a traveller to a trip, or changes one. Mounted is open. */
export function AttendeeDialog({
  businessTripId,
  attendee,
  tripDates,
  onClose,
  onSaved,
}: Props): ReactElement {
  const [attendeeId, setAttendeeId] = useState<string | null>(attendee?.id ?? null);
  const [arrivalDate, setArrivalDate] = useState(attendee ? attendee.arrivalDate : tripDates?.from);
  const [departureDate, setDepartureDate] = useState(
    attendee ? attendee.departureDate : tripDates?.to,
  );
  const [privateDays, setPrivateDays] = useState(String(attendee?.privateDays ?? 0));
  const [jobTitle, setJobTitle] = useState(attendee?.jobTitle ?? '');
  const [travelNumber, setTravelNumber] = useState(attendee?.travelNumber ?? '');
  const { insertBusinessTripAttendee, fetching: adding } = useInsertBusinessTripAttendee();
  const { updateBusinessTripAttendee, fetching: updating } = useUpdateBusinessTripAttendee();

  const datesInOrder = !arrivalDate || !departureDate || arrivalDate <= departureDate;
  const complete = !!attendeeId && datesInOrder && /^\d+$/.test(privateDays);
  const saving = adding || updating;

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    if (!complete) {
      return;
    }
    const fields = {
      businessTripId,
      attendeeId,
      arrivalDate: arrivalDate ?? null,
      departureDate: departureDate ?? null,
      privateDays: Number(privateDays),
      jobTitle: jobTitle.trim(),
      travelNumber: travelNumber.trim(),
    };
    const saved = attendee
      ? await updateBusinessTripAttendee({ fields })
      : await insertBusinessTripAttendee({ fields });
    if (saved) {
      onSaved();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" onClick={event => event.stopPropagation()}>
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>
              {attendee ? t('Edit {name}', { name: attendee.name }) : t('Add Attendee')}
            </DialogTitle>
            <DialogDescription>
              {t('The dates set how much of the hotel and of the daily costs is recognised.')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {!attendee && (
              <div className="sm:col-span-2">
                <PersonField value={attendeeId} onChange={setAttendeeId} />
              </div>
            )}
            <div className="flex flex-col gap-1">
              <Label htmlFor="attendee-arrival">{t('First day of the trip')}</Label>
              <DatePickerInput
                id="attendee-arrival"
                value={arrivalDate ?? undefined}
                onChange={setArrivalDate}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="attendee-departure">{t('Last day of the trip')}</Label>
              <DatePickerInput
                id="attendee-departure"
                value={departureDate ?? undefined}
                onChange={setDepartureDate}
                aria-invalid={!datesInOrder}
              />
              {!datesInOrder && (
                <p className="text-xs text-red-600">{t('The last day is before the first day')}</p>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="attendee-private-days">{t('Private days')}</Label>
              <Input
                id="attendee-private-days"
                type="number"
                min={0}
                step={1}
                value={privateDays}
                onChange={event => setPrivateDays(event.target.value)}
              />
              <p className="text-hc-fg-2 text-xs">
                {t('Days added for a holiday; they raise no ceiling.')}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="attendee-job-title">{t('Job title')}</Label>
              <Input
                id="attendee-job-title"
                value={jobTitle}
                onChange={event => setJobTitle(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor="attendee-travel-number">{t('Number of the trip')}</Label>
              <Input
                id="attendee-travel-number"
                value={travelNumber}
                onChange={event => setTravelNumber(event.target.value)}
              />
              <p className="text-hc-fg-2 text-xs">
                {t(
                  'The name this trip has in the books, for example its Travel Record in NetSuite.',
                )}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!complete || saving}>
              {saving && <Spinner />}
              {attendee ? t('Save') : t('Add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PersonField({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}): ReactElement {
  const { people, fetching } = useTripPeople();
  return (
    <ComboBox
      data={people}
      value={value}
      onChange={onChange}
      disabled={fetching && people.length === 0}
      label={t('Attendee')}
      required
      placeholder={t('Choose who travelled')}
    />
  );
}
