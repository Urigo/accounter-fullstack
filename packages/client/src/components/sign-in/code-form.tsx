import { useEffect, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../ui/form.js';
import { Input } from '../ui/input.js';
import { Spinner } from '../ui/spinner.js';

const formSchema = z.object({ code: z.string().trim().min(1, t('Enter the code')) });

/** Asks for a code from the authenticator app, or for a recovery code. */
export function CodeForm({
  isRecovery = false,
  submitLabel,
  pending,
  disabled = pending,
  onSubmit,
}: {
  isRecovery?: boolean;
  submitLabel: string;
  pending: boolean;
  disabled?: boolean;
  /** Settles once the code was taken or refused. */
  onSubmit: (code: string) => Promise<void>;
}): ReactElement {
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues: { code: '' } });

  useEffect(() => form.setFocus('code'), [form]);

  const submit = async ({ code }: { code: string }): Promise<void> => {
    await onSubmit(code);
    if (!isRecovery) {
      // The app shows another one by now. In a recovery code, there may be a typo to correct.
      form.reset();
      form.setFocus('code');
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(submit)} className="space-y-3">
        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{isRecovery ? t('Recovery code') : t('Code from the app')}</FormLabel>
              <FormControl>
                <Input
                  dir="ltr"
                  // What lets a phone offer the digits, and a password manager the code.
                  inputMode={isRecovery ? 'text' : 'numeric'}
                  autoComplete={isRecovery ? 'off' : 'one-time-code'}
                  className="text-center font-mono"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="w-full" disabled={disabled}>
          {pending ? <Spinner /> : null}
          {submitLabel}
        </Button>
      </form>
    </Form>
  );
}
