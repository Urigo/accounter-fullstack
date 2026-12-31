import { useEffect, useId, useState, type ReactElement, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, RotateCw } from 'lucide-react';
import type { BusinessSummary } from '../../../shared/types.js';
import type { ClientMessage } from '../../../shared/ws-protocol.js';
import { useVaultData } from '../../contexts/vault-data.js';
import { businessOfAccount, needsDecision } from '../../lib/account-destinations.js';
import type { VaultAccount } from '../../lib/api.js';
import { formatDuration, formatMoment, joinWords, plural } from '../../lib/format.js';
import {
  accountProgress,
  describeActivity,
  hasProgress,
  monthProgress,
  taskWarnings,
} from '../../lib/progress.js';
import { countNewTransactions } from '../../lib/rows.js';
import { screenHref } from '../../lib/screens.js';
import type { SourceConfig } from '../../lib/source-types.js';
import { findAccount } from '../../lib/sources.js';
import { isFinished, type TaskState, type TaskStatus } from '../../lib/ws.js';
import {
  Button,
  Card,
  Checkbox,
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../accounter.js';
import { Banner, Status, Steps, type Tone } from '../honeycomb.js';
import { TextLink } from '../text-link.js';
import { ChangedRowsSection } from './changed-rows.js';
import { MissingAccountsPanel } from './missing-accounts.js';
import { NewRowsSection } from './new-rows.js';
import { PendingAccounts, UndecidedAccounts } from './pending-accounts.js';
import { RestatementReview } from './restatement-review.js';

/** What a source did in the last run this app remembers. */
export type LastRun = { at: string; status: 'done' | 'error' | 'blocked' };

const STATUS: Record<TaskStatus, { tone: Tone; label: string; pulse?: boolean }> = {
  pending: { tone: 'neutral', label: 'Waiting' },
  running: { tone: 'info', label: 'Running', pulse: true },
  'otp-required': { tone: 'warning', label: 'Needs a code', pulse: true },
  'accounts-pending': { tone: 'warning', label: 'Needs accounts', pulse: true },
  'restatements-pending': { tone: 'warning', label: 'Needs review', pulse: true },
  done: { tone: 'success', label: 'Done' },
  error: { tone: 'danger', label: 'Failed' },
  blocked: { tone: 'warning', label: 'Stopped' },
  interrupted: { tone: 'neutral', label: 'Unknown' },
};

/** Counts up while a task runs. */
function Elapsed({ since }: { since: number }): ReactElement {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{formatDuration(now - since)}</>;
}

/** Where a source's accounts go: `2 accounts → Example Ltd`. */
function Destinations({
  accounts,
  businesses,
}: {
  accounts: readonly VaultAccount[];
  businesses: readonly BusinessSummary[];
}): ReactElement {
  if (accounts.length === 0) {
    return <span className="text-hc-fg-3">Its accounts are listed once it runs</span>;
  }
  const undecided = accounts.filter(a => needsDecision(a, businesses)).length;
  const ignored = accounts.filter(a => a.status === 'ignored').length;
  const parts: ReactNode[] = businesses.flatMap(business => {
    const count = accounts.filter(a => businessOfAccount(a, businesses)?.id === business.id).length;
    if (count === 0) return [];
    return [
      <span key={business.id} className="inline-flex items-center gap-1">
        {plural(count, 'account')}
        <ArrowRight className="size-3.5 text-hc-fg-3" aria-label="to" />
        {business.name}
      </span>,
    ];
  });
  if (undecided > 0) {
    parts.push(
      <Status key="undecided" tone="warning">
        <TextLink href={screenHref('sources')}>{undecided} to decide</TextLink>
      </Status>,
    );
  }
  if (ignored > 0) {
    parts.push(
      <span key="ignored" className="text-hc-fg-3">
        {ignored} not scraped
      </span>,
    );
  }
  return <>{parts}</>;
}

/** What a source that ended brought in, in one line. */
function ResultLine({ state }: { state: TaskState }): ReactElement {
  const count = countNewTransactions(state);
  const changed = state.changedTransactions?.length ?? 0;
  const businesses = state.businesses ?? [];
  // How it splits, for a source whose accounts go to more than one business.
  const byBusiness =
    count > 0 && businesses.length > 1
      ? businesses.map(
          b => `${countNewTransactions(state, b.id).toLocaleString('en-US')} in ${b.name}`,
        )
      : [];
  return (
    <>
      <span>
        <span className={cn(count > 0 && 'font-medium text-hc-fg')}>
          {count > 0 ? `${count.toLocaleString('en-US')} new` : 'Nothing new'}
        </span>
        {byBusiness.length > 0 && <>: {joinWords(byBusiness)}</>}
      </span>
      {changed > 0 && <span>{changed.toLocaleString('en-US')} changed</span>}
      {(state.skipped ?? 0) > 0 && (
        <span className="text-hc-fg-3">{state.skipped!.toLocaleString('en-US')} already there</span>
      )}
    </>
  );
}

/** Every step of a source: a row of bars for each account, and one for its months. */
function TaskProgress({
  state,
  source,
}: {
  state: TaskState;
  source: SourceConfig | undefined;
}): ReactElement {
  const { accounts, businesses } = useVaultData();
  const finished = isFinished(state.status);
  const all = state.accountSteps ?? [];
  const read = all.filter(account => account.vaultStatus !== 'ignored');
  const ignored = all.filter(account => account.vaultStatus === 'ignored');

  return (
    <div className="space-y-5">
      {read.map(account => {
        const record = findAccount(accounts, source, account.accountId);
        const business = record && businessOfAccount(record, businesses ?? []);
        return (
          <div key={account.accountId} className="space-y-2.5">
            <p className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="hc-code">{account.accountId}</span>
              {business && (
                <span className="inline-flex items-center gap-1.5 text-hc-fg-2">
                  <ArrowRight className="size-3.5 text-hc-fg-3" aria-label="to" />
                  {business.name}
                </span>
              )}
            </p>
            <Steps
              label={`Steps of account ${account.accountId}`}
              steps={accountProgress(account, source, finished)}
            />
          </div>
        );
      })}
      {(state.monthSteps?.length ?? 0) > 0 && (
        <Steps
          label={read.length > 0 ? 'Steps of the source' : 'Months'}
          steps={monthProgress(state.monthSteps!, finished, state.stepWarnings)}
        />
      )}
      {ignored.length > 0 && (
        <p className="text-sm text-hc-fg-3">
          Not scraped, as you chose: {ignored.map(a => a.accountId).join(', ')}
        </p>
      )}
    </div>
  );
}

function FoldedProgress(props: {
  state: TaskState;
  source: SourceConfig | undefined;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="hc-focus flex cursor-pointer items-center gap-1.5 rounded-hc-xs text-sm font-medium text-hc-fg-2 hover:text-hc-fg">
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 text-hc-fg-3 transition-transform', !open && '-rotate-90')}
        />
        Steps
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-4">
        <TaskProgress {...props} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function Warnings({ state }: { state: TaskState }): ReactElement | null {
  const warnings = taskWarnings(state);
  if (warnings.length === 0) return null;
  return (
    <Banner tone="warning" label="Warnings" title={plural(warnings.length, 'warning')}>
      <ul className="mt-1 space-y-1">
        {warnings.map(({ where, message }, index) => (
          // Two steps can send the same line, so the position keeps the keys apart.
          <li key={`${index}-${message}`} className="wrap-anywhere">
            {where && <span className="font-medium text-hc-fg">{where}: </span>}
            {message}
          </li>
        ))}
      </ul>
    </Banner>
  );
}

function Failure({ state }: { state: TaskState }): ReactElement {
  return (
    <>
      {state.missingAccounts && <MissingAccountsPanel missing={state.missingAccounts} />}
      <Banner tone="danger" role="alert" title={state.error}>
        {state.details && <p className="whitespace-pre-wrap wrap-anywhere">{state.details}</p>}
        {state.technical && <p>The full error is in the browser’s developer console.</p>}
      </Banner>
    </>
  );
}

/** What a task shows under its header, which depends on where it is. */
function TaskBody({
  id,
  state,
  source,
  send,
  onEnterCode,
}: {
  id: string;
  state: TaskState;
  source: SourceConfig | undefined;
  send: (msg: ClientMessage) => void;
  onEnterCode: () => void;
}): ReactElement {
  const finished = isFinished(state.status);
  return (
    <>
      {state.status === 'otp-required' && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button size="sm" onClick={onEnterCode}>
            Enter the code
          </Button>
          <span className="text-hc-fg-2">The bank sent it to your phone or email.</span>
        </div>
      )}
      {state.status === 'accounts-pending' && (
        <PendingAccounts
          state={state}
          source={source}
          onRecheck={() => send({ type: 'accounts-recheck', sourceId: id })}
          onCancel={() => send({ type: 'accounts-cancel', sourceId: id })}
        />
      )}
      {state.status === 'restatements-pending' && (
        <RestatementReview
          // A source can ask for one business right after another: each review starts afresh.
          key={[
            state.restatementsBusiness,
            ...(state.pendingRestatements ?? []).map(r => r.id),
          ].join()}
          restatements={state.pendingRestatements ?? []}
          kind={state.restatementsKind}
          businessName={state.restatementsBusiness}
          onSubmit={updateIds => send({ type: 'restatements-submit', sourceId: id, updateIds })}
        />
      )}
      {state.status === 'error' && <Failure state={state} />}
      {state.status === 'blocked' && (
        <section aria-label="Accounts to decide" className="space-y-3">
          <Banner tone="warning" title="Stopped, because some of its accounts have no business yet">
            Choose below, then run this source again.
          </Banner>
          <UndecidedAccounts numbers={state.blockedAccounts ?? []} source={source} />
        </section>
      )}
      {state.status === 'interrupted' && (
        <Banner tone="neutral" title="This page doesn’t know how it ended">
          This source was still running when the run stopped or the page lost its connection to the
          app. What was uploaded by then is in Accounter, and running it again adds only what is
          missing.
        </Banner>
      )}
      {!finished && hasProgress(state) && <TaskProgress state={state} source={source} />}
      <Warnings state={state} />
      {finished && (
        <>
          <NewRowsSection state={state} />
          <ChangedRowsSection rows={state.changedTransactions ?? []} />
          {hasProgress(state) && <FoldedProgress state={state} source={source} />}
        </>
      )}
    </>
  );
}

/** Whether a task has anything to show under its header. */
function hasBody(state: TaskState): boolean {
  if (state.status === 'pending') return false;
  if (state.status === 'running' || state.status === 'done') {
    return (
      hasProgress(state) ||
      taskWarnings(state).length > 0 ||
      (state.insertedTransactions?.length ?? 0) > 0 ||
      (state.changedTransactions?.length ?? 0) > 0
    );
  }
  return true;
}

/** Whether it is worth showing without being asked: not for a source that brought nothing. */
function opensItself(state: TaskState): boolean {
  if (state.status !== 'done') return true;
  return (
    taskWarnings(state).length > 0 ||
    (state.insertedTransactions?.length ?? 0) > 0 ||
    (state.changedTransactions?.length ?? 0) > 0
  );
}

export type SourceCardProps = {
  id: string;
  name: string;
  detail: string | null;
  /** Undefined for a source that was removed from the vault after it ran. */
  source: SourceConfig | undefined;
  accounts: readonly VaultAccount[];
  state: TaskState | undefined;
  lastRun: LastRun | undefined;
  selected: boolean;
  /** A run is going, or the app can't be reached: no source can be ticked. */
  locked: boolean;
  onSelect: (selected: boolean) => void;
  /** Null while no run can start. */
  onRunAgain: (() => void) | null;
  send: (msg: ClientMessage) => void;
  onEnterCode: () => void;
};

/**
 * One source on the Run screen: before a run, whether to include it and where its accounts go;
 * during one, how far it is and what it needs; after it, what it brought.
 */
export function SourceCard({
  id,
  name,
  detail,
  source,
  accounts,
  state,
  lastRun,
  selected,
  locked,
  onSelect,
  onRunAgain,
  send,
  onEnterCode,
}: SourceCardProps): ReactElement {
  const { businesses } = useVaultData();
  const checkboxId = useId();
  const bodyId = useId();
  // Null until the user folds or unfolds it: until then the card opens when there is a reason to.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const status = state?.status;
  // A task that needs the user opens again, also after it was folded while it ran.
  useEffect(() => setToggled(null), [status]);

  const body = !!state && hasBody(state);
  const open = body && (toggled ?? opensItself(state));
  const finished = !!status && isFinished(status);

  return (
    <Card aria-label={name} role="group" className="overflow-hidden rounded-hc-lg">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 py-3.5">
        <div className="flex min-w-0 flex-1 basis-72 gap-3">
          <Checkbox
            id={checkboxId}
            className="mt-0.5"
            checked={!!source && selected}
            disabled={locked || !source}
            onCheckedChange={checked => onSelect(checked === true)}
          />
          <div className="min-w-0">
            <label
              htmlFor={checkboxId}
              className={cn('block text-sm font-semibold text-hc-fg', !locked && 'cursor-pointer')}
            >
              {name}
            </label>
            {detail && <p className="text-sm text-hc-fg-2">{detail}</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-hc-fg-2">
              {!state && source && businesses && (
                <Destinations accounts={accounts} businesses={businesses} />
              )}
              {state && !finished && <span>{describeActivity(state, source)}</span>}
              {state && (status === 'done' || state.inserted !== undefined) && (
                <ResultLine state={state} />
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 max-sm:ms-7">
          {state && status ? (
            <Status tone={STATUS[status].tone} pulse={STATUS[status].pulse}>
              {STATUS[status].label}
              {!finished && state.startedAt && (
                <span className="tabular-nums text-hc-fg-3">
                  <Elapsed since={state.startedAt} />
                </span>
              )}
              {state.durationMs !== undefined && (
                <span className="tabular-nums text-hc-fg-3">
                  {formatDuration(state.durationMs)}
                </span>
              )}
            </Status>
          ) : (
            lastRun && (
              <Status tone={lastRun.status === 'done' ? 'success' : 'danger'}>
                <span className="text-hc-fg-2">
                  {lastRun.status === 'done' ? 'Last run' : 'Failed'} {formatMoment(lastRun.at)}
                </span>
              </Status>
            )
          )}
          {finished && source && (
            <Button
              size="sm"
              variant={status === 'done' ? 'ghost' : 'outline'}
              disabled={!onRunAgain}
              onClick={() => onRunAgain?.()}
            >
              <RotateCw aria-hidden="true" />
              Run again
            </Button>
          )}
          {body && (
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              aria-expanded={open}
              aria-controls={bodyId}
              aria-label={`${open ? 'Hide' : 'Show'} details of ${name}`}
              onClick={() => setToggled(!open)}
            >
              <ChevronDown
                aria-hidden="true"
                className={cn('transition-transform', open && 'rotate-180')}
              />
            </Button>
          )}
        </div>
      </div>

      {open && (
        <div id={bodyId} className="space-y-5 border-t border-hc-line-subtle px-4 py-4">
          <TaskBody id={id} state={state} source={source} send={send} onEnterCode={onEnterCode} />
        </div>
      )}
    </Card>
  );
}
