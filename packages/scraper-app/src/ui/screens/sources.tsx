import { useState, type ReactElement, type ReactNode } from 'react';
import { Landmark, Pencil, Plus, Trash2, X } from 'lucide-react';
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
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../components/accounter.js';
import { ChangeTag } from '../components/change-tag.js';
import { DangerAction } from '../components/danger-action.js';
import { DestinationSelect } from '../components/destination-select.js';
import { Banner, PageHead, SectionHead, Status } from '../components/honeycomb.js';
import { LoadFailure } from '../components/load-failure.js';
import { SourceDialog } from '../components/source-dialog.js';
import { useVaultData } from '../contexts/vault-data.js';
import { needsDecision } from '../lib/account-destinations.js';
import { deleteAccount, deleteSource, errorMessage, type VaultAccount } from '../lib/api.js';
import { plural } from '../lib/format.js';
import { screenHref } from '../lib/screens.js';
import { SOURCE_LABELS, type SourceConfig } from '../lib/source-types.js';
import { accountName, sourceDetail, sourceName } from '../lib/sources.js';

function AccountRow({
  account,
  undecided,
  children,
}: {
  account: VaultAccount;
  undecided: boolean;
  /** What tells it apart where accounts of several banks are listed together. */
  children?: ReactNode;
}): ReactElement {
  const { apply } = useVaultData();
  const name = accountName(account);

  async function forget() {
    try {
      apply({ accounts: await deleteAccount(account.id) });
      toast.success(`${name} was removed from the list`);
    } catch (error) {
      toast.error(errorMessage(error, 'Could not remove the account. Please try again.'));
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
      <div className="min-w-0 flex-1 basis-40 text-sm">
        <span className="hc-code">{name}</span>
        {children && <span className="ms-2 text-hc-fg-3">{children}</span>}
      </div>
      <ChangeTag section="accounts" id={account.id} />
      {undecided && <Status tone="warning">To decide</Status>}
      <div className="flex items-center gap-1">
        <DestinationSelect account={account} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-hc-fg-3"
              aria-label={`Remove ${name} from the list`}
              onClick={() => void forget()}
            >
              <X aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Remove it from the list. A run that finds it asks again.</TooltipContent>
        </Tooltip>
      </div>
    </li>
  );
}

function AccountList({
  accounts,
  businesses,
  showBank = false,
}: {
  accounts: readonly VaultAccount[];
  businesses: readonly BusinessSummary[];
  showBank?: boolean;
}): ReactElement {
  return (
    <ul className="divide-y divide-hc-line-subtle">
      {accounts.map(account => (
        <AccountRow
          key={account.id}
          account={account}
          undecided={needsDecision(account, businesses)}
        >
          {showBank && SOURCE_LABELS[account.sourceType]}
        </AccountRow>
      ))}
    </ul>
  );
}

function SourceSection({
  source,
  children,
  onEdit,
  onDelete,
}: {
  source: SourceConfig;
  children: ReactNode;
  onEdit: () => void;
  onDelete: () => void;
}): ReactElement {
  const name = sourceName(source);
  return (
    <Card role="group" aria-label={name} className="overflow-hidden rounded-hc-lg">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hc-line-subtle bg-hc-raised px-4 py-3">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="text-sm font-semibold">{name}</h2>
          <p className="text-sm text-hc-fg-2">{sourceDetail(source)}</p>
        </div>
        <ChangeTag section="sources" id={source.id} />
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" aria-label={`Edit ${name}`} onClick={onEdit}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Delete ${name}`} onClick={onDelete}>
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        </div>
      </div>
      {children}
    </Card>
  );
}

function DeleteSource({
  source,
  accountCount,
  onClose,
}: {
  source: SourceConfig;
  accountCount: number;
  onClose: () => void;
}): ReactElement {
  const { apply } = useVaultData();

  async function confirm() {
    try {
      apply({ sources: await deleteSource<SourceConfig>(source.id) });
      toast.success(`${sourceName(source)} deleted`);
    } catch (error) {
      toast.error(errorMessage(error, 'Could not delete the source. Please try again.'));
    }
  }

  return (
    <AlertDialog open onOpenChange={open => !open && onClose()}>
      <AlertDialogContent className="sm:max-w-[420px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {sourceName(source)}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its login and password are removed from the vault.
            {accountCount > 0 && (
              <>
                {' '}
                {accountCount === 1
                  ? 'Its account stays'
                  : `Its ${plural(accountCount, 'account')} stay`}{' '}
                in the list, with the business you chose, for another login that reads{' '}
                {accountCount === 1 ? 'it' : 'them'}.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <DangerAction onClick={() => void confirm()}>Delete source</DangerAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type OpenDialog = { kind: 'add' } | { kind: 'edit' | 'delete'; source: SourceConfig } | null;

/** The logins of the vault, each with its accounts and the business every one of them goes to. */
export function Sources(): ReactElement {
  const { sources, accounts, businesses, failed } = useVaultData();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [undecidedOnly, setUndecidedOnly] = useState(false);

  const all = accounts ?? [];
  const undecided = businesses ? all.filter(a => needsDecision(a, businesses)) : [];
  // Back to the whole list by itself once the last one is decided.
  const filtered = undecidedOnly && undecided.length > 0;
  const shown = filtered ? undecided : all;
  const accountsOf = (source: SourceConfig) => shown.filter(a => a.sourceId === source.id);
  const withoutLogin = shown.filter(a => !sources?.some(s => s.id === a.sourceId));
  const loaded = sources !== null && accounts !== null && businesses !== null;

  return (
    <div className="space-y-6">
      <PageHead
        title="Sources"
        actions={
          <Button onClick={() => setDialog({ kind: 'add' })}>
            <Plus aria-hidden="true" />
            Add a source
          </Button>
        }
      >
        Your bank and card logins, and the business each of their accounts goes to. An account also
        has to be set up in that business in Accounter.
      </PageHead>

      <LoadFailure what="the sources" />

      {businesses?.length === 0 && all.length > 0 && (
        <Banner
          tone="warning"
          title="There is no business to send accounts to yet"
          actions={
            <Button asChild size="sm" variant="outline">
              <a href={screenHref('businesses')}>Add a business</a>
            </Button>
          }
        />
      )}
      {undecided.length > 0 && businesses!.length > 0 && (
        <Banner
          tone="warning"
          title={
            undecided.length === 1
              ? 'One account waits for you to choose where it goes'
              : `${undecided.length} accounts wait for you to choose where they go`
          }
          actions={
            <Button
              size="sm"
              variant="outline"
              aria-pressed={filtered}
              onClick={() => setUndecidedOnly(only => !only)}
            >
              {filtered ? 'Show all accounts' : 'Show only these'}
            </Button>
          }
        >
          A run stops at them and asks.
        </Banner>
      )}

      {!loaded && !failed && (
        <div aria-busy="true" aria-label="Loading sources" className="space-y-4">
          <Skeleton className="h-36 rounded-hc-lg" />
          <Skeleton className="h-36 rounded-hc-lg" />
        </div>
      )}

      {loaded && sources.length === 0 && (
        <Empty className="border border-dashed border-hc-line">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Landmark aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No banks or cards yet</EmptyTitle>
            <EmptyDescription>
              Add the login of a bank or a card company. Its accounts are listed here once it runs.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => setDialog({ kind: 'add' })}>
              Add your first source
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {loaded && (
        <div className="space-y-4">
          {sources.map(source => {
            const own = accountsOf(source);
            if (filtered && own.length === 0) return null;
            return (
              <SourceSection
                key={source.id}
                source={source}
                onEdit={() => setDialog({ kind: 'edit', source })}
                onDelete={() => setDialog({ kind: 'delete', source })}
              >
                {own.length > 0 ? (
                  <AccountList accounts={own} businesses={businesses} />
                ) : (
                  <p className="px-4 py-3 text-sm text-hc-fg-3">
                    No accounts yet. They are listed here once it runs.
                  </p>
                )}
              </SourceSection>
            );
          })}
          {withoutLogin.length > 0 && (
            <section aria-label="Accounts without a login" className="space-y-3 pt-2">
              <SectionHead title="Accounts without a login" />
              <p className="text-sm text-hc-fg-2">
                Found with a login that is no longer here. What you chose still applies if another
                login of the same bank reads them.
              </p>
              <Card className="overflow-hidden rounded-hc-lg">
                <AccountList accounts={withoutLogin} businesses={businesses} showBank />
              </Card>
            </section>
          )}
        </div>
      )}

      {dialog?.kind === 'add' && <SourceDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && (
        <SourceDialog source={dialog.source} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteSource
          source={dialog.source}
          accountCount={all.filter(a => a.sourceId === dialog.source.id).length}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
