import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, useSearchParams } from 'react-router';
import { formatTimelessDate, formatTimelessDateString } from '../../helpers/dates.js';
import { t, tc } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import { cn } from '../../lib/utils.js';
import type { AuthorityFileQuery } from '../../relay/__generated__/AuthorityFileQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { ROUTES } from '../../router/routes.js';
import { LoadErrorAlert } from '../common/load-error-alert.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.js';
import { Amount } from './amount.js';
import { AuthorityDifferenceCell } from './authority-difference.js';
import { AuthorityPeriods } from './authority-periods.js';
import {
  CAPTURE_METHOD_LABELS,
  EVENT_MEANING_LABELS,
  FIGURE_LABELS,
  FILE_TAB_LABELS,
  FILING_VERSION_LABELS,
  FORM_LABELS,
  FREQUENCY_LABELS,
  KIND_LABELS,
  labelOf,
  MATCH_KIND_LABELS,
  parseFileTab,
  SNAPSHOT_STATUS_CLASSES,
  SNAPSHOT_STATUS_LABELS,
  TABS_OF_KIND,
  type AccountKind,
  type FileTab,
} from './helpers.js';

const fileQuery = graphql`
  query AuthorityFileQuery($id: UUID!) {
    authorityAccount(id: $id) {
      id
      kind
      balance {
        id
        asOfDate
        authorityBalance
        booksBalance
        booksNote
        difference {
          ...AuthorityDifference_difference
        }
        summaries {
          id
          asOfDate
          total
          view {
            key
            title
          }
          lines {
            id
            taxYear
            topicCode
            topicLabel
            charge
            interestAndLinkage
            fines
            reliefs
            payments
            balance
          }
        }
      }
      events {
        id
        coveredFrom
        coveredTo
        bankNote
        rows {
          id
          valueDate
          period
          taxYear
          topicLabel
          eventCode
          eventLabel
          meaning
          amount
          reference
          matchKind
          offsetAccountKind
          bankMovement {
            id
            chargeId
            date
            amount
            description
          }
          difference {
            ...AuthorityDifference_difference
          }
        }
        bankOnly {
          id
          chargeId
          date
          amount
          description
          difference {
            ...AuthorityDifference_difference
          }
        }
      }
      facts {
        key
        label
        authorityValue
        asOfDate
        validFrom
        booksValue
        hasBooksSide
        difference {
          ...AuthorityDifference_difference
        }
      }
      notices {
        id
        noticeType
        period
        taxYear
        amount
        state
        issuedAt
        dueAt
        reference
        difference {
          ...AuthorityDifference_difference
        }
      }
      annualFilings {
        filingKey
        form
        taxYear
        filedAt
        version
        assessmentType
        daysLate
        amountDue
        reference
        figures {
          name
          authority
          books
        }
        booksNote
        difference {
          ...AuthorityDifference_difference
        }
      }
      snapshots {
        id
        asOfDate
        status
        captureMethod
        rowCount
        createdAt
        view {
          key
          title
        }
        check {
          passed
        }
      }
    }
  }
`;

type Account = NonNullable<AuthorityFileQuery['response']['authorityAccount']>;

type SectionProps = {
  account: Account;
  canDecide: boolean;
  onChanged: () => void;
};

type Props = {
  accountId: string;
  kind: AccountKind;
  /** Whether the person may load snapshots and decide about differences. */
  canEdit: boolean;
  /** Opens the panel on a snapshot of this file. */
  onOpenSnapshot: (snapshotId: string) => void;
  /** Opens the panel on a new snapshot of this file. */
  onLoad: () => void;
  /** Called after a decision was saved or taken back, to read the cards again. */
  onChanged: () => void;
  /** Changes when something was stored elsewhere on the page, so the file is read again. */
  refreshKey: number;
};

const Day = ({ date }: { date: Parameters<typeof formatTimelessDate>[0] | null | undefined }) =>
  date ? <bdi dir="ltr">{formatTimelessDate(date)}</bdi> : <span>—</span>;

