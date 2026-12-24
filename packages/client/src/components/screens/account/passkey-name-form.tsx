import type { ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { DialogFooter } from '../../ui/dialog.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Spinner } from '../../ui/spinner.js';

/** The longest name the server takes. */
const MAX_NAME_LENGTH = 60;

const formSchema = z.object({ name: z.string().trim().min(1, t('Name is required')) });

/** Asks what to call a passkey, inside a dialog. */
export function PasskeyNameForm({
  name,
  submitLabel,
  pending,
  onSubmit,
}: {
  name: string;
  submitLabel: string;
  pending: boolean;
  onSubmit: (name: string) => void;
}): ReactElement {
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues: { name } });

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(values => onSubmit(values.name))}
        className="flex flex-col gap-4"
      >
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Name')}</FormLabel>
              <FormControl>
                <Input maxLength={MAX_NAME_LENGTH} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="submit" disabled={pending}>
            {pending ? <Spinner /> : null}
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
