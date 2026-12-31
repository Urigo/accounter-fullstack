import { useContext, useState, type ChangeEvent, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.js';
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
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form.js';
import { Input } from '@/components/ui/input.js';
import { Textarea } from '@/components/ui/textarea.js';
import { ProviderKey } from '@/gql/schema-types.js';
import { useDeleteProviderCredentials } from '@/hooks/use-delete-provider-credentials.js';
import { useNetSuiteConnection, type NetSuiteConnection } from '@/hooks/use-netsuite-connection.js';
import type { ProviderCredentialStatus } from '@/hooks/use-provider-credentials.js';
import { useSetNetSuiteCredentials } from '@/hooks/use-set-netsuite-credentials.js';
import { requestErrorMessage } from '../../../helpers/response-error.js';
import { numericDateLocale, t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import { ROUTES } from '../../../router/routes.js';

/** The server validates the key by parsing it; this only catches a wrong paste early */
export const netSuiteFormSchema = z.object({
  accountId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)?$/, t('An account ID such as 1234567 or 1234567_SB1')),
  clientId: z.string().trim().min(1, t('Required')),
  certificateId: z.string().trim().min(1, t('Required')),
  privateKey: z
    .string()
    .trim()
    .refine(
      value => /^-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(value),
      t('Paste the private key (-----BEGIN PRIVATE KEY-----), not the certificate'),
    ),
});

type FormValues = z.infer<typeof netSuiteFormSchema>;

const EMPTY_FORM: FormValues = { accountId: '', clientId: '', certificateId: '', privateKey: '' };

