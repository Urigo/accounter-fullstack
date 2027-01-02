import { useState, type FormEvent, type ReactElement } from 'react';
import { ClipboardCopy, RefreshCw, Settings2 } from 'lucide-react';
import { graphql } from 'react-relay';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { formatTimelessDate } from '../../helpers/dates.js';
import {
  useRefreshCompanyRegistryRecord,
  useSaveAuthorityAccount,
} from '../../hooks/use-authority-records.js';
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
import { t, tc } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import { cn } from '../../lib/utils.js';
import type { AuthoritiesQuery } from '../../relay/__generated__/AuthoritiesQuery.graphql.js';
import { RelayProvider } from '../../relay/relay-provider.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { LoadErrorAlert } from '../common/load-error-alert.js';
import { PageLayout } from '../layout/page-layout.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { Input } from '../ui/input.js';
import { Label } from '../ui/label.js';
import { Spinner } from '../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { Textarea } from '../ui/textarea.js';
import { Amount } from './amount.js';
import { DifferenceStatusBadge } from './authority-difference.js';
import { AuthorityFile } from './authority-file.js';
import { AuthoritySnapshotPanel, type SnapshotPanelTarget } from './authority-snapshot-panel.js';
import {
  ACCOUNT_KINDS,
  AUTHORITY_LABELS,
  AUTHORITY_OF_KIND,
  EXPORT_REASON_LABELS,
  exportListText,
  FREQUENCY_LABELS,
  isAccountKind,
  KIND_LABELS,
  labelOf,
  type AccountKind,
} from './helpers.js';

const authoritiesQuery = graphql`
  query AuthoritiesQuery {
    authorityAccounts {
      id
      kind
      fileNumber
      reportingFrequency
      note
      summary {
        lastSnapshotDate
        balanceDate
        authorityBalance
        booksBalance
        balanceStatus
        openDifferences
        draftSnapshots
        dueExports
      }
    }
    authorityExportRequests {
      id
      reason
      lastAsOfDate
      daysOverdue
      wholeHistory
      view {
        key
        accountKind
        title
        location
      }
    }
    authorityViews {
      key
      accountKind
      title
      location
      mode
      targets
      forms
      automatic
    }
  }
`;

type Data = AuthoritiesQuery['response'];
type Account = Data['authorityAccounts'][number];
type ExportRequest = Data['authorityExportRequests'][number];

/**
 * What each authority holds about the business, next to the books: a card per file, the exports
 * that are due, and the chosen file in full. The chosen file and its tab are in the address.
 */
export function Authorities(): ReactElement {
  return (
    <RelayProvider>
      <AuthoritiesScreen />
    </RelayProvider>
  );
}

