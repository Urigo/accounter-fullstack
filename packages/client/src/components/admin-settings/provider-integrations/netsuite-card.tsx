import { useState, type ChangeEvent, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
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
import { ProviderKey, type ProviderCredentialsQuery } from '@/gql/graphql.js';
import { useDeleteProviderCredentials } from '@/hooks/use-delete-provider-credentials.js';
import { useNetSuiteConnection } from '@/hooks/use-netsuite-connection.js';
import { useSetNetSuiteCredentials } from '@/hooks/use-set-netsuite-credentials.js';

type StatusEntry = ProviderCredentialsQuery['providerCredentials'][number];

/** The server validates the key by parsing it; this only catches a wrong paste early */
export const netSuiteFormSchema = z.object({
  accountId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)?$/, 'An account ID such as 1234567 or 1234567_SB1'),
  clientId: z.string().trim().min(1, 'Required'),
  certificateId: z.string().trim().min(1, 'Required'),
  privateKey: z
    .string()
    .trim()
    .refine(
      value => /^-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(value),
      'Paste the private key (-----BEGIN PRIVATE KEY-----), not the certificate',
    ),
});

type FormValues = z.infer<typeof netSuiteFormSchema>;

const EMPTY_FORM: FormValues = { accountId: '', clientId: '', certificateId: '', privateKey: '' };

/** urql prefixes server errors with `[GraphQL] ` */
function errorText(error: Error): string {
  return error.message.replace(/^\[(?:GraphQL|Network)\] /, '');
}

function ConnectionCheck({
  fetching,
  error,
  account,
}: {
  fetching: boolean;
  error: Error | undefined;
  account: ReturnType<typeof useNetSuiteConnection>['data'];
}): ReactElement | null {
  if (fetching) {
    return <p className="text-sm text-gray-500">Checking the connection…</p>;
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>NetSuite did not answer</AlertTitle>
        <AlertDescription>{errorText(error)}</AlertDescription>
      </Alert>
    );
  }
  if (!account) {
    return null;
  }
  return (
    <div className="space-y-1 text-sm">
      <p>
        Account <span className="font-medium">{account.accountId}</span>
        {account.subsidiaries.length === 0
          ? ': the integration role sees no subsidiaries'
          : `, ${account.subsidiaries.length} ${account.subsidiaries.length === 1 ? 'subsidiary' : 'subsidiaries'}:`}
      </p>
      {account.subsidiaries.length > 0 && (
        <ul className="list-disc pl-5 text-gray-600">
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
  status?: StatusEntry;
  onSuccess: () => void;
}): ReactElement {
  const [connectOpen, setConnectOpen] = useState(false);
  const [checked, setChecked] = useState(false);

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
      // saving does not reach NetSuite, so check the new credentials right away
      checkConnection();
    }
  }

  async function handleDisconnect() {
    const result = await deleteCredentials({ provider: ProviderKey.Netsuite });
    if (result) {
      setChecked(false);
      onSuccess();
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
          {status ? 'Replace credentials' : 'Connect'}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{status ? 'Replace NetSuite credentials' : 'Connect NetSuite'}</DialogTitle>
          <DialogDescription>
            Accounter signs in with OAuth 2.0 client credentials. In NetSuite, create an integration
            record with the client credentials grant and the REST Web Services scope, then upload
            your certificate under Setup › Integration › OAuth 2.0 Client Credentials Setup and map
            it to an employee and a role.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="accountId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Account ID</FormLabel>
                  <FormControl>
                    <Input type="text" placeholder="1234567" autoComplete="off" {...field} />
                  </FormControl>
                  <FormDescription>
                    Setup › Company › Company Information. A sandbox ends with _SB1.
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
                  <FormLabel>Client ID</FormLabel>
                  <FormControl>
                    <Input type="text" autoComplete="off" {...field} />
                  </FormControl>
                  <FormDescription>
                    Shown once, when the integration record is saved.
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
                  <FormLabel>Certificate ID</FormLabel>
                  <FormControl>
                    <Input type="text" autoComplete="off" {...field} />
                  </FormControl>
                  <FormDescription>
                    Listed under OAuth 2.0 Client Credentials Setup after the upload.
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
                  <FormLabel>Private key</FormLabel>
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
                    The key the uploaded certificate was made from. It is stored encrypted and never
                    shown again.{' '}
                    <label className="cursor-pointer text-primary underline">
                      Load from a file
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
                {settingCredentials ? 'Saving…' : 'Save'}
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
        <CardDescription>Subsidiaries, employees and expense reports from NetSuite</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {status ? (
          <>
            <div className="flex flex-col gap-2">
              <Badge className="w-fit bg-green-600 text-white hover:bg-green-600">Connected</Badge>
              <p className="text-sm text-gray-500">
                Since {new Date(status.configuredAt).toLocaleDateString('en-US')}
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
          <p className="text-sm text-gray-500">Not connected</p>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {status && (
          <Button variant="outline" onClick={checkConnection} disabled={connection.fetching}>
            Test connection
          </Button>
        )}
        {connectDialog}
        {status && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={deletingCredentials}>
                Disconnect
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect NetSuite?</AlertDialogTitle>
                <AlertDialogDescription>
                  The saved credentials, private key included, are deleted. Nothing changes in
                  NetSuite, and you can reconnect at any time.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDisconnect} disabled={deletingCredentials}>
                  Disconnect
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </CardFooter>
    </Card>
  );
}
