import type { ReactElement } from 'react';
import { Mail } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../ui/form.js';
import { Input } from '../ui/input.js';
import { Spinner } from '../ui/spinner.js';

const formSchema = z.object({
  email: z
    .string()
    .trim()
    .pipe(z.email(t('Please enter a valid email address'))),
});

/** Asks for the address to email a link to. */
export function EmailForm({
  submitLabel,
  pending,
  disabled = pending,
  onSubmit,
}: {
  submitLabel: string;
  pending: boolean;
  disabled?: boolean;
  onSubmit: (email: string) => void;
}): ReactElement {
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues: { email: '' } });

  return (
    <Form {...form}>
      <form
        // The app's words for a bad address, not the browser's.
        noValidate
        onSubmit={form.handleSubmit(({ email }) => onSubmit(email))}
        className="space-y-3"
      >
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Email address')}</FormLabel>
              <FormControl>
                <Input type="email" autoComplete="email" dir="ltr" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="w-full" disabled={disabled}>
          {pending ? <Spinner /> : <Mail />}
          {submitLabel}
        </Button>
      </form>
    </Form>
  );
}
