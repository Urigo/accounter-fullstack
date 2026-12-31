import { useRef, useState, type FormEvent, type ReactElement } from 'react';
import { Building2, KeyRound, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { BusinessSummary } from '../../shared/types.js';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Skeleton,
} from '../components/accounter.js';
import { ChangeTag } from '../components/change-tag.js';
import { DangerAction } from '../components/danger-action.js';
import { PageHead, SectionHead, SettingRow, Status } from '../components/honeycomb.js';
import { LoadFailure } from '../components/load-failure.js';
import { SavedInput } from '../components/saved-input.js';
import { SecretInput } from '../components/secret-input.js';
import { useVaultData } from '../contexts/vault-data.js';
import { businessOfAccount } from '../lib/account-destinations.js';
import {
  addBusiness,
  ApiError,
  checkBusiness,
  errorMessage,
  NAME_NEEDED,
  removeBusiness,
  saveSettings,
  updateBusiness,
  type BusinessCheck,
} from '../lib/api.js';
import { plural } from '../lib/format.js';

/** Adds a business, or gives one another key. Either way Accounter is asked whose the key is. */
function KeyDialog({
  business,
  addressSaved,
  onClose,
}: {
  /** The business whose key is replaced. A new one has none. */
  business?: BusinessSummary;
  /** Settles once the server address the key is checked against is saved. */
  addressSaved: () => Promise<unknown>;
  onClose: () => void;
}): ReactElement {
  const { apply } = useVaultData();
  const [apiKey, setApiKey] = useState('');
  const [name, setName] = useState('');
  const [askName, setAskName] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setChecking(true);
    setError(null);
    try {
      // The address may have been typed just before this.
      await addressSaved();
      if (business) {
        apply({ businesses: await updateBusiness(business.id, { apiKey }) });
        toast.success(`${business.name} has a new API key`);
      } else {
        apply({ businesses: await addBusiness({ apiKey, ...(askName && { name }) }) });
        toast.success('Business added');
      }
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.message === NAME_NEEDED) setAskName(true);
      else {
        setError(
          errorMessage(
            e,
            business
              ? 'Could not replace the API key. Please try again.'
              : 'Could not add the business. Please try again.',
          ),
        );
      }
      setChecking(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-[420px]" onInteractOutside={e => e.preventDefault()}>
        <form className="grid gap-5" onSubmit={event => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>
              {business ? `Replace the API key of ${business.name}` : 'Add a business'}
            </DialogTitle>
            <DialogDescription>
              {business
                ? 'The new key has to belong to the same business.'
                : 'Its name comes from Accounter, with the key.'}
            </DialogDescription>
          </DialogHeader>
          <Field className="gap-2" data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="business-api-key">API key</FieldLabel>
            <SecretInput
              id="business-api-key"
              secret="API key"
              autoComplete="off"
              autoFocus
              value={apiKey}
              aria-invalid={error ? true : undefined}
              aria-describedby="business-api-key-help"
              onChange={event => setApiKey(event.target.value)}
            />
            {error ? (
              <FieldError id="business-api-key-help">{error}</FieldError>
            ) : (
              <FieldDescription id="business-api-key-help">
                Create it in Accounter, in that business, under Access Management → API Keys.
              </FieldDescription>
            )}
          </Field>
          {askName && (
            <Field className="gap-2">
              <FieldLabel htmlFor="business-name">Name</FieldLabel>
              <Input
                id="business-name"
                className="bg-hc-surface"
                autoFocus
                value={name}
                aria-describedby="business-name-help"
                onChange={event => setName(event.target.value)}
              />
              <FieldDescription id="business-name-help">
                Accounter accepts this key but didn’t say what its business is called.
              </FieldDescription>
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={checking || !apiKey.trim() || (askName && !name.trim())}
            >
              {checking ? 'Checking the key…' : business ? 'Replace key' : 'Add business'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveBusiness({
  business,
  accountCount,
  onClose,
}: {
  business: BusinessSummary;
  accountCount: number;
  onClose: () => void;
}): ReactElement {
  const { apply } = useVaultData();

  async function confirm() {
    try {
      apply({ businesses: await removeBusiness(business.id) });
      toast.success(`${business.name} removed`);
    } catch (error) {
      toast.error(errorMessage(error, 'Could not remove the business. Please try again.'));
    }
  }

  return (
    <AlertDialog open onOpenChange={open => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-[420px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {business.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its API key is deleted from the vault.
            {accountCount > 0 && (
              <>
                {' '}
                {accountCount === 1
                  ? 'The account that goes to it waits until you choose where it goes.'
                  : `The ${plural(accountCount, 'account')} that go to it wait until you choose where they go.`}
              </>
            )}{' '}
            Nothing changes in Accounter.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <DangerAction onClick={() => void confirm()}>Remove business</DangerAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function BusinessRow({
  business,
  accountCount,
  onReplaceKey,
  onRemove,
}: {
  business: BusinessSummary;
  accountCount: number;
  onReplaceKey: () => void;
  onRemove: () => void;
}): ReactElement {
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<BusinessCheck | null>(null);

  async function handleCheck() {
    setChecking(true);
    setCheck(null);
    try {
      setCheck(await checkBusiness(business.id));
    } catch (error) {
      setCheck({ ok: false, error: errorMessage(error, 'Could not check the API key.') });
    } finally {
      setChecking(false);
    }
  }

  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm font-semibold">{business.name}</p>
          <p className="text-sm text-hc-fg-2">
            {accountCount === 0
              ? 'No accounts go to it yet'
              : `${plural(accountCount, 'account')} ${accountCount === 1 ? 'goes' : 'go'} to it`}
            <span className="text-hc-fg-3"> · </span>
            API key ending <span className="hc-code-small">{business.keyHint}</span>
          </p>
        </div>
        <ChangeTag section="businesses" id={business.id} />
        {check?.ok && (
          <span role="status">
            <Status tone="success">Connected</Status>
          </span>
        )}
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={checking}
            aria-label={`Check ${business.name}`}
            onClick={() => void handleCheck()}
          >
            {checking ? 'Checking…' : 'Check'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Replace the API key of ${business.name}`}
            onClick={onReplaceKey}
          >
            <KeyRound aria-hidden="true" />
            Replace key
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${business.name}`}
            onClick={onRemove}
          >
            <Trash2 aria-hidden="true" />
            Remove
          </Button>
        </div>
      </div>
      {check && !check.ok && (
        <p role="alert" className="mt-2 text-sm text-hc-danger wrap-anywhere">
          {check.error}
        </p>
      )}
    </li>
  );
}

type OpenDialog = { kind: 'add' } | { kind: 'replace-key' | 'remove'; business: BusinessSummary };

/** Where accounts are uploaded to: the Accounter server, and an API key for each business. */
export function Businesses(): ReactElement {
  const { businesses, accounts, settings, failed, apply } = useVaultData();
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const addressSaving = useRef<Promise<unknown>>(Promise.resolve());

  const savedAddress = settings?.serverUrl ?? '';
  async function saveAddress(serverUrl: string) {
    if (serverUrl === savedAddress) return;
    try {
      apply({ settings: await saveSettings({ serverUrl }) });
    } catch (error) {
      toast.error(errorMessage(error, 'Could not save the address. Please try again.'));
    }
  }

  const accountsOf = (business: BusinessSummary) =>
    (accounts ?? []).filter(a => businessOfAccount(a, businesses ?? [])?.id === business.id).length;
  const close = () => setDialog(null);

  return (
    <div className="space-y-8">
      <PageHead
        title="Businesses"
        actions={
          <Button onClick={() => setDialog({ kind: 'add' })}>
            <Plus aria-hidden="true" />
            Add a business
          </Button>
        }
      >
        The Accounter businesses your accounts are uploaded to, each with an API key of its own.
      </PageHead>

      <LoadFailure what="the businesses" />

      {businesses === null && !failed && (
        <div aria-busy="true" aria-label="Loading businesses">
          <Skeleton className="h-28 rounded-hc-lg" />
        </div>
      )}
      {businesses?.length === 0 && (
        <Empty className="border border-dashed border-hc-line">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Building2 aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No businesses yet</EmptyTitle>
            <EmptyDescription>
              Add the business your accounts go to. Without one, nothing can be uploaded.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => setDialog({ kind: 'add' })}>
              Add your first business
            </Button>
          </EmptyContent>
        </Empty>
      )}
      {businesses && businesses.length > 0 && (
        <Card className="rounded-hc-lg">
          <ul aria-label="Businesses" className="divide-y divide-hc-line-subtle">
            {businesses.map(business => (
              <BusinessRow
                key={business.id}
                business={business}
                accountCount={accountsOf(business)}
                onReplaceKey={() => setDialog({ kind: 'replace-key', business })}
                onRemove={() => setDialog({ kind: 'remove', business })}
              />
            ))}
          </ul>
        </Card>
      )}

      {settings && (
        <section aria-label="Accounter server">
          <SectionHead title="Accounter server" />
          <SettingRow
            title="Server address"
            description="The GraphQL endpoint all the businesses are reached at, including its path."
            htmlFor="server-url"
          >
            <SavedInput
              id="server-url"
              type="url"
              className="w-80 max-w-full bg-hc-surface"
              placeholder="http://localhost:4000/graphql"
              aria-describedby="server-url-description"
              saved={savedAddress}
              onCommit={serverUrl => {
                addressSaving.current = saveAddress(serverUrl);
              }}
            />
          </SettingRow>
        </section>
      )}

      {(dialog?.kind === 'add' || dialog?.kind === 'replace-key') && (
        <KeyDialog
          business={dialog.kind === 'replace-key' ? dialog.business : undefined}
          addressSaved={() => addressSaving.current}
          onClose={close}
        />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveBusiness
          business={dialog.business}
          accountCount={accountsOf(dialog.business)}
          onClose={close}
        />
      )}
    </div>
  );
}