function AuthoritiesScreen(): ReactElement {
  const { canReview } = usePayrollRole();
  const [searchParams, setSearchParams] = useSearchParams();
  const [{ data, fetching, error }, refetch] = useSectionQuery<AuthoritiesQuery>(
    authoritiesQuery,
    {},
    { keepPreviousData: true, quiet: true },
  );
  const [panel, setPanel] = useState<SnapshotPanelTarget | null>(null);
  const [settingsOf, setSettingsOf] = useState<AccountKind | null>(null);
  // Counts what was stored from this page, so the open file reads itself again.
  const [refreshKey, setRefreshKey] = useState(0);

  const fileParam = searchParams.get('file');
  const selected = isAccountKind(fileParam) ? fileParam : null;
  const accounts = data?.authorityAccounts ?? [];
  const accountOf = (kind: AccountKind): Account | undefined =>
    accounts.find(account => account.kind === kind);

  function select(kind: AccountKind): void {
    setSearchParams(
      previous => {
        const params = new URLSearchParams(previous);
        params.set('file', kind);
        params.delete('tab');
        params.delete('year');
        return params;
      },
      { replace: true },
    );
  }

  function changed(): void {
    void refetch();
    setRefreshKey(current => current + 1);
  }

  const selectedAccount = selected ? accountOf(selected) : undefined;

  return (
    <PageLayout
      title={t('Authorities')}
      description={t('What each authority holds about the business, next to the books.')}
      headerActions={
        canReview && (
          <Button onClick={() => setPanel(selected ? { kind: selected } : {})}>
            {t('Load an export')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-6">
        <LoadErrorAlert error={error} title={t('Could not load the files at the authorities')} />
        {fetching && !data && (
          <div className="flex justify-center py-8">
            <AccounterBarSpinner />
          </div>
        )}
        {data && (
          <>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {ACCOUNT_KINDS.map(kind => (
                <FileCard
                  key={kind}
                  kind={kind}
                  account={accountOf(kind)}
                  selected={selected === kind}
                  canEdit={canReview}
                  onOpen={() => select(kind)}
                  onSettings={() => setSettingsOf(kind)}
                  onChanged={changed}
                />
              ))}
            </div>
            {/* The file that was opened comes first: the list of exports can be long */}
            {selected &&
              (selectedAccount ? (
                <AuthorityFile
                  key={selectedAccount.id}
                  accountId={selectedAccount.id}
                  kind={selected}
                  canEdit={canReview}
                  onOpenSnapshot={snapshotId => setPanel({ snapshotId })}
                  onLoad={() => setPanel({ kind: selected })}
                  onChanged={() => void refetch()}
                  refreshKey={refreshKey}
                />
              ) : (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-hc-fg-2">
                  {selected === 'COMPANY_RECORD'
                    ? t(
                        'The record of the Companies Registrar was not fetched yet. Refresh it from its card.',
                      )
                    : t('Nothing was loaded for this file yet.')}
                </p>
              ))}
            {data.authorityExportRequests.length > 0 && (
              <ExportsDue
                requests={data.authorityExportRequests}
                canEdit={canReview}
                onLoad={request =>
                  setPanel({
                    kind: request.view.accountKind,
                    viewKey: request.view.key,
                  })
                }
              />
            )}
          </>
        )}
      </div>
      {panel && data && (
        <AuthoritySnapshotPanel
          target={panel}
          views={data.authorityViews}
          canEdit={canReview}
          onClose={() => setPanel(null)}
          onChanged={changed}
        />
      )}
      {settingsOf && (
        <FileSettingsDialog
          kind={settingsOf}
          account={accountOf(settingsOf)}
          onClose={() => setSettingsOf(null)}
          onSaved={changed}
        />
      )}
    </PageLayout>
  );
}

// ----- a card per file -----

function FileCard({
  kind,
  account,
  selected,
  canEdit,
  onOpen,
  onSettings,
  onChanged,
}: {
  kind: AccountKind;
  account: Account | undefined;
  selected: boolean;
  canEdit: boolean;
  onOpen: () => void;
  onSettings: () => void;
  onChanged: () => void;
}): ReactElement {
  const { fetching: refreshing, refreshCompanyRegistryRecord } = useRefreshCompanyRegistryRecord();
  const summary = account?.summary;
  const isRegistrar = kind === 'COMPANY_RECORD';

  async function refresh(): Promise<void> {
    if ((await refreshCompanyRegistryRecord()) !== null) {
      onChanged();
    }
  }

  return (
    <Card className={cn(selected && 'border-gray-900 ring-1 ring-gray-900')}>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle>{labelOf(KIND_LABELS, kind)}</CardTitle>
            <CardDescription>
              {labelOf(AUTHORITY_LABELS, AUTHORITY_OF_KIND[kind])}
              {account?.fileNumber && (
                <>
                  {' · '}
                  <bdi dir="ltr">{account.fileNumber}</bdi>
                </>
              )}
              {account?.reportingFrequency &&
                ` · ${labelOf(FREQUENCY_LABELS, account.reportingFrequency)}`}
            </CardDescription>
          </div>
          {canEdit && !isRegistrar && (
            <Button
              variant="ghost"
              size="icon"
              className="-mt-2 -me-2 shrink-0"
              aria-label={t('Details of the file')}
              title={t('Details of the file')}
              onClick={onSettings}
            >
              <Settings2 className="size-4" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isRegistrar ? (
          <p className="text-sm text-hc-fg-2">
            {summary?.lastSnapshotDate
              ? t('Accounter fetches this record itself. Last change seen on {date}.', {
                  date: formatTimelessDate(summary.lastSnapshotDate),
                })
              : t('Accounter fetches this record itself. It was not fetched yet.')}
          </p>
        ) : summary?.balanceDate ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col">
              <span className="text-xs text-hc-fg-2">{t('At the authority')}</span>
              <span className="text-lg font-semibold">
                <Amount value={summary.authorityBalance} />
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-xs text-hc-fg-2">{tc('authority', 'In the books')}</span>
              <span className="text-lg font-semibold">
                <Amount value={summary.booksBalance} />
              </span>
            </div>
            <div className="col-span-2 flex flex-wrap items-center gap-2 text-xs text-hc-fg-2">
              <DifferenceStatusBadge status={summary.balanceStatus} />
              {t('As shown on {date}', { date: formatTimelessDate(summary.balanceDate) })}
            </div>
          </div>
        ) : (
          <p className="text-sm text-hc-fg-2">{t('No balance of this file was loaded yet.')}</p>
        )}
        {summary && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <li className={cn(summary.openDifferences > 0 && 'font-medium text-amber-800')}>
              {summary.openDifferences === 1
                ? t('1 open difference')
                : t('{count} open differences', { count: summary.openDifferences })}
            </li>
            {summary.draftSnapshots > 0 && (
              <li>
                {summary.draftSnapshots === 1
                  ? t('1 draft to confirm')
                  : t('{count} drafts to confirm', { count: summary.draftSnapshots })}
              </li>
            )}
            {summary.dueExports > 0 && (
              <li>
                {summary.dueExports === 1
                  ? t('1 export due')
                  : t('{count} exports due', { count: summary.dueExports })}
              </li>
            )}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant={selected ? 'default' : 'outline'} size="sm" onClick={onOpen}>
            {t('Open the file')}
          </Button>
          {isRegistrar && canEdit && (
            <Button
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              {refreshing ? <Spinner /> : <RefreshCw className="size-4" />}
              {t('Refresh from the registrar')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ----- the exports that are due -----

function ExportsDue({
  requests,
  canEdit,
  onLoad,
}: {
  requests: readonly ExportRequest[];
  canEdit: boolean;
  onLoad: (request: ExportRequest) => void;
}): ReactElement {
  function copy(): void {
    const text = exportListText(
      requests.map(request => ({
        kind: request.view.accountKind,
        title: serverText(request.view.title),
        location: serverText(request.view.location),
        wholeHistory: request.wholeHistory,
      })),
    );
    void navigator.clipboard.writeText(text).then(
      () => toast.success(t('The list was copied')),
      () => toast.error(t('Could not copy the list')),
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{t('Exports that are due')}</CardTitle>
            <CardDescription>
              {t(
                'Pages of the authorities that were never loaded, or whose last export is too old to compare. Whoever has access to the systems exports them, and they are loaded here.',
              )}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={copy}>
            <ClipboardCopy className="size-4" />
            {t('Copy the list')}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tc('authority', 'File')}</TableHead>
              <TableHead>{t('Page')}</TableHead>
              <TableHead>{t('Where it is found')}</TableHead>
              <TableHead>{t('Why')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {requests.map(request => (
              <TableRow key={request.id}>
                <TableCell className="align-top whitespace-nowrap">
                  {labelOf(KIND_LABELS, request.view.accountKind)}
                </TableCell>
                <TableCell className="w-1/3 align-top font-medium whitespace-normal" dir="auto">
                  {serverText(request.view.title)}
                  {request.wholeHistory && (
                    <p className="text-xs font-normal text-hc-fg-2">
                      {t('every year since the file was opened')}
                    </p>
                  )}
                </TableCell>
                <TableCell className="w-2/5 align-top whitespace-normal" dir="auto">
                  {serverText(request.view.location)}
                </TableCell>
                <TableCell className="align-top whitespace-nowrap">
                  {labelOf(EXPORT_REASON_LABELS, request.reason)}
                  {request.lastAsOfDate && (
                    <p className="text-xs text-hc-fg-2">
                      {t('Last one shown on {date}', {
                        date: formatTimelessDate(request.lastAsOfDate),
                      })}
                    </p>
                  )}
                </TableCell>
                <TableCell className="text-end align-top">
                  {canEdit && (
                    <Button variant="outline" size="sm" onClick={() => onLoad(request)}>
                      {t('Load')}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

// ----- the details of a file -----

/** The number of a file and how often the business reports on it. Mounted is open. */
function FileSettingsDialog({
  kind,
  account,
  onClose,
  onSaved,
}: {
  kind: AccountKind;
  account: Account | undefined;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  const [fileNumber, setFileNumber] = useState(account?.fileNumber ?? '');
  const [frequency, setFrequency] = useState<string>(account?.reportingFrequency ?? '');
  const [note, setNote] = useState(account?.note ?? '');
  const { fetching, saveAuthorityAccount } = useSaveAuthorityAccount();

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const saved = await saveAuthorityAccount({
      kind,
      // An empty string clears the value; null would keep the stored one
      fileNumber: fileNumber.trim(),
      reportingFrequency: frequency === 'MONTHLY' || frequency === 'BI_MONTHLY' ? frequency : null,
      note: note.trim(),
    });
    if (saved) {
      onSaved();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={event => void onSubmit(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{labelOf(KIND_LABELS, kind)}</DialogTitle>
            <DialogDescription>
              {t('The details of this file at {authority}.', {
                authority: labelOf(AUTHORITY_LABELS, AUTHORITY_OF_KIND[kind]),
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="authority-file-number">{t('File number')}</Label>
            <Input
              id="authority-file-number"
              dir="ltr"
              value={fileNumber}
              onChange={event => setFileNumber(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="authority-frequency">{t('How often the business reports')}</Label>
            <select
              id="authority-frequency"
              className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
              value={frequency}
              onChange={event => setFrequency(event.target.value)}
            >
              <option value="">{t('Not set')}</option>
              {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="authority-note">{t('Note')}</Label>
            <Textarea
              id="authority-note"
              rows={2}
              value={note}
              onChange={event => setNote(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={fetching}>
              {fetching && <Spinner />}
              {t('Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
