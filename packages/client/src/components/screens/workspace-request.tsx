import { useState, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { formatLongDate } from '../../helpers/dates.js';
import { useRequestWorkspace } from '../../hooks/use-request-workspace.js';
import { t } from '../../i18n/index.js';
import { ACCESS_REQUEST_EMAIL } from '../../lib/access-request.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';
import { Button } from '../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '../ui/form.js';
import { Input } from '../ui/input.js';
import { Textarea } from '../ui/textarea.js';

/**
 * A workspace request as this screen reads it, from `viewer.workspaceRequest` or from the answer
 * to sending one.
 */
export type WorkspaceRequestView = {
  id: string;
  email: string;
  companyName: string;
  companyNumber: string;
  banks: string;
  accountant?: string | null;
  note?: string | null;
  /** `PENDING`, `APPROVED` or `DECLINED`. */
  status: string;
  declineReason?: string | null;
  /** A `DateTime` is typed as a `Date` but arrives as an ISO string: either is read. */
  createdAt: Date | string;
  businessId?: string | null;
};

// The server holds the same limits (`workspace-request.helper.ts`); here they stop a long paste
// before it is sent.
const formSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, t('Company name is required'))
    .max(200, t('Keep it to {max} characters', { max: 200 })),
  companyNumber: z
    .string()
    .trim()
    .min(1, t('Company number is required'))
    .max(40, t('Keep it to {max} characters', { max: 40 })),
  banks: z
    .string()
    .trim()
    .min(1, t('Tell us which banks and cards the company uses'))
    .max(1000, t('Keep it to {max} characters', { max: 1000 })),
  accountant: z
    .string()
    .trim()
    .max(300, t('Keep it to {max} characters', { max: 300 })),
  note: z
    .string()
    .trim()
    .max(2000, t('Keep it to {max} characters', { max: 2000 })),
});

type FormValues = z.infer<typeof formSchema>;

function formValuesOf(request: WorkspaceRequestView | null): FormValues {
  return {
    companyName: request?.companyName ?? '',
    companyNumber: request?.companyNumber ?? '',
    banks: request?.banks ?? '',
    accountant: request?.accountant ?? '',
    note: request?.note ?? '',
  };
}

function formatSentOn(value: Date | string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : formatLongDate(date);
}

type WorkspaceRequestFormProps = {
  /** The details to start from: an open request being edited, or a declined one sent again. */
  request: WorkspaceRequestView | null;
  /** The address the person signed in with, which is the one that gets invited. */
  email?: string | null;
  submitLabel: string;
  onSent: (request: WorkspaceRequestView) => void;
  onCancel?: () => void;
};

function WorkspaceRequestForm({
  request,
  email,
  submitLabel,
  onSent,
  onCancel,
}: WorkspaceRequestFormProps): ReactElement {
  const { requestWorkspace, fetching } = useRequestWorkspace();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: formValuesOf(request),
  });

  const onSubmit = async (values: FormValues): Promise<void> => {
    const sent = await requestWorkspace({
      companyName: values.companyName,
      companyNumber: values.companyNumber,
      banks: values.banks,
      accountant: values.accountant || null,
      note: values.note || null,
    });
    if (sent) {
      onSent(sent);
    }
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="flex flex-col gap-3"
        data-testid="workspace-request-form"
      >
        <FormField
          control={form.control}
          name="companyName"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-[var(--pub-fg-2)]">{t('Company name')}</FormLabel>
              <FormControl>
                <Input
                  className="h-11 rounded-[10px] border-[var(--pub-line-strong)] bg-[var(--pub-bg-2)] px-3.5 text-[var(--pub-fg)] placeholder:text-[var(--pub-fg-3)] "
                  placeholder={t('Example Ltd.')}
                  {...field}
                />
              </FormControl>
              <FormMessage className="text-[var(--pub-danger)]" />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="companyNumber"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-[var(--pub-fg-2)]">{t('Company number')}</FormLabel>
              <FormControl>
                <Input
                  className="h-11 rounded-[10px] border-[var(--pub-line-strong)] bg-[var(--pub-bg-2)] px-3.5 text-[var(--pub-fg)] placeholder:text-[var(--pub-fg-3)] "
                  inputMode="numeric"
                  dir="ltr"
                  placeholder="515555555"
                  {...field}
                />
              </FormControl>
              <FormMessage className="text-[var(--pub-danger)]" />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="banks"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-[var(--pub-fg-2)]">
                {t('Banks and cards the company uses')}
              </FormLabel>
              <FormControl>
                <Textarea
                  className="min-h-24 rounded-[10px] border-[var(--pub-line-strong)] bg-[var(--pub-bg-2)] px-3.5 py-3 text-[var(--pub-fg)] placeholder:text-[var(--pub-fg-3)] "
                  placeholder={t('For example: Bank Hapoalim, Isracard, American Express')}
                  {...field}
                />
              </FormControl>
              <FormMessage className="text-[var(--pub-danger)]" />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="accountant"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-[var(--pub-fg-2)]">
                {t('Your accountant (optional)')}
              </FormLabel>
              <FormControl>
                <Input
                  className="h-11 rounded-[10px] border-[var(--pub-line-strong)] bg-[var(--pub-bg-2)] px-3.5 text-[var(--pub-fg)] placeholder:text-[var(--pub-fg-3)] "
                  {...field}
                />
              </FormControl>
              <FormMessage className="text-[var(--pub-danger)]" />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="note"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-[var(--pub-fg-2)]">
                {t('Anything else (optional)')}
              </FormLabel>
              <FormControl>
                <Textarea
                  className="min-h-24 rounded-[10px] border-[var(--pub-line-strong)] bg-[var(--pub-bg-2)] px-3.5 py-3 text-[var(--pub-fg)] placeholder:text-[var(--pub-fg-3)] "
                  {...field}
                />
              </FormControl>
              <FormMessage className="text-[var(--pub-danger)]" />
            </FormItem>
          )}
        />
        {email ? (
          <p className="text-sm text-muted-foreground">
            {t('We will invite {email}, the address you signed in with.', { email })}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button className="h-11 rounded-[10px] px-5" type="submit" disabled={fetching}>
            {fetching ? t('Sending…') : submitLabel}
          </Button>
          {onCancel ? (
            <Button
              className="h-11 rounded-[10px] border-[var(--pub-line-strong)] bg-transparent px-5 text-[var(--pub-fg)] shadow-xs hover:bg-[var(--pub-bg-2)] hover:text-[var(--pub-fg)]"
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={fetching}
            >
              {t('Cancel')}
            </Button>
          ) : null}
        </div>
      </form>
    </Form>
  );
}

