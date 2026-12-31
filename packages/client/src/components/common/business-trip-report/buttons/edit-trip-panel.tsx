import { useMemo, type ReactElement } from 'react';
import { Plus, Trash } from 'lucide-react';
import { useFieldArray, useForm, type Control } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { BusinessTripKind, type BusinessTripStopInput } from '../../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../../helpers/dates.js';
import { useAllCountries } from '../../../../hooks/use-get-countries.js';
import { useUpdateBusinessTrip } from '../../../../hooks/use-update-business-trip.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../ui/form.js';
import { Input } from '../../../ui/input.js';
import {
  FormPanel,
  FormPanelForm,
  FormSection,
  FULL_ROW,
  SwitchField,
  SwitchList,
} from '../../form-panel/index.js';
import { ComboBox } from '../../inputs/combo-box.js';
import { DatePickerInput } from '../../inputs/date-picker-input.js';
import { NumberInput } from '../../inputs/number-input.js';

const stopSchema = z
  .object({
    countryCode: z.string().min(1, t('Choose a country')),
    city: z.string(),
    fromDate: z.iso.date(t('Enter the date')),
    toDate: z.iso.date(t('Enter the date')),
    businessDays: z.number().int().min(0, t('The days cannot be negative')).optional(),
  })
  .refine(({ fromDate, toDate }) => fromDate <= toDate, {
    path: ['toDate'],
    error: t('The last day is before the first day'),
  });

const tripSchema = z.object({
  name: z.string().trim().min(1, t('A business trip needs a name')),
  isEvent: z.boolean(),
  destinationCode: z.string().nullable(),
  destinationCity: z.string(),
  tripPurpose: z.string(),
  stops: z.array(stopSchema),
});

type TripValues = z.infer<typeof tripSchema>;

export type TripDetails = {
  readonly id: string;
  readonly name: string;
  readonly kind: BusinessTripKind;
  readonly purpose?: string | null;
  readonly destination?: { readonly code: string } | null;
  readonly destinationCity?: string | null;
  readonly dates?: { readonly start: string; readonly end: string } | null;
  readonly stops: ReadonlyArray<{
    readonly country: { readonly code: string };
    readonly city?: string | null;
    readonly fromDate: string;
    readonly toDate: string;
    readonly businessDays?: number | null;
  }>;
};

/** The stop to offer next: where the last one ended, or the whole trip when there is none yet. */
export function nextStop(
  stops: ReadonlyArray<Pick<TripValues['stops'][number], 'toDate'>>,
  trip: Pick<TripDetails, 'dates' | 'destination' | 'destinationCity'>,
): TripValues['stops'][number] {
  const last = stops.at(-1);
  return {
    countryCode: last ? '' : (trip.destination?.code ?? ''),
    city: last ? '' : (trip.destinationCity ?? ''),
    fromDate: (last ? last.toDate : trip.dates?.start) ?? '',
    toDate: trip.dates?.end ?? '',
    businessDays: undefined,
  };
}

type Props = {
  trip: TripDetails;
  onClose: () => void;
  onSaved: () => void;
};

