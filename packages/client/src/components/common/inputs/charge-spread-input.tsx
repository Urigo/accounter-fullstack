import type { ReactElement } from 'react';
import { format } from 'date-fns';
import { Plus, Trash2 } from 'lucide-react';
import {
  Controller,
  type ArrayPath,
  type FieldValues,
  type Path,
  type UseFormReturn,
} from 'react-hook-form';
import {
  useControlledFieldArray,
  type FieldArrayItem,
} from '../../../hooks/use-controlled-field-array.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { NumberInput } from './number-input.js';
import { YearPickerInput } from './year-picker-input.js';

type Props<T extends FieldValues> = {
  formManager: UseFormReturn<T, unknown>;
  chargeSpreadPath: ArrayPath<T>;
};

export function ChargeSpreadInput<T extends FieldValues>({
  formManager,
  chargeSpreadPath,
}: Props<T>): ReactElement {
  const { control, trigger } = formManager;
  const { controlledFields, append, remove, watchFieldArray } = useControlledFieldArray(
    formManager,
    chargeSpreadPath,
  );

  return (
    <div className="flex flex-col items-start gap-3">
      {controlledFields?.map((record, index) => (
        <div key={record.id} className="flex w-full items-end gap-2">
          <div className="min-w-0 flex-1">
            <Controller
              name={`${chargeSpreadPath}.${index}.year` as Path<T>}
              control={control}
              rules={{
                required: t('Required'),
                validate: (value: string): boolean | string => {
                  const years = watchFieldArray.map(record => (record as { year?: string }).year);
                  if (years.filter(year => year === value).length > 1) {
                    return t('Years must be unique');
                  }
                  return true;
                },
              }}
              render={({ field: { value, ...field }, fieldState }): ReactElement => (
                <YearPickerInput
                  {...field}
                  label={t('Year of relevance')}
                  value={value ? new Date(value) : null}
                  error={fieldState.error?.message}
                  required
                  onChange={date => {
                    trigger(chargeSpreadPath as Path<T>);
                    field.onChange(date ? format(date, 'yyyy-MM-dd') : undefined);
                  }}
                />
              )}
            />
          </div>
          <div className="min-w-0 flex-1">
            <Controller
              control={control}
              name={`${chargeSpreadPath}.${index}.amount` as Path<T>}
              render={({ field, fieldState }): ReactElement => (
                <NumberInput
                  className="w-full text-end tabular-nums"
                  {...field}
                  min={0}
                  label={t('Amount')}
                  value={field.value ?? undefined}
                  hideControls
                  decimalScale={2}
                  fixedDecimalScale
                  error={fieldState.error?.message}
                  onChange={amount =>
                    field.onChange(amount && typeof amount === 'number' ? amount : undefined)
                  }
                />
              )}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('Remove year')}
            title={t('Remove year')}
            onClick={(): void => {
              remove(index);
              trigger(chargeSpreadPath as Path<T>);
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={(): void => {
          append({ year: `${new Date().getFullYear()}-01-01` } as FieldArrayItem<T>);
          trigger(chargeSpreadPath as Path<T>);
        }}
      >
        <Plus className="size-4" />
        {t('Add year')}
      </Button>
    </div>
  );
}
