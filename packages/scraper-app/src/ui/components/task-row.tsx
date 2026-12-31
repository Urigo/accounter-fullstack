import { useEffect, useId, useState, type ReactElement } from 'react';
import type { RestatementEntry, RestatementKind } from '../../shared/ws-protocol.js';
import { buildChargeUrl } from '../lib/accounter-link.js';
import {
  changeKindCounts,
  describeValueDateRestatement,
  needsLedgerAttention,
  swiftStatusChange,
} from '../lib/change-kinds.js';
import type {
  AccountStep,
  ChangedTransaction,
  MonthStep,
  StepWarning,
  TaskState,
} from '../lib/ws.js';
import { MissingAccountsPanel } from './missing-accounts-panel.js';

type Props = {
  sourceId: string;
  nickname: string;
  state: TaskState;
  onNavigateAccounts?: () => void;
  onNavigateSettings?: () => void;
  /**
   * The Accounter web app's address, for links that create a missing account there and that open
   * the charge of a new or changed transaction.
   */
  accounterWebUrl?: string;
  /** Runs this one source again, e.g. after creating the accounts it was missing. */
  onRerun?: () => void;
  rerunDisabled?: boolean;
  /** "Check again" on a task paused for accounts. */
  onRecheck?: () => void;
  /** Gives up on a task paused for accounts. */
  onCancelPending?: () => void;
  /** Answers a task paused on restatements: the ids to update; an empty list skips them all. */
  onSubmitRestatements?: (updateIds: string[]) => void;
};

const BADGE_STYLES: Record<string, { background: string; color: string }> = {
  pending: { background: '#e5e7eb', color: '#374151' },
  running: { background: '#dbeafe', color: '#1d4ed8' },
  done: { background: '#dcfce7', color: '#15803d' },
  error: { background: '#fee2e2', color: '#b91c1c' },
  blocked: { background: '#fef9c3', color: '#854d0e' },
  'otp-required': { background: '#ede9fe', color: '#6d28d9' },
  'accounts-pending': { background: '#fef3c7', color: '#92400e' },
  'restatements-pending': { background: '#fef3c7', color: '#92400e' },
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  running: 'Running…',
  done: 'Done',
  error: 'Error',
  blocked: 'Blocked',
  'otp-required': 'OTP Required',
  'accounts-pending': 'Needs accounts',
  'restatements-pending': 'Needs review',
};

const MONTH_PHASE_BADGE: Record<string, { background: string; color: string; label: string }> = {
  fetching: { background: '#dbeafe', color: '#1d4ed8', label: '⟳ Fetching' },
  fetched: { background: '#e5e7eb', color: '#374151', label: 'Fetched' },
  error: { background: '#fee2e2', color: '#b91c1c', label: 'Error' },
  uploading: { background: '#fef9c3', color: '#854d0e', label: '⟳ Uploading' },
  uploaded: { background: '#dcfce7', color: '#15803d', label: 'Uploaded' },
};

const TXN_PHASE_BADGE: Record<string, { background: string; color: string; label: string }> = {
  fetching: { background: '#dbeafe', color: '#1d4ed8', label: '⟳' },
  uploading: { background: '#fef9c3', color: '#854d0e', label: '⟳' },
  done: { background: '#dcfce7', color: '#15803d', label: '✓' },
};

const VAULT_STATUS_BADGE: Record<string, { background: string; color: string }> = {
  accepted: { background: '#dcfce7', color: '#15803d' },
  ignored: { background: '#e5e7eb', color: '#6b7280' },
  blocked: { background: '#fee2e2', color: '#b91c1c' },
  unknown: { background: '#fef9c3', color: '#854d0e' },
};