/** One file at an authority: what the authority shows about it against the books, tab by tab. */
export function AuthorityFile({
  accountId,
  kind,
  canEdit,
  onOpenSnapshot,
  onLoad,
  onChanged,
  refreshKey,
}: Props): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const [{ data, fetching, error }, refetch] = useSectionQuery<AuthorityFileQuery>(
    fileQuery,
    { id: accountId },
    { keepPreviousData: true, quiet: true },
  );
  // Something was stored elsewhere on the page (a snapshot loaded or confirmed): read again.
  const seenRefresh = useRef(refreshKey);
  useEffect(() => {
    if (seenRefresh.current !== refreshKey) {
      seenRefresh.current = refreshKey;
      void refetch();
    }
  }, [refreshKey, refetch]);
  const tab = parseFileTab(searchParams.get('tab'), kind);
  const account = data?.authorityAccount;

  function setTab(next: string): void {
    setSearchParams(
      previous => {
        const params = new URLSearchParams(previous);
        params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  }

  if (!account) {
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        <LoadErrorAlert error={error} title={t('Could not load the file')} />
        {fetching && <AccounterBarSpinner />}
        {!fetching && !error && <p>{t('This file at the authority was not found.')}</p>}
      </div>
    );
  }

  const changed = (): void => {
    void refetch();
    onChanged();
  };
  const section: SectionProps = { account, canDecide: canEdit, onChanged: changed };
  const content: Record<FileTab, () => ReactNode> = {
    balance: () => <Balance {...section} />,
    periods: () => (
      <AuthorityPeriods accountId={account.id} canDecide={canEdit} onChanged={onChanged} />
    ),
    movements: () => <Movements {...section} />,
    annual: () => <AnnualReports {...section} />,
    letters: () => <Letters {...section} />,
    details: () => <Details {...section} />,
    snapshots: () => <Snapshots account={account} onOpenSnapshot={onOpenSnapshot} />,
  };

  return (
    <section className="flex flex-col gap-4" aria-label={labelOf(KIND_LABELS, kind)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{labelOf(KIND_LABELS, kind)}</h2>
        <div className="flex items-center gap-3">
          {fetching && <AccounterBarSpinner className="h-3" />}
          {canEdit && kind !== 'COMPANY_RECORD' && (
            <Button variant="outline" size="sm" onClick={onLoad}>
              {t('Load an export')}
            </Button>
          )}
        </div>
      </div>
      <LoadErrorAlert error={error} title={t('Could not load the file')} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {TABS_OF_KIND[kind].map(value => (
            <TabsTrigger key={value} value={value}>
              {FILE_TAB_LABELS[value]}
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS_OF_KIND[kind].map(value => (
          <TabsContent key={value} value={value} className="pt-2">
            {value === tab && content[value]()}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}

const Nothing = ({ children }: { children: ReactNode }): ReactElement => (
  <p className="rounded-md border border-dashed p-6 text-center text-sm text-hc-fg-2">{children}</p>
);

const Note = ({ children }: { children: ReactNode }): ReactElement => (
  <p className="text-sm text-hc-fg-2" dir="auto">
    {children}
  </p>
);

// ----- balance -----

function Balance({ account, canDecide, onChanged }: SectionProps): ReactElement {
  const { balance } = account;
  if (balance.summaries.length === 0) {
    return (
      <Nothing>
        {t('No balance of this file was loaded yet. Load its account status page.')}
      </Nothing>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 rounded-md border p-4 sm:grid-cols-3">
        <Figure
          label={t('At the authority')}
          note={
            balance.asOfDate
              ? t('As shown on {date}', { date: formatTimelessDate(balance.asOfDate) })
              : undefined
          }
        >
          <Amount value={balance.authorityBalance} />
        </Figure>
        <Figure
          label={tc('authority', 'In the books')}
          note={balance.booksNote ? serverText(balance.booksNote) : t('On the same day')}
        >
          <Amount value={balance.booksBalance} />
        </Figure>
        <div className="flex flex-col gap-1">
          <span className="text-sm text-hc-fg-2">{t('Difference')}</span>
          <AuthorityDifferenceCell
            difference={balance.difference}
            accountId={account.id}
            subject={t('The balance of the file')}
            canDecide={canDecide}
            onChanged={onChanged}
          />
        </div>
      </div>
      <Note>
        {t('A positive amount is what the business owes, and a negative one is in its favour.')}
      </Note>
      {balance.summaries.map(summary => (
        <div key={summary.id} className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">
            {serverText(summary.view.title)}
            <span className="font-normal text-hc-fg-2">
              {' · '}
              <Day date={summary.asOfDate} />
            </span>
          </h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Tax year')}</TableHead>
                <TableHead>{t('Topic')}</TableHead>
                <TableHead className="text-end">{t('Charge')}</TableHead>
                <TableHead className="text-end">{t('Interest and linkage')}</TableHead>
                <TableHead className="text-end">{t('Fines')}</TableHead>
                <TableHead className="text-end">{t('Reliefs')}</TableHead>
                <TableHead className="text-end">{t('Payments')}</TableHead>
                <TableHead className="text-end">{t('Balance')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.lines.map(line => (
                <TableRow key={line.id}>
                  <TableCell>{line.taxYear ?? '—'}</TableCell>
                  <TableCell dir="auto">{line.topicLabel ?? line.topicCode ?? '—'}</TableCell>
                  <TableCell className="text-end">
                    <Amount value={line.charge} />
                  </TableCell>
                  <TableCell className="text-end">
                    <Amount value={line.interestAndLinkage} />
                  </TableCell>
                  <TableCell className="text-end">
                    <Amount value={line.fines} />
                  </TableCell>
                  <TableCell className="text-end">
                    <Amount value={line.reliefs} />
                  </TableCell>
                  <TableCell className="text-end">
                    <Amount value={line.payments} />
                  </TableCell>
                  <TableCell className="text-end font-medium">
                    <Amount value={line.balance} />
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell colSpan={7} className="font-medium">
                  {t('Total')}
                </TableCell>
                <TableCell className="text-end font-semibold">
                  <Amount value={summary.total} />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      ))}
    </div>
  );
}

function Figure({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-hc-fg-2">{label}</span>
      <span className="text-2xl font-semibold">{children}</span>
      {note && (
        <span className="text-xs text-hc-fg-2" dir="auto">
          {note}
        </span>
      )}
    </div>
  );
}

// ----- movements -----

function ChargeLink({ chargeId }: { chargeId: string | null | undefined }): ReactElement | null {
  if (!chargeId) {
    return null;
  }
  return (
    <Link
      to={ROUTES.CHARGES.DETAIL(chargeId)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-xs underline"
    >
      {t('Charge')}
      <ExternalLink className="size-3" />
    </Link>
  );
}

function Movements({ account, canDecide, onChanged }: SectionProps): ReactElement {
  const { events } = account;
  if (events.rows.length === 0 && events.bankOnly.length === 0) {
    return (
      <Nothing>
        {t('No movements of this file were loaded yet. Load its page of payments and charges.')}
      </Nothing>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {events.coveredFrom && events.coveredTo && (
        <Note>
          {t('The loaded pages cover {from} to {to}.', {
            from: formatTimelessDate(events.coveredFrom),
            to: formatTimelessDate(events.coveredTo),
          })}
        </Note>
      )}
      {events.bankNote && <Note>{serverText(events.bankNote)}</Note>}
      {events.rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Value date')}</TableHead>
              <TableHead>{t('Description')}</TableHead>
              <TableHead>{t('What it is')}</TableHead>
              <TableHead>{t('Period')}</TableHead>
              <TableHead className="text-end">{t('Amount')}</TableHead>
              <TableHead>{t('In the bank')}</TableHead>
              <TableHead>{t('Difference')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.rows.map(event => (
              <TableRow key={event.id}>
                <TableCell className="align-top">
                  <Day date={event.valueDate} />
                </TableCell>
                <TableCell className="align-top" dir="auto">
                  {event.eventLabel ?? event.topicLabel ?? '—'}
                  <p className="text-xs text-hc-fg-2">
                    {[event.eventCode, event.reference].filter(Boolean).join(' · ')}
                  </p>
                </TableCell>
                <TableCell className="align-top">
                  {labelOf(EVENT_MEANING_LABELS, event.meaning)}
                </TableCell>
                <TableCell className="align-top">
                  <bdi dir="ltr">{event.period ?? event.taxYear ?? '—'}</bdi>
                </TableCell>
                <TableCell className="text-end align-top">
                  <Amount value={event.amount} />
                </TableCell>
                <TableCell className="align-top text-sm">
                  {event.matchKind === 'OFFSET' && event.offsetAccountKind
                    ? t('Offset against {file}', {
                        file: labelOf(KIND_LABELS, event.offsetAccountKind),
                      })
                    : labelOf(MATCH_KIND_LABELS, event.matchKind)}
                  {event.bankMovement && (
                    <p className="text-xs text-hc-fg-2">
                      <Day date={event.bankMovement.date} />
                      {' · '}
                      <Amount value={event.bankMovement.amount} />{' '}
                      <ChargeLink chargeId={event.bankMovement.chargeId} />
                    </p>
                  )}
                </TableCell>
                <TableCell className="align-top">
                  <AuthorityDifferenceCell
                    difference={event.difference}
                    accountId={account.id}
                    subject={
                      event.valueDate
                        ? t('The movement of {date}', { date: formatTimelessDate(event.valueDate) })
                        : t('A movement at the authority')
                    }
                    canDecide={canDecide}
                    onChanged={onChanged}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {events.bankOnly.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t('In the bank, and not at the authority')}</h3>
          <Note>
            {t(
              'Bank movements with this authority, in the dates the loaded pages cover, that no movement at the authority matches.',
            )}
          </Note>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Date')}</TableHead>
                <TableHead>{t('Description')}</TableHead>
                <TableHead className="text-end">{t('Amount')}</TableHead>
                <TableHead>{t('Difference')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.bankOnly.map(movement => (
                <TableRow key={movement.id}>
                  <TableCell className="align-top">
                    <Day date={movement.date} />
                  </TableCell>
                  <TableCell className="align-top" dir="auto">
                    {movement.description ?? '—'} <ChargeLink chargeId={movement.chargeId} />
                  </TableCell>
                  <TableCell className="text-end align-top">
                    <Amount value={movement.amount} />
                  </TableCell>
                  <TableCell className="align-top">
                    {movement.difference && (
                      <AuthorityDifferenceCell
                        difference={movement.difference}
                        accountId={account.id}
                        subject={t('The bank movement of {date}', {
                          date: formatTimelessDate(movement.date),
                        })}
                        canDecide={canDecide}
                        onChanged={onChanged}
                      />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

// ----- annual reports -----

function AnnualReports({ account, canDecide, onChanged }: SectionProps): ReactElement {
  if (account.annualFilings.length === 0) {
    return (
      <Nothing>
        {t('No annual reports of this file were loaded yet. Load its list of reports.')}
      </Nothing>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Tax year')}</TableHead>
          <TableHead>{t('Form')}</TableHead>
          <TableHead>{t('Filed on')}</TableHead>
          <TableHead>{t('Version')}</TableHead>
          <TableHead className="text-end">{t('Amount due')}</TableHead>
          <TableHead>{t('Figures')}</TableHead>
          <TableHead>{t('Difference')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {account.annualFilings.map(filing => (
          <TableRow key={filing.filingKey}>
            <TableCell className="align-top font-medium">{filing.taxYear ?? '—'}</TableCell>
            <TableCell className="align-top">
              {labelOf(FORM_LABELS, filing.form)}
              {filing.assessmentType && (
                <p className="text-xs text-hc-fg-2" dir="auto">
                  {filing.assessmentType}
                </p>
              )}
            </TableCell>
            <TableCell className="align-top">
              <Day date={filing.filedAt} />
              {!!filing.daysLate && filing.daysLate > 0 && (
                <p className="text-xs text-amber-800">
                  {t('{days} days late', { days: filing.daysLate })}
                </p>
              )}
            </TableCell>
            <TableCell className="align-top">
              {labelOf(FILING_VERSION_LABELS, filing.version)}
            </TableCell>
            <TableCell className="text-end align-top">
              <Amount value={filing.amountDue} />
            </TableCell>
            <TableCell className="align-top text-xs">
              {filing.figures.map(figure => (
                <p key={figure.name}>
                  {labelOf(FIGURE_LABELS, figure.name)}: <Amount value={figure.authority} />
                  {' / '}
                  <Amount value={figure.books} />
                </p>
              ))}
              {filing.booksNote && (
                <p className="max-w-xs text-hc-fg-2" dir="auto">
                  {serverText(filing.booksNote)}
                </p>
              )}
            </TableCell>
            <TableCell className="align-top">
              <AuthorityDifferenceCell
                difference={filing.difference}
                accountId={account.id}
                subject={t('{form} of {year}', {
                  form: labelOf(FORM_LABELS, filing.form),
                  year: filing.taxYear ?? '—',
                })}
                canDecide={canDecide}
                onChanged={onChanged}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// ----- letters -----

function Letters({ account, canDecide, onChanged }: SectionProps): ReactElement {
  if (account.notices.length === 0) {
    return <Nothing>{t('No letters of this file were loaded yet.')}</Nothing>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Kind of letter')}</TableHead>
          <TableHead>{t('Issued on')}</TableHead>
          <TableHead>{t('Due on')}</TableHead>
          <TableHead>{t('Period')}</TableHead>
          <TableHead className="text-end">{t('Amount')}</TableHead>
          <TableHead>{t('State')}</TableHead>
          <TableHead>{t('Difference')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {account.notices.map(notice => (
          <TableRow key={notice.id}>
            <TableCell className="align-top" dir="auto">
              {notice.noticeType}
              {notice.reference && <p className="text-xs text-hc-fg-2">{notice.reference}</p>}
            </TableCell>
            <TableCell className="align-top">
              <Day date={notice.issuedAt} />
            </TableCell>
            <TableCell className="align-top">
              <Day date={notice.dueAt} />
            </TableCell>
            <TableCell className="align-top">
              <bdi dir="ltr">{notice.period ?? notice.taxYear ?? '—'}</bdi>
            </TableCell>
            <TableCell className="text-end align-top">
              <Amount value={notice.amount} />
            </TableCell>
            <TableCell className="align-top" dir="auto">
              {notice.state ?? '—'}
            </TableCell>
            <TableCell className="align-top">
              <AuthorityDifferenceCell
                difference={notice.difference}
                accountId={account.id}
                subject={notice.noticeType}
                canDecide={canDecide}
                onChanged={onChanged}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// ----- details on record -----

/** The books hold the reporting frequency as a setting, so it is shown the way the screen words it. */
function booksFactText(key: string, value: string | null | undefined): string {
  if (!value) return '—';
  return key === 'reporting_frequency' ? labelOf(FREQUENCY_LABELS, value) : value;
}

function Details({ account, canDecide, onChanged }: SectionProps): ReactElement {
  if (account.facts.length === 0) {
    return (
      <Nothing>
        {account.kind === 'COMPANY_RECORD'
          ? t(
              'The record of the Companies Registrar was not fetched yet. Refresh it from its card.',
            )
          : t('No details of this file were loaded yet. Load its page of file details.')}
      </Nothing>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Detail')}</TableHead>
          <TableHead>{t('At the authority')}</TableHead>
          <TableHead>{t('In Accounter')}</TableHead>
          <TableHead>{t('As shown on')}</TableHead>
          <TableHead>{t('Difference')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {account.facts.map(fact => (
          <TableRow key={fact.key}>
            <TableCell className="align-top font-medium">{serverText(fact.label)}</TableCell>
            <TableCell className="max-w-xs align-top whitespace-normal" dir="auto">
              {fact.authorityValue ?? '—'}
            </TableCell>
            <TableCell className="max-w-xs align-top whitespace-normal" dir="auto">
              {fact.hasBooksSide ? booksFactText(fact.key, fact.booksValue) : ''}
            </TableCell>
            <TableCell className="align-top">
              <Day date={fact.asOfDate} />
            </TableCell>
            <TableCell className="align-top">
              <AuthorityDifferenceCell
                difference={fact.difference}
                accountId={account.id}
                subject={serverText(fact.label)}
                canDecide={canDecide}
                onChanged={onChanged}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// ----- snapshots -----

function Snapshots({
  account,
  onOpenSnapshot,
}: {
  account: Account;
  onOpenSnapshot: (snapshotId: string) => void;
}): ReactElement {
  if (account.snapshots.length === 0) {
    return <Nothing>{t('Nothing was loaded for this file yet.')}</Nothing>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Page')}</TableHead>
          <TableHead>{t('As shown on')}</TableHead>
          <TableHead>{t('Status')}</TableHead>
          <TableHead>{t('How it was loaded')}</TableHead>
          <TableHead className="text-end">{t('Rows')}</TableHead>
          <TableHead>{t('Loaded on')}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {account.snapshots.map(snapshot => (
          <TableRow key={snapshot.id}>
            <TableCell className="font-medium whitespace-normal" dir="auto">
              {serverText(snapshot.view.title)}
            </TableCell>
            <TableCell>
              <Day date={snapshot.asOfDate} />
            </TableCell>
            <TableCell>
              <span
                className={cn(
                  'rounded-md border px-2 py-0.5 text-xs font-medium',
                  SNAPSHOT_STATUS_CLASSES[snapshot.status],
                )}
              >
                {labelOf(SNAPSHOT_STATUS_LABELS, snapshot.status)}
              </span>
              {snapshot.status === 'DRAFT' && !snapshot.check.passed && (
                <p className="mt-1 text-xs text-amber-800">{t('The rows do not add up yet')}</p>
              )}
            </TableCell>
            <TableCell>{labelOf(CAPTURE_METHOD_LABELS, snapshot.captureMethod)}</TableCell>
            <TableCell className="text-end tabular-nums">{snapshot.rowCount}</TableCell>
            <TableCell>
              <bdi dir="ltr">
                {formatTimelessDate(formatTimelessDateString(new Date(snapshot.createdAt)))}
              </bdi>
            </TableCell>
            <TableCell className="text-end">
              <Button variant="outline" size="sm" onClick={() => onOpenSnapshot(snapshot.id)}>
                {snapshot.status === 'DRAFT' ? t('Check and confirm') : tc('action', 'Open')}
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
