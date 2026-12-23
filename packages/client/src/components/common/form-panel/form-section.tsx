import { useId, type ReactElement, type ReactNode } from 'react';
import type { Control, FieldValues, Path } from 'react-hook-form';
import { cn } from '../../../lib/utils.js';
import { FormControl, FormDescription, FormField, FormItem, FormLabel } from '../../ui/form.js';
import { Switch } from '../../ui/switch.js';

/** Fields that belong together, under a heading: two to a row where the panel has room. */
export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}): ReactElement {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-4 py-6">
      <div className="space-y-1">
        <h3 id={headingId} className="text-sm font-semibold text-hc-fg">
          {title}
        </h3>
        {description && <p className="text-sm text-hc-fg-2">{description}</p>}
      </div>
      <div className="grid grid-cols-1 items-start gap-x-4 gap-y-5 @md:grid-cols-2">{children}</div>
    </section>
  );
}

/** The class of a field that takes the whole row of its section. */
export const FULL_ROW = '@md:col-span-2';

/** A framed list of `SwitchField`s. */
export function SwitchList({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  return <div className={cn('divide-y rounded-md border', className)}>{children}</div>;
}

/** An on/off setting: what it is and what it does at the start, the switch at the end. */
export function SwitchField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
}: {
  control: Control<TValues>;
  name: Path<TValues>;
  label: string;
  description?: string;
}): ReactElement {
  return (
    <FormField
      name={name}
      control={control}
      render={({ field }) => (
        <FormItem className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="space-y-1">
            <FormLabel className="leading-snug">{label}</FormLabel>
            {description && <FormDescription>{description}</FormDescription>}
          </div>
          <FormControl>
            <Switch
              ref={field.ref}
              onBlur={field.onBlur}
              checked={field.value === true}
              onCheckedChange={field.onChange}
            />
          </FormControl>
        </FormItem>
      )}
    />
  );
}
