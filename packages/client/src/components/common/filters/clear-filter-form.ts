import type { FieldValues, Path, PathValue, UseFormReturn } from 'react-hook-form';
import { resetFilterForm as reset } from '../../../helpers/form.js';

/** Unsets every field ("Clear all"); see `resetFilterForm` for why not `form.reset({})`. */
export function clearFilterForm<TValues extends FieldValues>(
  form: Pick<UseFormReturn<TValues>, 'getValues' | 'setValue'>,
): void {
  reset(form, {} as Partial<TValues> as Partial<PathValue<TValues, Path<TValues>>>);
}
