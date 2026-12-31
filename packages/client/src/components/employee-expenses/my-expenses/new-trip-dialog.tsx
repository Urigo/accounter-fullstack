import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import type { TimelessDateString } from '../../../helpers/dates.js';
import { useAllCountries } from '../../../hooks/use-get-countries.js';
import { useOpenMyBusinessTrip, type OpenedTrip } from '../../../hooks/use-my-expenses.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Spinner } from '../../ui/spinner.js';

/** Opens a business trip of the caller's, for its expenses to go to. Mounted is open. */
export function NewTripDialog({
  onClose,
  onOpened,
}: {
  onClose: () => void;
  onOpened: (trip: OpenedTrip) => void;
}): ReactElement {
  const { countries } = useAllCountries();
  const { fetching, openMyBusinessTrip } = useOpenMyBusinessTrip();
  const [destinationCode, setDestinationCode] = useState<string | null>(null);
  const [destinationCity, setDestinationCity] = useState('');
  const [purpose, setPurpose] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const options = useMemo(
    () => countries.map(country => ({ value: country.code, label: country.name })),
    [countries],
  );
  const datesInOrder = !fromDate || !toDate || fromDate <= toDate;
  const complete = !!destinationCode && !!purpose.trim() && !!fromDate && !!toDate && datesInOrder;

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    // the form of the expense may be around this one
    event.stopPropagation();
    if (!complete) {
      return;
    }
    const trip = await openMyBusinessTrip({
      destinationCode,
      destinationCity: destinationCity.trim() || null,
      purpose: purpose.trim(),
      fromDate: fromDate as TimelessDateString,
      toDate: toDate as TimelessDateString,
    });
    if (trip) {
      onOpened(trip);
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t('Open a business trip')}</DialogTitle>
            <DialogDescription>
              {t('The flights, hotels and daily costs of the trip are then collected under it.')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <ComboBox
              label={t('Country')}
              data={options}
              value={destinationCode}
              onChange={setDestinationCode}
              placeholder={t('Choose a country')}
            />
            <div className="flex flex-col gap-1">
              <Label htmlFor="trip-city">{t('City (optional)')}</Label>
              <Input
                id="trip-city"
                value={destinationCity}
                onChange={event => setDestinationCity(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="trip-from">{t('First day')}</Label>
              <Input
                id="trip-from"
                type="date"
                required
                value={fromDate}
                onChange={event => setFromDate(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="trip-to">{t('Last day')}</Label>
              <Input
                id="trip-to"
                type="date"
                required
                min={fromDate || undefined}
                value={toDate}
                onChange={event => setToDate(event.target.value)}
                aria-invalid={!datesInOrder}
              />
              {!datesInOrder && (
                <p className="text-xs text-red-600">{t('The last day is before the first day')}</p>
              )}
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor="trip-purpose">{t('What the trip is for')}</Label>
              <Input
                id="trip-purpose"
                required
                value={purpose}
                onChange={event => setPurpose(event.target.value)}
                placeholder={t('A conference, or meetings with a customer')}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!complete || fetching}>
              {fetching && <Spinner />}
              {t('Open the trip')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
