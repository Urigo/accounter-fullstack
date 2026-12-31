import type { ReactElement } from 'react';
import { Controller, type Control } from 'react-hook-form';
import { t } from '../../../../i18n/index.js';
import { NumberInput } from '../../inputs/number-input.js';

type EducationFields = { educationChildMonths?: number | null };

/**
 * The school of a traveller's children is recognised on a stay of more than 10 months, up to an
 * amount per child and month, so the server has to know how many of them an expense pays for.
 */
export function EducationMonths<Fields extends EducationFields>({
  control,
  defaultValue,
  form,
}: {
  control: Control<Fields, unknown>;
  defaultValue?: number | null;
  form?: string;
}): ReactElement {
  return (
    <div className="space-y-1">
      <Controller
        name="educationChildMonths"
        control={control as unknown as Control<EducationFields, unknown>}
        defaultValue={defaultValue}
        render={({ field: { onChange, ...field }, fieldState }): ReactElement => (
          <NumberInput
            {...field}
            // null, and not undefined, is what turns it back into an ordinary expense
            onChange={value => onChange(value ?? null)}
            form={form}
            value={field.value ?? undefined}
            label={t('If it is for the school of children: months')}
            hideControls
            min={0}
            error={fieldState.error?.message}
          />
        )}
      />
      <p className="text-xs text-muted-foreground">
        {t(
          'Count every child: two children for five months are 10. It is recognised only when the stay abroad is longer than 10 months.',
        )}
      </p>
    </div>
  );
}
