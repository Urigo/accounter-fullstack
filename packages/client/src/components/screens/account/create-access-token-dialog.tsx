import { useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { ACCESS_LABELS } from '../../../helpers/access-labels.js';
import { useCreateAccessToken } from '../../../hooks/use-create-access-token.js';
import type { MyMembership } from '../../../hooks/use-my-memberships.js';
import { t, tc } from '../../../i18n/index.js';
import { CopyField } from '../../common/copy-field.js';
import { Button } from '../../ui/button.js';
import { Checkbox } from '../../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Spinner } from '../../ui/spinner.js';
import { Refusal } from './account-card.js';

const EXPIRY_CHOICES: Record<string, string> = {
  30: t('30 days'),
  90: t('90 days'),
  180: t('6 months'),
  365: t('A year'),
};

/** The longest name the server takes. */
const MAX_NAME_LENGTH = 100;

const formSchema = z
  .object({
    name: z.string().trim().min(1, t('Name is required')),
    access: z.enum(['READ', 'READ_WRITE']),
    expiresInDays: z.string(),
    isEveryBusiness: z.boolean(),
    businessIds: z.array(z.string()),
  })
  .refine(({ isEveryBusiness, businessIds }) => isEveryBusiness || businessIds.length > 0, {
    path: ['businessIds'],
    error: t('Choose at least one business'),
  });

type FormValues = z.infer<typeof formSchema>;

const DEFAULTS: FormValues = {
  name: '',
  access: 'READ',
  expiresInDays: '90',
  isEveryBusiness: true,
  businessIds: [],
};

/** Makes a token for a program, and shows it the one time it can be seen. */
export function CreateAccessTokenDialog({
  memberships,
}: {
  memberships: readonly MyMembership[];
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  // A click beside the dialog must not take the token away before it was copied.
  const keepToken = (event: Event): void => {
    if (token) {
      event.preventDefault();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next);
        setToken(null);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="size-4" />
          {t('New token')}
        </Button>
      </DialogTrigger>
      <DialogContent onPointerDownOutside={keepToken} onEscapeKeyDown={keepToken}>
        {token ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('Your new token')}</DialogTitle>
              <DialogDescription>
                {t('Copy it now: it is not shown again. Anyone who has it can use it.')}
              </DialogDescription>
            </DialogHeader>
            <CopyField value={token} label={t('Access token')} />
            <p className="text-sm text-muted-foreground">
              {t('Your program sends it with each request, as this header:')}
              <code dir="ltr" className="mt-1 block text-start text-xs">
                Authorization: Bearer …
              </code>
            </p>
            <DialogFooter>
              <Button onClick={() => setOpen(false)}>{tc('button', 'Done')}</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('New token')}</DialogTitle>
              <DialogDescription>
                {t(
                  'A program that has it can do what you allow here, and never more than you can.',
                )}
              </DialogDescription>
            </DialogHeader>
            <CreateAccessTokenForm memberships={memberships} onCreated={setToken} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CreateAccessTokenForm({
  memberships,
  onCreated,
}: {
  memberships: readonly MyMembership[];
  onCreated: (token: string) => void;
}): ReactElement {
  const { createAccessToken, fetching } = useCreateAccessToken();
  const [refusal, setRefusal] = useState<'REAUTH_REQUIRED' | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: DEFAULTS,
  });
  const isEveryBusiness = form.watch('isEveryBusiness');

  const create = async (values: FormValues): Promise<void> => {
    setRefusal(null);
    const created = await createAccessToken({
      name: values.name,
      access: values.access,
      expiresInDays: Number(values.expiresInDays),
      businessIds: values.isEveryBusiness ? null : values.businessIds,
    });
    if (created === 'REAUTH_REQUIRED') {
      setRefusal(created);
    } else if (created) {
      onCreated(created.token);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(create)} className="flex flex-col gap-4">
        <Refusal code={refusal} />
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('What it is for')}</FormLabel>
              <FormControl>
                <Input
                  maxLength={MAX_NAME_LENGTH}
                  placeholder={t('e.g. Monthly export')}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="access"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('What it may do')}</FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {Object.entries(ACCESS_LABELS).map(([value, name]) => (
                    <SelectItem key={value} value={value}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          )}
        />
        {memberships.length > 1 ? (
          <FormField
            control={form.control}
            name="businessIds"
            render={({ field }) => (
              <FormItem>
                <FormLabel asChild>
                  <span>{t('Businesses')}</span>
                </FormLabel>
                <Label className="font-normal">
                  <Checkbox
                    checked={isEveryBusiness}
                    onCheckedChange={checked =>
                      form.setValue('isEveryBusiness', checked === true, {
                        shouldValidate: form.formState.isSubmitted,
                      })
                    }
                  />
                  {t('All of them, also ones you join later')}
                </Label>
                {isEveryBusiness
                  ? null
                  : memberships.map(({ businessId, businessName }) => (
                      <Label key={businessId} className="ms-6 font-normal">
                        <Checkbox
                          checked={field.value.includes(businessId)}
                          onCheckedChange={checked =>
                            field.onChange(
                              checked === true
                                ? [...field.value, businessId]
                                : field.value.filter(id => id !== businessId),
                            )
                          }
                        />
                        <bdi>{businessName ?? businessId}</bdi>
                      </Label>
                    ))}
                <FormMessage />
              </FormItem>
            )}
          />
        ) : null}
        <FormField
          control={form.control}
          name="expiresInDays"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Works for')}</FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {Object.entries(EXPIRY_CHOICES).map(([days, name]) => (
                    <SelectItem key={days} value={days}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="submit" disabled={fetching}>
            {fetching ? <Spinner /> : null}
            {t('Create')}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