function ConnectionCheck({
  fetching,
  error,
  account,
}: {
  fetching: boolean;
  error: Error | undefined;
  account: NetSuiteConnection['data'];
}): ReactElement | null {
  if (fetching) {
    return <p className="text-sm text-gray-500">{t('Checking the connection…')}</p>;
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t('NetSuite did not answer')}</AlertTitle>
        <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
      </Alert>
    );
  }
  if (!account) {
    return null;
  }
  return (
    <div className="space-y-1 text-sm">
      <p>
        {account.subsidiaries.length === 0
          ? t('Account {accountId}: the integration role sees no subsidiaries', {
              accountId: account.accountId,
            })
          : account.subsidiaries.length === 1
            ? t('Account {accountId}, 1 subsidiary:', { accountId: account.accountId })
            : t('Account {accountId}, {count} subsidiaries:', {
                accountId: account.accountId,
                count: account.subsidiaries.length,
              })}
      </p>
      {account.subsidiaries.length > 0 && (
        <ul className="list-disc ps-5 text-gray-600">
          {account.subsidiaries.map(subsidiary => (
            <li key={subsidiary.id}>
              {subsidiary.name}
              {[subsidiary.countryCode, subsidiary.currency].some(Boolean) &&
                ` (${[subsidiary.countryCode, subsidiary.currency].filter(Boolean).join(', ')})`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function NetSuiteCard({
  status,
  onSuccess,
}: {
  status?: ProviderCredentialStatus;
  onSuccess: () => void;
}): ReactElement {
  const [connectOpen, setConnectOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  // the menu shows NetSuite's screens once it is connected
  const { refreshUserContext } = useContext(UserContext);

  const { fetching: settingCredentials, setCredentials } = useSetNetSuiteCredentials();
  const { fetching: deletingCredentials, deleteCredentials } = useDeleteProviderCredentials();
  const connection = useNetSuiteConnection();

  const form = useForm<FormValues>({
    resolver: zodResolver(netSuiteFormSchema),
    defaultValues: EMPTY_FORM,
  });

  function checkConnection() {
    setChecked(true);
    connection.check();
  }

  async function onSubmit(values: FormValues) {
    const result = await setCredentials(values);
    // a CommonError has already been shown and resolves to nothing
    if (result) {
      setConnectOpen(false);
      form.reset(EMPTY_FORM);
      onSuccess();
      void refreshUserContext?.();
      // saving does not reach NetSuite, so check the new credentials right away
      checkConnection();
    }
  }

  async function handleDisconnect() {
    const result = await deleteCredentials({ provider: ProviderKey.Netsuite });
    if (result) {
      setChecked(false);
      onSuccess();
      void refreshUserContext?.();
    }
  }

  async function loadKeyFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // the same file can be picked again after a fix
    event.target.value = '';
    if (!file) {
      return;
    }
    form.setValue('privateKey', await file.text(), { shouldValidate: true, shouldDirty: true });
  }

  const connectDialog = (
    <Dialog
      open={connectOpen}
      onOpenChange={open => {
        setConnectOpen(open);
        if (!open) form.reset(EMPTY_FORM);
      }}
    >
      <DialogTrigger asChild>
        <Button variant={status ? 'outline' : 'default'}>
          {status ? t('Replace credentials') : t('Connect')}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {status ? t('Replace NetSuite credentials') : t('Connect NetSuite')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'Accounter signs in with OAuth 2.0 client credentials. In NetSuite, create an integration record with the client credentials grant and the REST Web Services scope, then upload your certificate under Setup › Integration › OAuth 2.0 Client Credentials Setup and map it to an employee and a role.',
            )}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="accountId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Account ID')}</FormLabel>
                  <FormControl>
                    <Input type="text" placeholder="1234567" autoComplete="off" {...field} />
                  </FormControl>
                  <FormDescription>
                    {t('Setup › Company › Company Information. A sandbox ends with _SB1.')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="clientId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Client ID')}</FormLabel>
                  <FormControl>
                    <Input type="text" autoComplete="off" {...field} />
                  </FormControl>
                  <FormDescription>
                    {t('Shown once, when the integration record is saved.')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="certificateId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Certificate ID')}</FormLabel>
                  <FormControl>
                    <Input type="text" autoComplete="off" {...field} />
                  </FormControl>
                  <FormDescription>
                    {t('Listed under OAuth 2.0 Client Credentials Setup after the upload.')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="privateKey"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Private key')}</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={5}
                      spellCheck={false}
                      autoComplete="off"
                      className="font-mono text-xs"
                      placeholder="-----BEGIN PRIVATE KEY-----"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    {t(
                      'The key the uploaded certificate was made from. It is stored encrypted and never shown again.',
                    )}{' '}
                    <label className="cursor-pointer text-primary underline">
                      {t('Load from a file')}
                      <input
                        type="file"
                        accept=".pem,.key,.txt"
                        className="sr-only"
                        onChange={loadKeyFile}
                      />
                    </label>
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="submit" disabled={settingCredentials}>
                {settingCredentials ? t('Saving…') : t('Save')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Oracle NetSuite</CardTitle>
        <CardDescription>
          {t('Expenses, trips, payments and bank lines, both ways')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {status ? (
          <>
            <div className="flex flex-col gap-2">
              <Badge className="w-fit bg-green-600 text-white hover:bg-green-600">
                {t('Connected')}
              </Badge>
              <p className="text-sm text-gray-500">
                {t('Since {date}', {
                  date: new Date(status.configuredAt).toLocaleDateString(numericDateLocale),
                })}
              </p>
            </div>
            {checked && (
              <ConnectionCheck
                fetching={connection.fetching}
                error={connection.error}
                account={connection.data}
              />
            )}
          </>
        ) : (
          <p className="text-sm text-gray-500">{t('Not connected')}</p>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {status && (
          <Button variant="outline" onClick={checkConnection} disabled={connection.fetching}>
            {t('Test connection')}
          </Button>
        )}
        {status && (
          <Button variant="outline" asChild>
            <Link to={ROUTES.NETSUITE.SETTINGS}>{t('NetSuite Settings')}</Link>
          </Button>
        )}
        {connectDialog}
        {status && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={deletingCredentials}>
                {t('Disconnect')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('Disconnect NetSuite?')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t(
                    'The saved credentials, private key included, are deleted. Nothing changes in NetSuite, and you can reconnect at any time.',
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={handleDisconnect} disabled={deletingCredentials}>
                  {t('Disconnect')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardFooter>
    </Card>
  );
}
