import { useCallback, useState, type ReactElement } from 'react';
import { Copy, KeyRound, Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useQuery } from 'urql';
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
import { ListApiKeysDocument, type ListApiKeysQuery } from '@/gql/graphql.js';
import { writeToClipboard } from '@/helpers/clipboard.js';
import { useGenerateApiKey } from '@/hooks/use-generate-api-key.js';
import { useRevokeApiKey } from '@/hooks/use-revoke-api-key.js';
import { numericDateLocale, t, tc } from '../../../i18n/index.js';
import { ConfirmationModal } from '../../common/index.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ListApiKeys {
    listApiKeys {
      id
      name
      roleId
      lastUsedAt
      createdAt
    }
  }
`;

// API keys may only be issued for automated roles (mirrors the server allow-list).
const API_KEY_ROLES = [
  { value: 'scraper', label: t('Scraper') },
  { value: 'gmail_listener', label: t('Gmail Listener') },
] as const;

const formSchema = z.object({
  name: z.string().trim().min(1, t('Name is required')),
  roleId: z.enum(['scraper', 'gmail_listener']),
});

type FormValues = z.infer<typeof formSchema>;

type ApiKeyRow = ListApiKeysQuery['listApiKeys'][number];

export function ApiKeysTab(): ReactElement {
  const [{ data, fetching, error }, reexecuteQuery] = useQuery({ query: ListApiKeysDocument });
  const { revokeApiKey, fetching: revoking } = useRevokeApiKey();

  const refetch = useCallback(
    () => reexecuteQuery({ requestPolicy: 'network-only' }),
    [reexecuteQuery],
  );

  const handleRevoke = useCallback(
    async (id: string) => {
      const result = await revokeApiKey(id);
      // Refetch on success and on a `false` result alike: a `false` means the key
      // is no longer active server-side (already revoked / not found), so the
      // stale row should be dropped. `undefined` is a thrown error, where we
      // leave the list untouched.
      if (result !== undefined) {
        refetch();
      }
    },
    [revokeApiKey, refetch],
  );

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
      ) : fetching ? (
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
              <TableHead className="text-end">{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {apiKeys.map((key: ApiKeyRow) => (
              <TableRow key={key.id}>
                <TableCell className="font-medium">{key.name}</TableCell>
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

function GenerateApiKeyDialog({ onCreated }: { onCreated: () => void }): ReactElement {
  const [open, setOpen] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const { generateApiKey, fetching } = useGenerateApiKey();

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', roleId: 'scraper' },
  });

  const onSubmit = useCallback(
    async (values: FormValues) => {
      const result = await generateApiKey(values);
      if (result?.apiKey) {
        setGeneratedKey(result.apiKey);
        onCreated();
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

  const handleCopy = useCallback(() => {
    if (generatedKey) {
      writeToClipboard(generatedKey);
      toast.success(t('Copied'), { description: t('API key copied to clipboard') });
    }
  }, [generatedKey]);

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
            <div className="flex items-center gap-2">
              <Input readOnly value={generatedKey} className="font-mono text-xs" />
              <Button type="button" variant="outline" size="icon" onClick={handleCopy}>
                <Copy className="size-4" />
                <span className="sr-only">{t('Copy API key')}</span>
              </Button>
            </div>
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
