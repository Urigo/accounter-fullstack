import type { ReactElement } from 'react';
import { type Control } from 'react-hook-form';
import type { InsertBusinessTripInput } from '../../../gql/schema-types.js';
import { TIMELESS_DATE_REGEX } from '../../../helpers/consts.js';
import { useAllCountries } from '../../../hooks/use-get-countries.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { DatePickerInput } from '../index.js';

interface Props {
  control: Control<InsertBusinessTripInput, object>;
}

export const ModifyBusinessTripFields = ({ control }: Props): ReactElement => {
  const { countries, fetching: fetchingCountries } = useAllCountries();

  return (
    <>
      <FormField
        name="name"
        control={control}
        rules={{ required: 'Required' }}
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Name')}</FormLabel>
            <FormControl>
              <Input {...field} required />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        name="fromDate"
        control={control}
        rules={{
          pattern: {
            value: TIMELESS_DATE_REGEX,
            message: t('Date must be in format yyyy-mm-dd'),
          },
        }}
        render={({ field, fieldState }): ReactElement => (
          <FormItem>
            <FormLabel htmlFor="business-trip-from-date">{t('Start Date')}</FormLabel>
            <FormControl>
              <DatePickerInput
                id="business-trip-from-date"
                onChange={date => {
                  if (date !== field.value) field.onChange(date);
                }}
                value={field.value ?? undefined}
                aria-invalid={!!fieldState.error}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        name="toDate"
        control={control}
        rules={{
          pattern: {
            value: TIMELESS_DATE_REGEX,
            message: t('Date must be in format yyyy-mm-dd'),
          },
        }}
        render={({ field, fieldState }): ReactElement => (
          <FormItem>
            <FormLabel htmlFor="business-trip-to-date">{t('End Date')}</FormLabel>
            <FormControl>
              <DatePickerInput
                id="business-trip-to-date"
                onChange={date => {
                  if (date !== field.value) field.onChange(date);
                }}
                value={field.value ?? undefined}
                aria-invalid={!!fieldState.error}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        name="destinationCode"
        control={control}
        render={({ field }): ReactElement => (
          <FormItem>
            <FormLabel>{t('Destination')}</FormLabel>
            <FormControl>
              <ComboBox
                {...field}
                data={countries.map(country => ({
                  value: country.code,
                  label: country.name,
                }))}
                value={field.value ?? undefined}
                disabled={fetchingCountries}
                formPart
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="tripPurpose"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('Trip Purpose')}</FormLabel>
            <FormControl>
              <Input {...field} value={field.value ?? undefined} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </>
  );
};