/** What a trip is: its name, where it went and what for. Its dates come from its travellers. */
export function EditTripPanel({ trip, onClose, onSaved }: Props): ReactElement {
  const { countries } = useAllCountries();
  const { updateBusinessTrip, fetching } = useUpdateBusinessTrip();
  const form = useForm<TripValues>({
    resolver: zodResolver(tripSchema),
    defaultValues: {
      name: trip.name,
      isEvent: trip.kind === BusinessTripKind.Welfare,
      destinationCode: trip.destination?.code ?? null,
      destinationCity: trip.destinationCity ?? '',
      tripPurpose: trip.purpose ?? '',
      stops: trip.stops.map(({ country, city, fromDate, toDate, businessDays }) => ({
        countryCode: country.code,
        city: city ?? '',
        fromDate,
        toDate,
        businessDays: businessDays ?? undefined,
      })),
    },
  });
  const { control } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'stops' });
  const countryOptions = useMemo(
    () => countries.map(({ code, name }) => ({ value: code, label: name })),
    [countries],
  );

  async function onSubmit({ isEvent, stops, ...values }: TripValues): Promise<void> {
    const saved = await updateBusinessTrip({
      ...values,
      id: trip.id,
      kind: isEvent ? BusinessTripKind.Welfare : BusinessTripKind.Business,
      stops: stops.map((stop): BusinessTripStopInput => ({
        ...stop,
        fromDate: stop.fromDate as TimelessDateString,
        toDate: stop.toDate as TimelessDateString,
      })),
    });
    if (saved) {
      form.reset(form.getValues());
      onSaved();
      onClose();
    }
  }

  return (
    <FormPanel onClose={onClose} title={t('Edit the trip')} description={trip.name} size="lg">
      <FormPanelForm form={form} onSubmit={onSubmit} saving={fetching}>
        <FormSection title={t('The trip')}>
          <TextField control={control} name="name" label={t('Name')} wide />
          <FormField
            control={control}
            name="destinationCode"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Main country')}</FormLabel>
                <ComboBox
                  ref={field.ref}
                  data={countryOptions}
                  value={field.value}
                  onChange={field.onChange}
                  placeholder={t('Choose a country')}
                  formPart
                />
                <FormMessage />
              </FormItem>
            )}
          />
          <TextField control={control} name="destinationCity" label={t('City')} />
          <TextField control={control} name="tripPurpose" label={t('What the trip is for')} wide />
          <SwitchList className={FULL_ROW}>
            <SwitchField
              control={control}
              name="isEvent"
              label={t('An event for the employees')}
              description={t(
                'A company retreat or a holiday is not a business trip: its cost is added up and no ceiling applies.',
              )}
            />
          </SwitchList>
        </FormSection>
        <FormSection
          title={t('Stops')}
          description={t(
            'For a trip to more than one place. The business days in each country decide how far the ceilings go up.',
          )}
        >
          {fields.map((stop, index) => (
            <fieldset
              key={stop.id}
              className={`${FULL_ROW} grid grid-cols-1 items-start gap-4 rounded-md border p-4 @md:grid-cols-2`}
            >
              <legend className="sr-only">{t('Stop {number}', { number: index + 1 })}</legend>
              <FormField
                control={control}
                name={`stops.${index}.countryCode`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Country')}</FormLabel>
                    <ComboBox
                      ref={field.ref}
                      data={countryOptions}
                      value={field.value || null}
                      onChange={value => field.onChange(value ?? '')}
                      placeholder={t('Choose a country')}
                      formPart
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />
              <TextField control={control} name={`stops.${index}.city`} label={t('City')} />
              <DateField control={control} name={`stops.${index}.fromDate`} label={t('From')} />
              <DateField control={control} name={`stops.${index}.toDate`} label={t('Until')} />
              <FormField
                control={control}
                name={`stops.${index}.businessDays`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Business days')}</FormLabel>
                    <FormControl>
                      <NumberInput
                        ref={field.ref}
                        value={field.value}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        min={0}
                        hideControls
                      />
                    </FormControl>
                    <FormDescription>{t('Empty means all of them.')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="flex justify-end self-end">
                <Button type="button" variant="ghost" onClick={() => remove(index)}>
                  <Trash className="size-4" />
                  {t('Remove the stop')}
                </Button>
              </div>
            </fieldset>
          ))}
          <Button
            type="button"
            variant="outline"
            className={`${FULL_ROW} w-fit`}
            onClick={() => append(nextStop(form.getValues('stops'), trip))}
          >
            <Plus className="size-4" />
            {t('Add a stop')}
          </Button>
        </FormSection>
      </FormPanelForm>
    </FormPanel>
  );
}

type TextName = 'name' | 'destinationCity' | 'tripPurpose' | `stops.${number}.city`;

function TextField({
  control,
  name,
  label,
  wide = false,
}: {
  control: Control<TripValues>;
  name: TextName;
  label: string;
  wide?: boolean;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={wide ? FULL_ROW : undefined}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function DateField({
  control,
  name,
  label,
}: {
  control: Control<TripValues>;
  name: `stops.${number}.${'fromDate' | 'toDate'}`;
  label: string;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <DatePickerInput
              value={(field.value || undefined) as TimelessDateString | undefined}
              onChange={date => field.onChange(date ?? '')}
              aria-invalid={!!fieldState.error}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