function Badge({
  style,
  children,
}: {
  style: { background: string; color: string };
  children: React.ReactNode;
}) {
  return (
    <span
      style={{
        ...style,
        padding: '1px 6px',
        borderRadius: 10,
        fontSize: '0.75em',
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

/**
 * A source's month steps, or (`sourceSteps`) the steps of a source with accounts, which are its
 * Poalim security prices and price restatements, counted in prices.
 */
function MonthStepsTable({ steps, sourceSteps }: { steps: MonthStep[]; sourceSteps: boolean }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82em' }}>
      <thead>
        <tr style={{ color: '#6b7280', textAlign: 'left' }}>
          <th style={{ padding: '2px 8px 2px 0' }}>{sourceSteps ? 'Step' : 'Month'}</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Status</th>
          <th style={{ padding: '2px 8px 2px 0' }}>{sourceSteps ? 'Prices' : 'Transactions'}</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Inserted</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Skipped</th>
          <th style={{ padding: '2px 0' }}>Error</th>
        </tr>
      </thead>
      <tbody>
        {steps.map(step => {
          const badge = MONTH_PHASE_BADGE[step.phase] ?? MONTH_PHASE_BADGE['fetching']!;
          return (
            <tr key={step.month} style={{ borderTop: '1px solid #f3f4f6' }}>
              <td style={{ padding: '2px 8px 2px 0', fontVariantNumeric: 'tabular-nums' }}>
                {step.month}
              </td>
              <td style={{ padding: '2px 8px 2px 0' }}>
                <Badge style={badge}>{badge.label}</Badge>
              </td>
              <td style={{ padding: '2px 8px 2px 0', color: '#6b7280' }}>
                {step.transactionCount ?? '—'}
              </td>
              <td style={{ padding: '2px 8px 2px 0', color: '#15803d' }}>{step.inserted ?? '—'}</td>
              <td style={{ padding: '2px 8px 2px 0', color: '#6b7280' }}>{step.skipped ?? '—'}</td>
              <td
                style={{
                  padding: '2px 0',
                  color: '#b91c1c',
                  maxWidth: 200,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {step.error ?? ''}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function TxnTypeCell({
  state,
}: {
  state:
    | { phase: string; count?: number; inserted?: number; skipped?: number; warning?: string }
    | undefined;
}) {
  if (!state) return <td style={{ padding: '2px 8px 2px 0', color: '#d1d5db' }}>—</td>;
  const badge = TXN_PHASE_BADGE[state.phase] ?? TXN_PHASE_BADGE['fetching']!;
  return (
    <td style={{ padding: '2px 8px 2px 0' }}>
      <Badge style={badge}>{badge.label}</Badge>
      {state.phase === 'done' && (
        <span style={{ marginLeft: 4, color: '#6b7280', fontSize: '0.9em' }}>
          {state.inserted ?? 0}↑ {state.skipped ?? 0}–
        </span>
      )}
      {state.phase === 'uploading' && state.count != null && (
        <span style={{ marginLeft: 4, color: '#6b7280', fontSize: '0.9em' }}>{state.count}</span>
      )}
      {state.warning && (
        <span
          role="img"
          title={state.warning}
          style={{ marginLeft: 4, color: '#b45309', cursor: 'help' }}
          aria-label={state.warning}
        >
          ⚠
        </span>
      )}
    </td>
  );
}

/** The column each step is shown in, to name it next to its warning. */
const STEP_LABELS = {
  ils: 'ILS',
  foreign: 'Foreign',
  swift: 'Swift',
  transferOrders: 'Transfers',
  securitiesInfo: 'Securities',
  securitiesTransactions: 'Sec. txns',
  depositTaxEvents: 'Deposit tax',
  securityBalances: 'Holdings',
} as const;

/** Every warning of every account, spelled out: the ⚠ in a cell carries it only as a tooltip. */
export function accountStepWarnings(
  steps: readonly AccountStep[],
): Array<{ accountId: string; step: string; message: string }> {
  return steps.flatMap(step =>
    (Object.keys(STEP_LABELS) as Array<keyof typeof STEP_LABELS>).flatMap(key => {
      const message = step[key]?.warning;
      return message ? [{ accountId: step.accountId, step: STEP_LABELS[key], message }] : [];
    }),
  );
}

/**
 * The warnings of a run, kept visible when the steps tables are collapsed: each account's, then
 * those of the source's own steps (such as Poalim's security prices).
 */
function StepWarnings({
  accountSteps,
  stepWarnings,
}: {
  accountSteps: AccountStep[];
  stepWarnings: StepWarning[];
}) {
  const warnings = [
    ...accountStepWarnings(accountSteps).map(
      warning => `${warning.accountId} · ${warning.step}: ${warning.message}`,
    ),
    ...stepWarnings.map(warning => `${warning.step}: ${warning.message}`),
  ];
  if (warnings.length === 0) return null;
  return (
    <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '0.82em', color: '#b45309' }}>
      {warnings.map((warning, index) => (
        // Two steps can send the same line, so the position keeps the keys apart.
        <li key={`${index}-${warning}`}>{`⚠ ${warning}`}</li>
      ))}
    </ul>
  );
}

/** What the source as a whole reported, such as a range its bank could not serve in full. */
function TaskNotices({ notices }: { notices: string[] }) {
  return (
    <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '0.82em', color: '#b45309' }}>
      {notices.map(notice => (
        <li key={notice}>{`⚠ ${notice}`}</li>
      ))}
    </ul>
  );
}

function AccountStepsTable({ steps }: { steps: AccountStep[] }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82em' }}>
      <thead>
        <tr style={{ color: '#6b7280', textAlign: 'left' }}>
          <th style={{ padding: '2px 8px 2px 0' }}>Account</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Vault</th>
          <th style={{ padding: '2px 8px 2px 0' }}>ILS</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Foreign</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Swift</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Transfers</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Securities</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Sec. txns</th>
          <th style={{ padding: '2px 8px 2px 0' }}>Holdings</th>
          <th style={{ padding: '2px 0' }}>Deposit tax</th>
        </tr>
      </thead>
      <tbody>
        {steps.map(step => {
          const vaultBadge = step.vaultStatus ? VAULT_STATUS_BADGE[step.vaultStatus] : undefined;
          return (
            <tr key={step.accountId} style={{ borderTop: '1px solid #f3f4f6' }}>
              <td style={{ padding: '2px 8px 2px 0', fontFamily: 'monospace' }}>
                {step.accountId}
              </td>
              <td style={{ padding: '2px 8px 2px 0' }}>
                {vaultBadge ? <Badge style={vaultBadge}>{step.vaultStatus}</Badge> : '—'}
              </td>
              <TxnTypeCell state={step.ils} />
              <TxnTypeCell state={step.foreign} />
              <TxnTypeCell state={step.swift} />
              <TxnTypeCell state={step.transferOrders} />
              <TxnTypeCell state={step.securitiesInfo} />
              <TxnTypeCell state={step.securitiesTransactions} />
              <TxnTypeCell state={step.securityBalances} />
              <TxnTypeCell state={step.depositTaxEvents} />
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CollapsibleSection({
  label,
  count,
  status,
  children,
}: {
  label: string;
  count: number;
  status: string;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (status === 'done' || status === 'error' || status === 'blocked') {
      setCollapsed(true);
    }
  }, [status]);

  if (count === 0) return null;

  return (
    <div style={{ marginTop: 4 }}>
      <button
        type="button"
        onClick={() => setCollapsed(c => !c)}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: '#6b7280',
          fontSize: '0.8em',
          padding: '0 0 4px 0',
          display: 'flex',
          alignItems: 'center',
          gap: 4,
        }}
      >
        {collapsed ? '▸' : '▾'} {label} ({count})
      </button>
      {!collapsed && <div style={{ paddingLeft: 4 }}>{children}</div>}
    </div>
  );
}

/** The column headings of a change table: a transaction's fields, or a security's dates. */
const CHANGE_HEADINGS: Record<RestatementKind, [string, string, string]> = {
  transactions: ['Field', 'Old', 'New'],
  'security-prices': ['Date', 'Stored', 'New'],
};

function ChangedFieldsTable({
  fields,
  kind = 'transactions',
}: {
  fields: ChangedTransaction['changedFields'];
  kind?: RestatementKind;
}) {
  const [field, oldValue, newValue] = CHANGE_HEADINGS[kind];
  return (
    <table style={{ borderCollapse: 'collapse' }}>
      <thead>
        <tr style={{ color: '#6b7280', textAlign: 'left' }}>
          <th style={{ padding: '1px 12px 1px 0' }}>{field}</th>
          <th style={{ padding: '1px 12px 1px 0' }}>{oldValue}</th>
          <th style={{ padding: '1px 0' }}>{newValue}</th>
        </tr>
      </thead>
      <tbody>
        {fields.map(f => (
          <tr key={f.field} style={{ borderTop: '1px solid #fde68a' }}>
            <td style={{ padding: '1px 12px 1px 0', fontFamily: 'monospace' }}>{f.field}</td>
            <td style={{ padding: '1px 12px 1px 0', color: '#b91c1c' }}>{f.oldValue ?? '—'}</td>
            <td style={{ padding: '1px 0', color: '#15803d' }}>{f.newValue ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const CHANGED_CARD_STYLE = {
  marginBottom: 6,
  padding: '6px 8px',
  background: '#fffbeb',
  border: '1px solid #fde68a',
  borderRadius: 4,
} as const;

/**
 * The bank restated transactions Accounter already has. Each one is set to update by default;
 * the user can skip any. Nothing is written until "Apply", and skipped ones come back next time.
 */
function RestatementsReview({
  restatements,
  kind = 'transactions',
  businessName,
  onSubmit,
}: {
  restatements: RestatementEntry[];
  kind?: RestatementKind;
  /** Whose data it is, when the source uploads to several businesses. */
  businessName?: string;
  onSubmit?: (updateIds: string[]) => void;
}) {
  const [skippedIds, setSkippedIds] = useState<ReadonlySet<string>>(new Set());
  // Radio groups are page-wide by name: two tasks' reviews must not share one.
  const groupId = useId();
  // Between the answer and the server's next state, which unmounts this section.
  const [submitting, setSubmitting] = useState(false);

  const submit = (updateIds: string[]) => {
    setSubmitting(true);
    onSubmit?.(updateIds);
  };
  const setSkipped = (id: string, skipped: boolean) =>
    setSkippedIds(prev => {
      const next = new Set(prev);
      if (skipped) next.add(id);
      else next.delete(id);
      return next;
    });
  const updateIds = restatements.map(r => r.id).filter(id => !skippedIds.has(id));

  return (
    <section
      aria-label={
        kind === 'security-prices' ? 'Rewritten price histories' : 'Restated transactions'
      }
      style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.9em' }}
    >
      {businessName && <strong>{businessName}</strong>}
      {kind === 'security-prices' ? (
        <p style={{ margin: 0 }}>
          The bank rewrote the price history of{' '}
          {restatements.length === 1 ? 'a security' : 'securities'} Accounter already has prices
          for, as it does after a split. Choose which to update: an update replaces the stored
          history with the bank&apos;s full history. A skipped one stays as it is and is offered
          again on the next scrape.
        </p>
      ) : (
        <p style={{ margin: 0 }}>
          The bank restated {restatements.length === 1 ? 'a transaction' : 'transactions'} Accounter
          already has. Choose which to update; a skipped one stays as it is and is offered again on
          the next scrape.
        </p>
      )}
      {restatements.map(r => (
        <div key={r.id} style={CHANGED_CARD_STYLE}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
            <span style={{ color: '#6b7280', fontFamily: 'monospace' }}>{r.title ?? r.id}</span>
            <label style={{ marginLeft: 'auto' }}>
              <input
                type="radio"
                name={`${groupId}-restatement-${r.id}`}
                checked={!skippedIds.has(r.id)}
                disabled={submitting}
                onChange={() => setSkipped(r.id, false)}
              />{' '}
              Update
            </label>
            <label>
              <input
                type="radio"
                name={`${groupId}-restatement-${r.id}`}
                checked={skippedIds.has(r.id)}
                disabled={submitting}
                onChange={() => setSkipped(r.id, true)}
              />{' '}
              Skip
            </label>
          </div>
          {r.note && <div style={{ color: '#92400e', marginBottom: 4 }}>{r.note}</div>}
          <ChangedFieldsTable fields={r.changedFields} kind={kind} />
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="btn"
          disabled={!onSubmit || submitting}
          onClick={() => submit(updateIds)}
        >
          {submitting ? 'Applying…' : `Apply (${updateIds.length} to update)`}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!onSubmit || submitting}
          onClick={() => submit([])}
        >
          Skip all
        </button>
      </div>
    </section>
  );
}

/**
 * A link to the charge a scraped row is in, opened in a new tab. Plain text when there is no
 * charge (a SWIFT message, a security's reference data) or no usable Accounter address.
 */
function ChargeLink({
  chargeId,
  accounterWebUrl,
  children,
}: {
  chargeId: string | null | undefined;
  accounterWebUrl: string | undefined;
  children: ReactElement | string;
}) {
  const href = chargeId && accounterWebUrl ? buildChargeUrl(accounterWebUrl, chargeId) : null;
  if (!href) return <>{children}</>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Open the charge in Accounter"
      style={{ color: '#1d4ed8' }}
    >
      {children}
    </a>
  );
}

/** How many changed rows are of each kind, so a long list reads at a glance. */
function ChangeKindSummary({ rows }: { rows: ChangedTransaction[] }) {
  const counts = changeKindCounts(rows);
  const parts = [
    counts.valueDate > 0 ? `${counts.valueDate} value date` : null,
    counts.transferStatus > 0 ? `${counts.transferStatus} transfer status` : null,
    counts.other > 0 ? `${counts.other} other` : null,
  ].filter(Boolean);
  return <div style={{ color: '#6b7280', marginBottom: 6 }}>{parts.join(' · ')}</div>;
}

function DetailsGroup({
  title,
  count,
  color,
  defaultOpen,
  children,
}: {
  title: string;
  count: number;
  color?: string;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          padding: 0,
          marginBottom: 4,
          fontWeight: 600,
          fontSize: 'inherit',
          color,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
        }}
      >
        {open ? '▾' : '▸'} {title} ({count})
      </button>
      {open && children}
    </div>
  );
}

/** A task's run time, to the second: "42s", "3m 05s". */
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

export function TaskRow({
  sourceId: _sourceId,
  nickname,
  state,
  onNavigateAccounts,
  onNavigateSettings,
  accounterWebUrl,
  onRerun,
  rerunDisabled,
  onRecheck,
  onCancelPending,
  onSubmitRestatements,
}: Props): ReactElement {
  const [expanded, setExpanded] = useState(false);
  // Between "Check again" and the server's answer, which is a new state either way.
  const [checking, setChecking] = useState(false);
  useEffect(() => setChecking(false), [state]);
  const badgeStyle = BADGE_STYLES[state.status] ?? BADGE_STYLES['pending']!;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: '10px 12px',
        border: '1px solid #e5e7eb',
        borderRadius: 6,
        marginBottom: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span
          style={{
            ...badgeStyle,
            padding: '2px 8px',
            borderRadius: 12,
            fontSize: '0.8em',
            fontWeight: 600,
            minWidth: 80,
            textAlign: 'center',
          }}
        >
          {state.status === 'running' ? '⟳ ' : ''}
          {STATUS_LABELS[state.status] ?? state.status}
        </span>
        <span style={{ fontWeight: 500 }}>{nickname}</span>

        {state.status === 'done' && (
          <>
            <span style={{ marginLeft: 'auto', fontSize: '0.9em', color: '#555' }}>
              ↑ {state.inserted ?? 0} new / {state.skipped ?? 0} skipped
              {(state.changedTransactions?.length ?? 0) > 0 && (
                <> / {state.changedTransactions!.length} changed</>
              )}
              {state.durationMs != null && <> · {formatDuration(state.durationMs)}</>}
            </span>
            {((state.insertedTransactions?.length ?? 0) > 0 ||
              (state.changedTransactions?.length ?? 0) > 0) && (
              <button
                type="button"
                onClick={() => setExpanded(e => !e)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#374151',
                  fontSize: '0.85em',
                }}
              >
                {expanded ? '▲ Hide' : '▼ Details'}
              </button>
            )}
          </>
        )}
      </div>

      {state.status === 'done' && (state.businesses?.length ?? 0) > 1 && (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.85em', color: '#555' }}>
          {state.businesses!.map(business => (
            <li key={business.id}>
              {business.name}: {business.inserted} new / {business.skipped} skipped
            </li>
          ))}
        </ul>
      )}
      {(state.notices?.length ?? 0) > 0 && <TaskNotices notices={state.notices!} />}
      {(state.accountSteps?.length ?? 0) > 0 && (
        <CollapsibleSection
          label="Accounts"
          count={state.accountSteps!.length}
          status={state.status}
        >
          <AccountStepsTable steps={state.accountSteps!} />
        </CollapsibleSection>
      )}
      {(state.monthSteps?.length ?? 0) > 0 && (
        // A source with accounts lists its own steps here (Poalim's security prices), not months.
        <CollapsibleSection
          label={(state.accountSteps?.length ?? 0) > 0 ? 'Steps' : 'Months'}
          count={state.monthSteps!.length}
          status={state.status}
        >
          <MonthStepsTable
            steps={state.monthSteps!}
            sourceSteps={(state.accountSteps?.length ?? 0) > 0}
          />
        </CollapsibleSection>
      )}
      <StepWarnings
        accountSteps={state.accountSteps ?? []}
        stepWarnings={state.stepWarnings ?? []}
      />

      {state.status === 'accounts-pending' && (
        <section
          aria-label="Waiting for accounts"
          style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.9em' }}
        >
          <p style={{ margin: 0 }}>
            Paused before uploading anything. Deal with the accounts below, then check again and the
            run carries on from here.
          </p>
          {(state.pendingAccounts?.length ?? 0) > 0 && (
            <div className="notice notice-amber" style={{ margin: 0 }}>
              <strong>No business chosen yet:</strong> {state.pendingAccounts!.join(', ')}.{' '}
              {onNavigateAccounts ? (
                <button type="button" className="btn-link" onClick={onNavigateAccounts}>
                  Go to Accounts tab
                </button>
              ) : (
                'Go to Accounts tab'
              )}{' '}
              to choose where {state.pendingAccounts!.length === 1 ? 'it goes' : 'each one goes'},
              or to ignore it.
            </div>
          )}
          {state.missingAccounts && (
            <MissingAccountsPanel
              missing={state.missingAccounts}
              accounterWebUrl={accounterWebUrl}
              onNavigateAccounts={onNavigateAccounts}
              onNavigateSettings={onNavigateSettings}
              paused
            />
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn"
              disabled={!onRecheck || checking}
              onClick={() => {
                setChecking(true);
                onRecheck?.();
              }}
            >
              {checking ? 'Checking…' : 'Check again'}
            </button>
            <button
              type="button"
              className="btn"
              disabled={!onCancelPending}
              onClick={onCancelPending}
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {state.status === 'restatements-pending' && (
        <RestatementsReview
          restatements={state.pendingRestatements ?? []}
          kind={state.restatementsKind}
          businessName={state.restatementsBusiness}
          onSubmit={onSubmitRestatements}
        />
      )}

      {state.status === 'error' && state.missingAccounts && (
        <MissingAccountsPanel
          missing={state.missingAccounts}
          accounterWebUrl={accounterWebUrl}
          onNavigateAccounts={onNavigateAccounts}
          onNavigateSettings={onNavigateSettings}
          onRerun={onRerun}
          rerunDisabled={rerunDisabled}
        />
      )}

      {state.status === 'error' && (
        <div
          role="alert"
          style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 4,
            padding: 10,
            fontSize: '0.85em',
          }}
        >
          <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{state.error}</div>
          {state.details && (
            <pre style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', color: '#7f1d1d' }}>
              {state.details}
            </pre>
          )}
          {state.technical && (
            <div style={{ marginTop: 4, color: '#7f1d1d' }}>
              The full error is in the browser&apos;s developer console.
            </div>
          )}
        </div>
      )}

      {state.status === 'done' && expanded && (
        <div style={{ fontSize: '0.85em', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(state.insertedTransactions?.length ?? 0) > 0 && (
            <DetailsGroup
              title="New transactions"
              count={state.insertedTransactions!.length}
              defaultOpen
            >
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ color: '#6b7280', textAlign: 'left' }}>
                    <th style={{ padding: '2px 8px 2px 0' }}>Date</th>
                    <th style={{ padding: '2px 8px 2px 0' }}>Description</th>
                    <th style={{ padding: '2px 8px 2px 0' }}>Amount</th>
                    <th style={{ padding: '2px 8px 2px 0' }}>Account</th>
                    <th style={{ padding: '2px 0' }}>Charge</th>
                  </tr>
                </thead>
                <tbody>
                  {state.insertedTransactions!.map(t => (
                    <tr key={t.id} style={{ borderTop: '1px solid #f3f4f6' }}>
                      <td style={{ padding: '2px 8px 2px 0', color: '#6b7280' }}>
                        {t.date ?? '—'}
                      </td>
                      <td style={{ padding: '2px 8px 2px 0' }}>{t.description ?? '—'}</td>
                      <td style={{ padding: '2px 8px 2px 0', fontVariantNumeric: 'tabular-nums' }}>
                        {t.amount ?? '—'}
                      </td>
                      <td style={{ padding: '2px 8px 2px 0', color: '#6b7280' }}>
                        {t.account ?? '—'}
                      </td>
                      <td style={{ padding: '2px 0', color: '#6b7280' }}>
                        <ChargeLink chargeId={t.chargeId} accounterWebUrl={accounterWebUrl}>
                          {t.chargeId && accounterWebUrl ? 'Open' : '—'}
                        </ChargeLink>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DetailsGroup>
          )}

          {(state.changedTransactions ?? []).some(needsLedgerAttention) && (
            // A restated value date can leave a built or locked ledger wrong: these come first, open.
            <DetailsGroup
              title="Value dates restated after the ledger"
              count={state.changedTransactions!.filter(needsLedgerAttention).length}
              color="#b91c1c"
              defaultOpen
            >
              {state.changedTransactions!.filter(needsLedgerAttention).map(ct => (
                <div
                  key={ct.id}
                  style={{ ...CHANGED_CARD_STYLE, background: '#fef2f2', borderColor: '#fecaca' }}
                >
                  <div style={{ marginBottom: 2 }}>{describeValueDateRestatement(ct)}</div>
                  <div style={{ color: '#6b7280', fontFamily: 'monospace' }}>
                    <ChargeLink chargeId={ct.chargeId} accounterWebUrl={accounterWebUrl}>
                      {ct.id}
                    </ChargeLink>
                  </div>
                </div>
              ))}
            </DetailsGroup>
          )}

          {(state.changedTransactions?.length ?? 0) > 0 && (
            // Changed transactions can number in the hundreds, so this list starts collapsed.
            <DetailsGroup
              title="Changed transactions"
              count={state.changedTransactions!.length}
              color="#b45309"
              defaultOpen={false}
            >
              <ChangeKindSummary rows={state.changedTransactions!} />
              {state.changedTransactions!.map(ct => {
                const status = swiftStatusChange(ct);
                return (
                  <div key={ct.id} style={CHANGED_CARD_STYLE}>
                    <div style={{ color: '#6b7280', marginBottom: 4, fontFamily: 'monospace' }}>
                      <ChargeLink chargeId={ct.chargeId} accounterWebUrl={accounterWebUrl}>
                        {ct.id}
                      </ChargeLink>
                    </div>
                    {status && (
                      <div
                        style={{
                          marginBottom: 4,
                          color: status.cancelled ? '#b91c1c' : undefined,
                          fontWeight: status.cancelled ? 600 : undefined,
                        }}
                      >
                        Transfer: {status.from} → {status.to}
                      </div>
                    )}
                    <ChangedFieldsTable fields={ct.changedFields} />
                  </div>
                );
              })}
            </DetailsGroup>
          )}
        </div>
      )}

      {state.status === 'blocked' && (
        <div style={{ fontSize: '0.85em', color: '#713f12', paddingLeft: 4 }}>
          <div>No business chosen for: {(state.blockedAccounts ?? []).join(', ')}</div>
          {onNavigateAccounts ? (
            <button
              type="button"
              onClick={onNavigateAccounts}
              style={{
                marginTop: 4,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: '#1d4ed8',
                padding: 0,
                textDecoration: 'underline',
                fontSize: '0.95em',
              }}
            >
              Go to Accounts tab
            </button>
          ) : (
            <span style={{ color: '#1d4ed8' }}>Go to Accounts tab</span>
          )}
        </div>
      )}
    </div>
  );
}
