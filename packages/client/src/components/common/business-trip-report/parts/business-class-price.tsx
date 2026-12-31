import type { ReactElement } from 'react';
import { Controller, type Control } from 'react-hook-form';
import { FlightClass } from '../../../../gql/schema-types.js';
import { t } from '../../../../i18n/index.js';
import { NumberInput } from '../../inputs/number-input.js';

type FlightFields = {
  flightClass?: FlightClass | null;
  businessClassPriceUsd?: number | null;
};

/** A first class ticket is recognised only up to the price of business class on the same flight. */
export function BusinessClassPrice<Fields extends FlightFields>({
  control,
  flightClass,
  defaultValue,
  form,
}: {
  control: Control<Fields, unknown>;
  flightClass: FlightClass | null | undefined;
  defaultValue?: number | null;
  form?: string;
}): ReactElement | null {
  if (flightClass !== FlightClass.FirstClass) {
    return null;
  }
  return (
    <Controller
      name="businessClassPriceUsd"
      control={control as unknown as Control<FlightFields, unknown>}
      defaultValue={defaultValue}
      render={({ field, fieldState }): ReactElement => (
        <NumberInput
          {...field}
          form={form}
          value={field.value ?? undefined}
          label={t('Price of a business class ticket on the same flight, in dollars')}
          hideControls
          min={0}
          decimalScale={2}
          thousandSeparator=","
          error={fieldState.error?.message}
        />
      )}
    />
  );
}
