import { useCallback, useState, type ReactElement } from 'react';
import { Copy } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { CountryCode } from '@/helpers/countries.js';
import type { TimelessDateString } from '@/helpers/dates.js';
import { useBootstrapNewClient } from '@/hooks/use-bootstrap-new-client.js';
import { t, tc } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { invitationLinkFor } from '../../common/invitation-link.js';
import { Button } from '../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';

// Roles that may own or run a brand-new tenant. The invitee is its first and only member.
const OWNER_ROLES = [
  { value: 'business_owner', label: t('Business Owner') },
  { value: 'accountant', label: t('Accountant') },
] as const;

const COUNTRY_OPTIONS = Object.entries(CountryCode)
  .map(([label, value]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label));

const currentYear = new Date().getFullYear();

const formSchema = z.object({
  businessName: z.string().trim().min(1, t('Business name is required')),
  governmentId: z.string().trim().min(1, t('Government ID is required')),
  registrationDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, t('Registration date is required (YYYY-MM-DD)')),
  countryCode: z.string().min(1, t('Country is required')),
  ownerEmail: z.email(t('Please enter a valid email address')),
  ownerRole: z.enum(['business_owner', 'accountant']),
  initialAccounterYear: z
    .string()
    .refine(
      value =>
        value === '' ||
        (/^\d{4}$/.test(value) && Number(value) >= 1990 && Number(value) <= currentYear + 1),
      t('Enter a year between 1990 and {max}', { max: currentYear + 1 }),
    ),
});

type FormValues = z.infer<typeof formSchema>;

const DEFAULT_VALUES: FormValues = {
  businessName: '',
  governmentId: '',
  registrationDate: '',
  countryCode: CountryCode.Israel,
  ownerEmail: '',
  ownerRole: 'business_owner',
  initialAccounterYear: '',
};

export type CreatedTenant = {
  businessId: string;
  businessName: string;
  ownerEmail: string;
  invitationLink: string;
};

export { invitationLinkFor };

type CreateTenantFormProps = {
  /** Called once a tenant was created, e.g. to read the tenant list again. */
  onCreated?: (tenant: CreatedTenant) => void;
  /** Shown as a "Done" button next to the invitation link, e.g. to close the dialog. */
  onDone?: () => void;
};

/**
 * Creates a client tenant (`bootstrapNewClient`) and shows the owner's invitation link to pass
 * on. Accounter sends no invitation email, so the link is the only way the owner gets in.
 * Super-admin only: the server refuses anyone else, and the dashboard that hosts this form is
 * shown to super-admins only.
 */
export function CreateTenantForm({ onCreated, onDone }: CreateTenantFormProps): ReactElement {
  const { bootstrapNewClient, fetching } = useBootstrapNewClient();
  const [created, setCreated] = useState<CreatedTenant | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const onSubmit = useCallback(
    async (values: FormValues) => {
      const ownerEmail = values.ownerEmail.trim().toLowerCase();
      const result = await bootstrapNewClient({
        input: {
          businessName: values.businessName.trim(),
          governmentId: values.governmentId.trim(),
          // Validated as YYYY-MM-DD by the schema above.
          registrationDate: values.registrationDate as TimelessDateString,
          countryCode: values.countryCode,
          ownerEmail,
          ownerRole: values.ownerRole,
          initialAccounterYear: values.initialAccounterYear
            ? Number(values.initialAccounterYear)
            : null,
        },
      });
      if (result) {
        const tenant = {
          businessId: result.business.id,
          businessName: result.business.name,
          ownerEmail,
          invitationLink: invitationLinkFor(result.invitationToken),
        };
        setCreated(tenant);
        onCreated?.(tenant);
      }
    },
    [bootstrapNewClient, onCreated],
  );

  const startOver = useCallback(() => {
    setCreated(null);
    form.reset(DEFAULT_VALUES);
  }, [form]);

  if (created) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          <strong>{created.businessName}</strong> {t('was created. Send this invitation link to')}{' '}
          <strong>{created.ownerEmail}</strong>.{' '}
          {t(
            'Accounter does not email it. The link is valid for 7 days and works only for someone signed in with that exact email address.',
          )}
        </p>
        <div className="flex gap-2">
          <Input
            readOnly
            value={created.invitationLink}
            aria-label={t('Invitation link')}
            onFocus={event => event.currentTarget.select()}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => void navigator.clipboard.writeText(created.invitationLink)}
          >
            <Copy className="size-4" />
            {t('Copy link')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            'This is the only time the link is shown: the server keeps a hash of it, not the link.',
          )}
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={startOver}>
            {t('Create another tenant')}
          </Button>
          {onDone && (
            <Button type="button" onClick={onDone}>
              {tc('button', 'Done')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <FormField
          control={form.control}
          name="businessName"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Business name')}</FormLabel>
              <FormControl>
                <Input placeholder={t('Example Ltd.')} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={form.control}
            name="governmentId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Government ID')}</FormLabel>
                <FormControl>
                  <Input inputMode="numeric" placeholder="515555555" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="registrationDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Registration date')}</FormLabel>
                <FormControl>
                  <Input type="date" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={form.control}
          name="countryCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Country')}</FormLabel>
              <ComboBox
                data={COUNTRY_OPTIONS}
                value={field.value}
                onChange={value => field.onChange(value ?? '')}
                onBlur={field.onBlur}
                ref={field.ref}
                placeholder={t('Select a country')}
                formPart
              />
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="ownerEmail"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Owner email')}</FormLabel>
              <FormControl>
                <Input type="email" placeholder="owner@example.com" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="ownerRole"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Owner role')}</FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t('Select a role')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {OWNER_ROLES.map(role => (
                    <SelectItem key={role.value} value={role.value}>
                      {role.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="initialAccounterYear"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('First Accounter year (optional)')}</FormLabel>
              <FormControl>
                <Input inputMode="numeric" placeholder={String(currentYear)} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" disabled={fetching}>
          {fetching ? t('Creating…') : t('Create tenant')}
        </Button>
      </form>
    </Form>
  );
}
