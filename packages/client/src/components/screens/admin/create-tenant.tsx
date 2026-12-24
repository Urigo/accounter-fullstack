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

/** The workspace request a tenant is created for: creating the tenant approves it. */
export type TenantRequest = {
  readonly id: string;
  /** The requester's verified sign-in address: the tenant's owner, and who gets invited. */
  readonly email: string;
  readonly companyName: string;
  readonly companyNumber: string;
  readonly banks: string;
  readonly accountant?: string | null;
  readonly note?: string | null;
};

type CreateTenantFormProps = {
  /**
   * A workspace request to approve. The form starts from its details, the owner is its requester
   * and cannot be changed, and creating the tenant marks the request approved.
   */
  request?: TenantRequest | null;
  /** Called once a tenant was created, e.g. to read the tenant list again. */
  onCreated?: (tenant: CreatedTenant) => void;
  /** Shown as a "Done" button next to the invitation link, e.g. to close the dialog. */
  onDone?: () => void;
};

/** What the requester wrote, beside the form that answers it. */
function RequestSummary({ request }: { request: TenantRequest }): ReactElement {
  const rows: [string, string | null | undefined][] = [
    [t('Banks and cards'), request.banks],
    [t('Accountant'), request.accountant],
    [t('Note'), request.note],
  ];
  return (
    <div className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="tenant-request-summary">
      <p className="font-medium">{t('Requested by {email}', { email: request.email })}</p>
      <dl className="mt-2 space-y-1">
        {rows
          .filter(([, value]) => !!value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="whitespace-pre-wrap break-words">
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

/**
 * Creates a client tenant (`bootstrapNewClient`) and shows the owner's invitation link to pass
 * on. Accounter sends no invitation email, so the link is the only way the owner gets in.
 * Super-admin only: the server refuses anyone else, and the dashboard that hosts this form is
 * shown to super-admins only.
 *
 * Given a workspace request, it is the request's approval: the tenant is created for the person
 * who asked, whose invitation then also shows on their welcome screen.
 */
export function CreateTenantForm({
  request,
  onCreated,
  onDone,
}: CreateTenantFormProps): ReactElement {
  const { bootstrapNewClient, fetching } = useBootstrapNewClient();
  const [created, setCreated] = useState<CreatedTenant | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: request
      ? {
          ...DEFAULT_VALUES,
          businessName: request.companyName,
          governmentId: request.companyNumber,
          ownerEmail: request.email,
        }
      : DEFAULT_VALUES,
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
          // The server invites the request's own login and marks the request approved, in the
          // transaction that creates the tenant.
          ...(request ? { workspaceRequestId: request.id } : {}),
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
    [bootstrapNewClient, onCreated, request],
  );

  const startOver = useCallback(() => {
    setCreated(null);
    form.reset(DEFAULT_VALUES);
  }, [form]);

  if (created) {
    return (
      <div className="flex flex-col gap-4">
        {request ? (
          <p className="text-sm" data-testid="tenant-request-approved">
            <strong>{created.businessName}</strong> {t('was created, and the request is approved.')}{' '}
            {t(
              '{email} finds the invitation on their welcome screen the next time they sign in, and can also open this link. Accounter does not email them, so tell them it is ready. The invitation is valid for 7 days.',
              { email: created.ownerEmail },
            )}
          </p>
        ) : (
          <p className="text-sm">
            <strong>{created.businessName}</strong> {t('was created. Send this invitation link to')}{' '}
            <strong>{created.ownerEmail}</strong>.{' '}
            {t(
              'Accounter does not email it. The link is valid for 7 days and works only for someone signed in with that exact email address.',
            )}
          </p>
        )}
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
          {/* An approved request is answered: another tenant starts from the dashboard. */}
          {request ? null : (
            <Button type="button" variant="outline" onClick={startOver}>
              {t('Create another tenant')}
            </Button>
          )}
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
        {request ? <RequestSummary request={request} /> : null}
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
                <Input
                  type="email"
                  placeholder="owner@example.com"
                  {...field}
                  readOnly={!!request}
                />
              </FormControl>
              {request ? (
                <p className="text-xs text-muted-foreground">
                  {t(
                    'The address the requester signed in with. The invitation goes to that login, so it cannot be changed here.',
                  )}
                </p>
              ) : null}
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
          {fetching
            ? t('Creating…')
            : request
              ? t('Approve and create tenant')
              : t('Create tenant')}
        </Button>
      </form>
    </Form>
  );
}
