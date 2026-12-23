import type { ReactElement } from 'react';
import { ListPlus, Trash2 } from 'lucide-react';
import { type ArrayPath, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import {
  useControlledFieldArray,
  type FieldArrayItem,
} from '../../../../hooks/use-controlled-field-array.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { FormControl, FormField, FormItem, FormMessage } from '../../../ui/form';
import { Input } from '../../../ui/input';
import { Label } from '../../../ui/label.js';

type Props<T extends FieldValues> = {
  formManager: UseFormReturn<T, unknown>;
  flightPathPath: Path<T>;
  flightPathData?: string[];
  fetchingAttendees?: boolean;
};

export function FlightPathInput<T extends FieldValues>({
  formManager,
  flightPathPath,
  flightPathData,
}: Props<T>): ReactElement {
  const { control, trigger } = formManager;
  const { controlledFields, append, remove } = useControlledFieldArray(
    formManager,
    flightPathPath as ArrayPath<T>,
  );

  if (!flightPathData) {
    return <div>{t('Cannot edit flight path stay, lacking some mandatory information!')}</div>;
  }

  return (
    <div>
      {/* Was styled by Mantine's own `mantine-InputWrapper-label` class, which stops
          existing once Mantine goes; this is the same look from `ui/label`. */}
      <Label asChild>
        <span>{t('Flight Path')}</span>
      </Label>
      <div className="h-full flex flex-col overflow-hidden">
        {controlledFields?.map((record, index) => (
          <div key={record.id} className="flex items-end gap-2 text-gray-600 mb-2">
            <div className="w-full mt-1 relative rounded-md shadow-xs">
              <FormField
                name={`${flightPathPath}.${index}` as Path<T>}
                control={control}
                rules={{
                  required: t('Required'),
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Input
                        {...field}
                        value={field.value ?? undefined}
                        placeholder={t('Destination')}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="mb-2 size-7.5"
              onClick={(): void => {
                remove(index);
                trigger(flightPathPath);
              }}
            >
              <Trash2 className="size-5" />
            </Button>
          </div>
        ))}
        <Button
          variant="ghost"
          size="icon"
          className="size-7.5"
          onClick={(): void => {
            append('' as FieldArrayItem<T>);
            trigger(flightPathPath);
          }}
        >
          <ListPlus className="size-5" />
        </Button>
      </div>
    </div>
  );
}
