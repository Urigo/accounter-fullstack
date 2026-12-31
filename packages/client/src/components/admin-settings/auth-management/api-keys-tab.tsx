import { useCallback, useState, type ReactElement, type ReactNode } from 'react';
import { KeyRound, Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { graphql } from 'react-relay';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form.js';
import { Input } from '@/components/ui/input.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { useGenerateApiKey } from '@/hooks/use-generate-api-key.js';
import { useRevokeApiKey } from '@/hooks/use-revoke-api-key.js';
import { numericDateLocale, t, tc } from '../../../i18n/index.js';
import type { ApiKeysTabQuery } from '../../../relay/__generated__/ApiKeysTabQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { CopyField } from '../../common/copy-field.js';
import { ConfirmationModal } from '../../common/index.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';

const apiKeysQuery = graphql`
  query ApiKeysTabQuery {
    listApiKeys {
      id
      name
      roleId
      hint
      expiresAt
      lastUsedAt
      createdAt
    }
  }
`;

// API keys may only be issued for automated roles (mirrors the server allow-list).
const API_KEY_ROLES = [
  { value: 'scraper', label: t('Scraper') },
  { value: 'gmail_listener', label: t('Gmail Listener') },
  { value: 'netsuite_bank_feed', label: t('NetSuite bank feed') },
] as const;

const EXPIRY_CHOICES = [
  { days: '90', label: t('90 days') },
  { days: '365', label: t('A year') },
  { days: '730', label: t('2 years') },
] as const;

const formSchema = z.object({
  name: z.string().trim().min(1, t('Name is required')),
  roleId: z.enum(['scraper', 'gmail_listener', 'netsuite_bank_feed']),
  expiresInDays: z.enum(['90', '365', '730']),
});

type FormValues = z.infer<typeof formSchema>;

/** When a key stops working. Those from before keys had to expire do not. */
function showExpiry(expiresAt: string | null | undefined): ReactNode {
  if (!expiresAt) {
    return t('Never');
  }
  const day = new Date(expiresAt).toLocaleDateString(numericDateLocale);
  return new Date(expiresAt) < new Date() ? (
    <span className="text-destructive">{t('Expired {date}', { date: day })}</span>
  ) : (
    day
  );
}

export function ApiKeysTab(): ReactElement {
  const [{ data, error }, refetch] = useSectionQuery<ApiKeysTabQuery>(apiKeysQuery, {});
  const { revokeApiKey, fetching: revoking } = useRevokeApiKey();

  const handleRevoke = useCallback(
    async (id: string) => {
      const result = await revokeApiKey(id);
      // Refetch on success and on a `false` result alike: a `false` means the key
      // is no longer active server-side (already revoked / not found), so the
      // stale row should be dropped. `undefined` is a thrown error, where we
      // leave the list untouched.
      if (result !== undefined) {
        void refetch();
      }
    },
    [revokeApiKey, refetch],
  );

  const isLoading = !data;
  const apiKeys = data?.listApiKeys ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-medium">{t('API Keys')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('Programmatic access keys for automated roles.')}
          </p>
        </div>
        <GenerateApiKeyDialog onCreated={refetch} />
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>{t('Failed to load API keys')}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : isLoading ? (
        <div className="flex justify-center p-8">
          <AccounterBarSpinner />
        </div>
      ) : apiKeys.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">{t('No API keys yet.')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Name')}</TableHead>
              <TableHead>{t('Role')}</TableHead>
              <TableHead>{t('Last Used')}</TableHead>
              <TableHead>{t('Created')}</TableHead>
              <TableHead>{t('Expires')}</TableHead>
              <TableHead className="text-end">{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {apiKeys.map(key => (
              <TableRow key={key.id}>
                <TableCell className="font-medium">
                  {key.name}
                  {key.hint ? (
                    <code dir="ltr" className="mx-2 text-xs font-normal text-muted-foreground">
                      …{key.hint}
                    </code>
                  ) : null}
                </TableCell>
                <TableCell>
                  {API_KEY_ROLES.find(role => role.value === key.roleId)?.label ?? key.roleId}
                </TableCell>
                <TableCell>
                  {key.lastUsedAt
                    ? new Date(key.lastUsedAt).toLocaleString(numericDateLocale)
                    : t('Never')}
                </TableCell>
                <TableCell>
                  {new Date(key.createdAt).toLocaleDateString(numericDateLocale)}
                </TableCell>
                <TableCell>{showExpiry(key.expiresAt)}</TableCell>
                <TableCell className="text-end">
                  <ConfirmationModal
                    onConfirm={() => handleRevoke(key.id)}
                    title={t(
                      'Revoke "{name}"? This cannot be undone and any client using it will lose access.',
                      { name: key.name },
                    )}
                  >
                    <Button variant="destructive" size="sm" disabled={revoking}>
                      <Trash2 className="size-4" />
                      {tc('access', 'Revoke')}
                    </Button>
                  </ConfirmationModal>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function GenerateApiKeyDialog({ onCreated }: { onCreated: () => Promise<void> }): ReactElement {
  const [open, setOpen] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const { generateApiKey, fetching } = useGenerateApiKey();

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', roleId: 'scraper', expiresInDays: '365' },
  });

  const onSubmit = useCallback(
    async (values: FormValues) => {
      const result = await generateApiKey({
        ...values,
        expiresInDays: Number(values.expiresInDays),
      });
      if (result?.apiKey) {
        setGeneratedKey(result.apiKey);
        void onCreated();
      }
    },
    [generateApiKey, onCreated],
  );

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (!next) {
        // Clear the one-time token and form once the dialog closes.
        setGeneratedKey(null);
        form.reset();
      }
    },
    [form],
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <KeyRound className="size-4" />
          {t('Generate New Key')}
        </Button>
      </DialogTrigger>
      <DialogContent
        // While the one-time token is visible, block outside-click / Escape
        // dismissal so it cannot be lost accidentally before being copied.
        onPointerDownOutside={event => {
          if (generatedKey) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={event => {
          if (generatedKey) {
            event.preventDefault();
          }
        }}
      >
        {generatedKey ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('API Key Created')}</DialogTitle>
              <DialogDescription>
                {t('Copy your key now — it will not be shown again.')}
              </DialogDescription>
            </DialogHeader>
            <Alert variant="destructive">
              <ShieldAlert className="size-4" />
              <AlertTitle>{t('Save this key immediately')}</AlertTitle>
              <AlertDescription>
                {t(
                  'For security, the plaintext key is shown only once and cannot be retrieved later.',
                )}
              </AlertDescription>
            </Alert>
            <CopyField value={generatedKey} label={t('API key')} />
            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {tc('button', 'Done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('Generate New API Key')}</DialogTitle>
              <DialogDescription>
                {t('Create a key for programmatic access. Choose a descriptive name and a role.')}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Name')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('e.g. Production Scraper')} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="roleId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Role')}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t('Select a role')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {API_KEY_ROLES.map(role => (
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
                  name="expiresInDays"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Works for')}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {EXPIRY_CHOICES.map(({ days, label }) => (
                            <SelectItem key={days} value={days}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
                <DialogFooter>
                  <Button type="submit" disabled={fetching}>
                    {fetching && <Loader2 className="size-4 animate-spin" />}
                    {t('Generate')}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
