import type { ReactElement, ReactNode } from 'react';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import { cn } from '../../../../../lib/utils.js';
import { Checkbox } from '../../../../ui/checkbox.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../../ui/form.js';
import { Input } from '../../../../ui/input.js';
import { TriStateControl } from '../profile-editor-parts.js';
import type { TriState } from '../profile-forms.js';
import { FormText } from '../sections/section-layout.js';
import {
  otherDetailsFieldIndex,
  type OtherDetailsBlock,
  type OtherDetailsField,
} from './other-details.js';

/**
 * One field of a small profile block (bank account, attachments, ...) that is edited inside
 * another editor's form. The block's field texts are an array in that form's state, at `name`.
 */
export function BlockField<T extends FieldValues>({
  control,
  name,
  block,
  path,
  label,
  yesLabel,
  className,
}: {
  control: Control<T>;
  /** Where the block's field texts are in the form state. */
  name: string;
  block: OtherDetailsBlock;
  /** The field's member of the block (`reasons.other`). */
  path: string;
  /** Shown in place of the field's own wording. */
  label?: ReactNode;
  /** The wording of "yes" on the form, for a yes/no field. */
  yesLabel?: string;
  className?: string;
}): ReactElement {
  const index = otherDetailsFieldIndex(block, path);
  const definition = block.fields[index] as OtherDetailsField;
  const text = label ?? <FormText he={definition.labelHe} en={definition.label} />;
  return (
    <FormField
      control={control}
      name={`${name}.${index}` as FieldPath<T>}
      render={({ field }): ReactElement => {
        if (definition.kind === 'flag') {
          return (
            <FormItem className={cn('flex flex-row items-start gap-3', className)}>
              <FormControl>
                <Checkbox
                  checked={field.value === 'true'}
                  onCheckedChange={checked => field.onChange(checked === true ? 'true' : '')}
                />
              </FormControl>
              <FormLabel className="font-normal">{text}</FormLabel>
            </FormItem>
          );
        }
        if (definition.kind === 'yesNo') {
          return (
            <FormItem
              className={cn(
                'flex flex-row flex-wrap items-center justify-between gap-2',
                className,
              )}
            >
              <FormLabel className="font-normal">{text}</FormLabel>
              <FormControl>
                <TriStateControl
                  label={definition.labelHe}
                  yesLabel={yesLabel}
                  value={(field.value ?? '') as TriState}
                  onChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          );
        }
        const numeric = definition.kind !== 'text';
        return (
          <FormItem className={cn('gap-1', className)}>
            <FormLabel className="font-normal">{text}</FormLabel>
            <FormControl>
              <Input
                {...field}
                value={(field.value as string | undefined) ?? ''}
                dir={numeric ? 'ltr' : 'auto'}
                inputMode={
                  definition.kind === 'number' ? 'decimal' : numeric ? 'numeric' : undefined
                }
                className={cn(numeric && 'text-end', definition.kind === 'digits' && 'font-mono')}
              />
            </FormControl>
            {definition.hint && <FormDescription>{definition.hint}</FormDescription>}
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}
