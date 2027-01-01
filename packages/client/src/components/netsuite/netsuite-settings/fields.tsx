import type { ReactElement } from 'react';
import type { Control, FieldValues, Path } from 'react-hook-form';
import { t } from '../../../i18n/index.js';
import { ComboBox, type ComboBoxProps } from '../../common/inputs/combo-box.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';

type FieldProps<TValues extends FieldValues> = {
  control: Control<TValues>;
  name: Path<TValues>;
  label: string;
  description?: string;
  className?: string;
};

/** One of a few fixed choices. */
export function ChoiceField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  choices,
}: FieldProps<TValues> & { choices: Record<string, string> }): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <Select value={field.value} onValueChange={field.onChange}>
            <FormControl>
              <SelectTrigger ref={field.ref} className="w-full">
                <SelectValue />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {Object.entries(choices).map(([value, text]) => (
                <SelectItem key={value} value={value}>
                  {text}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** A record of NetSuite, or none. */
export function RecordField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  options,
  emptyLabel = t('Not chosen'),
}: FieldProps<TValues> & {
  options: ComboBoxProps['data'];
  /** What it means when none is chosen */
  emptyLabel?: string;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <ComboBox
            {...field}
            data={options}
            value={field.value ?? null}
            onChange={field.onChange}
            formPart
            clearable
            clearLabel={emptyLabel}
            placeholder={emptyLabel}
          />
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** A short code or number, always written left to right. */
export function CodeField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  inputMode = 'numeric',
}: FieldProps<TValues> & { inputMode?: 'numeric' | 'decimal' }): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input {...field} dir="ltr" inputMode={inputMode} autoComplete="off" />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