/** What was sent, read back to the person who sent it. */
function RequestDetails({ request }: { request: WorkspaceRequestView }): ReactElement {
  const rows: [string, string | null | undefined][] = [
    [t('Company name'), request.companyName],
    [t('Company number'), request.companyNumber],
    [t('Banks and cards the company uses'), request.banks],
    [t('Your accountant'), request.accountant],
    [t('Anything else'), request.note],
    [t('Sign-in address'), request.email],
    [t('Sent on'), formatSentOn(request.createdAt)],
  ];
  return (
    <dl className="space-y-2 text-sm" data-testid="workspace-request-details">
      {rows
        .filter(([, value]) => !!value)
        .map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="whitespace-pre-wrap break-words">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
    </dl>
  );
}

type WorkspaceRequestSectionProps = {
  /** The person's latest request; null when they never sent one. */
  request: WorkspaceRequestView | null;
  /** The address the person signed in with. */
  email?: string | null;
  /** Called with the stored request once one was sent. */
  onSent: (request: WorkspaceRequestView) => void;
};

/**
 * "You want Accounter for your company", for a signed-in person with no workspace and no
 * invitation: the form that asks for one, and afterwards where the request stands.
 *
 * - No request yet: the form.
 * - An open request: "Request received" with what was sent. It can be edited, which replaces it.
 * - A declined one: that it was declined and why, and the form again, filled with what was sent.
 * - An approved one: its invitation is what lets the person in, and this is shown only when no
 *   invitation is waiting any more, so it says to write to us.
 */
export function WorkspaceRequestSection({
  request,
  email,
  onSent,
}: WorkspaceRequestSectionProps): ReactElement {
  const [editing, setEditing] = useState(false);

  const handleSent = (sent: WorkspaceRequestView): void => {
    setEditing(false);
    onSent(sent);
  };

  if (request?.status === 'APPROVED') {
    return (
      <p className="text-sm text-muted-foreground" data-testid="workspace-request-approved">
        {t(
          'Your request for {company} was approved, but its invitation is no longer open: an invitation stays open for seven days. Write to {email} and we will send a new one.',
          { company: request.companyName, email: ACCESS_REQUEST_EMAIL },
        )}
      </p>
    );
  }

  if (request?.status === 'PENDING' && !editing) {
    return (
      <div className="space-y-3" data-testid="workspace-request-received">
        <Alert className="rounded-[12px] border-[var(--pub-line)] bg-[var(--pub-bg-2)] text-[var(--pub-fg)]">
          <AlertTitle>{t('Request received')}</AlertTitle>
          <AlertDescription>
            {t(
              'We read every request ourselves. When yours is approved, an invitation appears on this screen: come back and choose Check again.',
            )}
          </AlertDescription>
        </Alert>
        <RequestDetails request={request} />
        <Button
          className="h-11 rounded-[10px] border-[var(--pub-line-strong)] bg-transparent px-5 text-[var(--pub-fg)] shadow-xs hover:bg-[var(--pub-bg-2)] hover:text-[var(--pub-fg)]"
          type="button"
          variant="outline"
          onClick={() => setEditing(true)}
        >
          {t('Edit request')}
        </Button>
      </div>
    );
  }

  if (request?.status === 'PENDING') {
    return (
      <WorkspaceRequestForm
        // A request that changed under the form (Check again) starts the form over.
        key={request.id}
        request={request}
        email={email}
        submitLabel={t('Update request')}
        onSent={handleSent}
        onCancel={() => setEditing(false)}
      />
    );
  }

  const declined = request?.status === 'DECLINED' ? request : null;

  return (
    <div className="space-y-3">
      {declined ? (
        <Alert
          variant="destructive"
          className="rounded-[12px] border-[var(--pub-danger)] bg-[var(--pub-card-2)] text-[var(--pub-danger)]"
          data-testid="workspace-request-declined"
        >
          <AlertTitle className="text-[var(--pub-danger)]">
            {t('Your request for {company} was declined', { company: declined.companyName })}
          </AlertTitle>
          <AlertDescription>
            {/* The reason is what the person who decided wrote: shown as it is. */}
            {declined.declineReason ? (
              <p>
                <bdi>{declined.declineReason}</bdi>
              </p>
            ) : null}
            <p>{t('You can change the details below and send it again.')}</p>
          </AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t(
            "We open a workspace for each company ourselves. Tell us about the company and we will invite this address once it's approved.",
          )}
        </p>
      )}
      <WorkspaceRequestForm
        key={declined?.id ?? 'new'}
        request={declined}
        email={email}
        submitLabel={t('Send request')}
        onSent={handleSent}
      />
      <p className="text-sm text-muted-foreground">
        {t('Or write to {email}', { email: ACCESS_REQUEST_EMAIL })}
      </p>
    </div>
  );
}
