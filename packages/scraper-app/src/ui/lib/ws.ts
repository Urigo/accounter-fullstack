import { useCallback, useEffect, useRef, useState } from 'react';
import type { BusinessTotals } from '../../shared/types.js';
import type {
  ChangedTransaction,
  ClientMessage,
  InsertedTransactionSummary,
  MissingAccounts,
  RestatementEntry,
  RestatementKind,
  TxnType,
} from '../../shared/ws-protocol.js';
import { ServerMessageSchema } from '../../shared/ws-protocol.js';
import { vaultEvents } from './api.js';

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'error'
  | 'blocked'
  | 'otp-required'
  | 'accounts-pending'
  | 'restatements-pending'
  /** The run ended, or this page lost sight of it, before the task reported how it went. */
  | 'interrupted';

export type { ChangedTransaction, InsertedTransactionSummary };

export type MonthStepPhase = 'fetching' | 'fetched' | 'error' | 'uploading' | 'uploaded';

export type MonthStep = {
  month: string;
  phase: MonthStepPhase;
  transactionCount?: number;
  inserted?: number;
  skipped?: number;
  error?: string;
};

export type TxnTypeState = {
  phase: 'fetching' | 'uploading' | 'done';
  count?: number;
  inserted?: number;
  skipped?: number;
  /** Fetched successfully but known to be incomplete — see `task-account-warning`. */
  warning?: string;
};

export type AccountStep = {
  accountId: string;
  vaultStatus?: 'accepted' | 'ignored' | 'blocked' | 'unknown';
} & { [Kind in TxnType]?: TxnTypeState };

/** A warning of a step of the source as a whole (a steps-table row), see `task-step-warning`. */
export type StepWarning = { step: string; message: string };

export type TaskState = {
  status: TaskStatus;
  /** When it left the queue, by this page's clock. */
  startedAt?: number;
  inserted?: number;
  skipped?: number;
  /** How long the task took, once done. */
  durationMs?: number;
  error?: string;
  /** The original error in full. Not shown: it is logged to the developer console. */
  technical?: string;
  details?: string;
  /**
   * Accounts that aren't set up in their business in Accounter, by business: what the upload was
   * refused for (`error`), or what the paused task waits for (`accounts-pending`).
   */
  missingAccounts?: MissingAccounts[];
  /** While `accounts-pending`: accounts with no business chosen for them yet. */
  pendingAccounts?: string[];
  blockedAccounts?: string[];
  /** While `restatements-pending`: what the bank restated, awaiting the user. */
  pendingRestatements?: RestatementEntry[];
  /** While `restatements-pending`: transactions, or securities' price histories. */
  restatementsKind?: RestatementKind;
  /** While `restatements-pending`: whose data it is, when the source has several businesses. */
  restatementsBusiness?: string;
  insertedTransactions?: InsertedTransactionSummary[];
  changedTransactions?: ChangedTransaction[];
  /** The totals of each business the source uploaded to, once done. */
  businesses?: BusinessTotals[];
  accountSteps?: AccountStep[];
  monthSteps?: MonthStep[];
  stepWarnings?: StepWarning[];
  /** What the user should know about the source as a whole: see `task-notice`. */
  notices?: string[];
};

export type RunStatus = 'idle' | 'running' | 'complete';

export type Connection = 'connecting' | 'open' | 'lost';

export type UseRunSocketResult = {
  /** False when the message could not be sent: the page is not connected to the app's server. */
  send: (msg: ClientMessage) => boolean;
  connection: Connection;
  taskStates: Map<string, TaskState>;
  runStatus: RunStatus;
  /** When the latest run ended and how long it took, by this page's clock. */
  finished: { at: number; durationMs: number } | null;
  /** Why the last run could not start, or stopped as a whole. */
  runError: string | null;
  /** Clears what earlier runs reported. */
  clearResults: () => void;
  /** The code was sent: the task goes on, and asks again if the bank does. */
  otpSubmitted: (sourceId: string) => void;
};

const RECONNECT_AFTER_MS = 2000;

const FINISHED: ReadonlySet<TaskStatus> = new Set(['done', 'error', 'blocked', 'interrupted']);

/** Whether a task will report nothing more in this run. */
export function isFinished(status: TaskStatus): boolean {
  return FINISHED.has(status);
}

/** Ends the tasks that no message will end any more. */
function interruptUnfinished(states: Map<string, TaskState>): Map<string, TaskState> {
  return new Map(
    [...states].map(([id, state]) => [
      id,
      isFinished(state.status) ? state : { ...state, status: 'interrupted' as const },
    ]),
  );
}

function wsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function findOrCreateMonthStep(steps: MonthStep[], month: string): [MonthStep[], MonthStep] {
  const existing = steps.find(s => s.month === month);
  if (existing) return [steps, existing];
  const newStep: MonthStep = { month, phase: 'fetching' };
  return [[...steps, newStep], newStep];
}

function updateMonthStep(
  steps: MonthStep[],
  month: string,
  patch: Partial<MonthStep>,
): MonthStep[] {
  return steps.map(s => (s.month === month ? { ...s, ...patch } : s));
}

function findOrCreateAccountStep(
  steps: AccountStep[],
  accountId: string,
): [AccountStep[], AccountStep] {
  const existing = steps.find(s => s.accountId === accountId);
  if (existing) return [steps, existing];
  const newStep: AccountStep = { accountId };
  return [[...steps, newStep], newStep];
}

function updateAccountStep(
  steps: AccountStep[],
  accountId: string,
  patch: Partial<AccountStep>,
): AccountStep[] {
  return steps.map(s => (s.accountId === accountId ? { ...s, ...patch } : s));
}

export function useRunSocket(): UseRunSocketResult {
  const [taskStates, setTaskStates] = useState<Map<string, TaskState>>(new Map());
  const [runStatus, setRunStatus] = useState<RunStatus>('idle');
  const [finished, setFinished] = useState<UseRunSocketResult['finished']>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [connection, setConnection] = useState<Connection>('connecting');
  // Counts the sockets: a lost one is replaced by running the effect again.
  const [attempt, setAttempt] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const runStartedAt = useRef<number | null>(null);

  useEffect(() => {
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    let reconnect: ReturnType<typeof setTimeout> | undefined;

    ws.onopen = () => setConnection('open');

    ws.onclose = () => {
      setConnection('lost');
      // The server tells a run only to the socket that started it, so this page can no longer
      // follow one: say so rather than show it as running forever.
      setTaskStates(interruptUnfinished);
      setRunStatus(status => (status === 'running' ? 'idle' : status));
      runStartedAt.current = null;
      reconnect = setTimeout(() => setAttempt(n => n + 1), RECONNECT_AFTER_MS);
      // A server that was restarted has no vault open: the page then goes back to opening one.
      vaultEvents.dispatchEvent(new Event('vault-remote'));
    };

    ws.onmessage = event => {
      let raw: unknown;
      try {
        raw = JSON.parse(event.data as string);
      } catch {
        return;
      }

      const result = ServerMessageSchema.safeParse(raw);
      if (!result.success) return;
      const msg = result.data;

      // The row shows one plain sentence; the full error is for the developer console. Logged
      // here rather than in the state update, which React may run twice.
      if (msg.type === 'task-error') {
        console.error(
          `[scraper] ${msg.sourceId} failed: ${msg.message}`,
          ...(msg.details ? [`\n${msg.details}`] : []),
          ...(msg.technical ? [`\n${msg.technical}`] : []),
        );
      }

      const now = Date.now();
      setTaskStates(prev => {
        const next = new Map(prev);
        const get = (id: string): TaskState => next.get(id) ?? { status: 'pending' };

        switch (msg.type) {
          case 'task-pending':
            next.set(msg.sourceId, { status: 'pending' });
            break;
          case 'task-running':
            next.set(msg.sourceId, { ...get(msg.sourceId), status: 'running', startedAt: now });
            break;
          case 'task-done':
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'done',
              durationMs: msg.durationMs,
              inserted: msg.inserted,
              skipped: msg.skipped,
              insertedTransactions: msg.insertedTransactions,
              changedTransactions: msg.changedTransactions,
              businesses: msg.businesses,
            });
            break;
          case 'task-error': {
            // The steps stay: the accounts that did upload before the error are still shown.
            const { accountSteps, monthSteps, stepWarnings, notices } = get(msg.sourceId);
            next.set(msg.sourceId, {
              status: 'error',
              error: msg.message,
              technical: msg.technical,
              details: msg.details,
              missingAccounts: msg.missingAccounts,
              accountSteps,
              monthSteps,
              stepWarnings,
              notices,
            });
            break;
          }
          case 'task-partial': {
            const { type: _type, sourceId, ...stored } = msg;
            next.set(sourceId, { ...get(sourceId), ...stored });
            break;
          }
          case 'task-blocked':
            next.set(msg.sourceId, {
              status: 'blocked',
              blockedAccounts: msg.unknownAccounts,
            });
            break;
          case 'task-accounts-pending':
            // The steps stay: the task carries on from them once the accounts are dealt with.
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'accounts-pending',
              pendingAccounts: msg.unknownAccounts,
              missingAccounts: msg.missingAccounts,
            });
            break;
          case 'task-accounts-resolved':
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'running',
              pendingAccounts: undefined,
              missingAccounts: undefined,
            });
            break;
          case 'task-restatements-pending':
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'restatements-pending',
              pendingRestatements: msg.restatements,
              restatementsKind: msg.kind ?? 'transactions',
              restatementsBusiness: msg.businessName,
            });
            break;
          case 'task-restatements-resolved':
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'running',
              pendingRestatements: undefined,
              restatementsKind: undefined,
              restatementsBusiness: undefined,
            });
            break;
          case 'otp-required':
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'otp-required',
            });
            break;

          // ── Per-month progress ─────────────────────────────────────────────
          case 'task-month-fetching': {
            const state = get(msg.sourceId);
            const monthSteps = state.monthSteps ?? [];
            const [updated] = findOrCreateMonthStep(monthSteps, msg.month);
            next.set(msg.sourceId, {
              ...state,
              monthSteps: updateMonthStep(updated, msg.month, { phase: 'fetching' }),
            });
            break;
          }
          case 'task-month-fetched': {
            const state = get(msg.sourceId);
            const monthSteps = state.monthSteps ?? [];
            const [updated] = findOrCreateMonthStep(monthSteps, msg.month);
            next.set(msg.sourceId, {
              ...state,
              monthSteps: updateMonthStep(updated, msg.month, {
                phase: 'fetched',
                transactionCount: msg.transactionCount,
              }),
            });
            break;
          }
          case 'task-month-error': {
            const state = get(msg.sourceId);
            const monthSteps = state.monthSteps ?? [];
            const [updated] = findOrCreateMonthStep(monthSteps, msg.month);
            next.set(msg.sourceId, {
              ...state,
              monthSteps: updateMonthStep(updated, msg.month, { phase: 'error', error: msg.error }),
            });
            break;
          }
          case 'task-month-uploading': {
            const state = get(msg.sourceId);
            const monthSteps = state.monthSteps ?? [];
            const [updated] = findOrCreateMonthStep(monthSteps, msg.month);
            next.set(msg.sourceId, {
              ...state,
              monthSteps: updateMonthStep(updated, msg.month, {
                phase: 'uploading',
                transactionCount: msg.transactionCount,
              }),
            });
            break;
          }
          case 'task-month-uploaded': {
            const state = get(msg.sourceId);
            const monthSteps = state.monthSteps ?? [];
            const [updated] = findOrCreateMonthStep(monthSteps, msg.month);
            next.set(msg.sourceId, {
              ...state,
              monthSteps: updateMonthStep(updated, msg.month, {
                phase: 'uploaded',
                inserted: msg.inserted,
                skipped: msg.skipped,
              }),
            });
            break;
          }

          // ── Per-account progress (Poalim / Otsar HaHayal) ─────────────────
          case 'task-accounts-found': {
            const state = get(msg.sourceId);
            const accountSteps: AccountStep[] = msg.accounts.map(a => ({
              accountId:
                a.branchNumber === null ? a.accountNumber : `${a.branchNumber}-${a.accountNumber}`,
            }));
            next.set(msg.sourceId, { ...state, accountSteps });
            break;
          }
          case 'task-account-vault-checked': {
            const state = get(msg.sourceId);
            const accountSteps = state.accountSteps ?? [];
            const [updated] = findOrCreateAccountStep(accountSteps, msg.accountId);
            next.set(msg.sourceId, {
              ...state,
              accountSteps: updateAccountStep(updated, msg.accountId, { vaultStatus: msg.status }),
            });
            break;
          }
          case 'task-account-txns-fetching': {
            const state = get(msg.sourceId);
            const accountSteps = state.accountSteps ?? [];
            const [updated, step] = findOrCreateAccountStep(accountSteps, msg.accountId);
            const txnPatch: Partial<AccountStep> = {
              [msg.txnType]: { phase: 'fetching' as const },
            };
            next.set(msg.sourceId, {
              ...state,
              accountSteps: updateAccountStep(updated, msg.accountId, { ...step, ...txnPatch }),
            });
            break;
          }
          case 'task-account-txns-uploading': {
            const state = get(msg.sourceId);
            const accountSteps = state.accountSteps ?? [];
            const [updated, step] = findOrCreateAccountStep(accountSteps, msg.accountId);
            const txnPatch: Partial<AccountStep> = {
              [msg.txnType]: {
                ...step[msg.txnType],
                phase: 'uploading' as const,
                count: msg.count,
              },
            };
            next.set(msg.sourceId, {
              ...state,
              accountSteps: updateAccountStep(updated, msg.accountId, { ...step, ...txnPatch }),
            });
            break;
          }
          case 'task-account-txns-done': {
            const state = get(msg.sourceId);
            const accountSteps = state.accountSteps ?? [];
            const [updated, step] = findOrCreateAccountStep(accountSteps, msg.accountId);
            const txnPatch: Partial<AccountStep> = {
              [msg.txnType]: {
                ...step[msg.txnType],
                phase: 'done' as const,
                inserted: msg.inserted,
                skipped: msg.skipped,
              },
            };
            next.set(msg.sourceId, {
              ...state,
              accountSteps: updateAccountStep(updated, msg.accountId, { ...step, ...txnPatch }),
            });
            break;
          }
          case 'task-account-warning': {
            const state = get(msg.sourceId);
            const accountSteps = state.accountSteps ?? [];
            const [updated, step] = findOrCreateAccountStep(accountSteps, msg.accountId);
            // The fetch succeeded, so the phase is left alone — only the caveat is added.
            const txnPatch: Partial<AccountStep> = {
              [msg.txnType]: {
                phase: 'fetching' as const,
                ...step[msg.txnType],
                warning: msg.message,
              },
            };
            next.set(msg.sourceId, {
              ...state,
              accountSteps: updateAccountStep(updated, msg.accountId, { ...step, ...txnPatch }),
            });
            break;
          }
          case 'task-step-warning': {
            const state = get(msg.sourceId);
            next.set(msg.sourceId, {
              ...state,
              stepWarnings: [
                ...(state.stepWarnings ?? []),
                { step: msg.step, message: msg.message },
              ],
            });
            break;
          }

          case 'task-notice': {
            const state = get(msg.sourceId);
            next.set(msg.sourceId, { ...state, notices: [...(state.notices ?? []), msg.message] });
            break;
          }

          default:
            break;
        }
        return next;
      });

      if (msg.type === 'run-complete') {
        setRunStatus('complete');
        setFinished({ at: now, durationMs: now - (runStartedAt.current ?? now) });
        runStartedAt.current = null;
      } else if (msg.type === 'task-pending' || msg.type === 'task-running') {
        runStartedAt.current ??= now;
        setRunStatus('running');
      } else if (msg.type === 'run-error') {
        setRunError(msg.message);
      } else if (msg.type === 'error') {
        // The run itself broke: none of its tasks will report again.
        setRunError(msg.message);
        setTaskStates(interruptUnfinished);
        setRunStatus('idle');
        runStartedAt.current = null;
      }
    };

    return () => {
      clearTimeout(reconnect);
      ws.onclose = null;
      wsRef.current = null;
      if (ws.readyState === WebSocket.CONNECTING) {
        ws.onopen = () => ws.close();
      } else {
        ws.close();
      }
    };
  }, [attempt]);

  const send = useCallback((msg: ClientMessage): boolean => {
    if (msg.type === 'run-start') setRunError(null);
    if (wsRef.current?.readyState !== WebSocket.OPEN) return false;
    wsRef.current.send(JSON.stringify(msg));
    return true;
  }, []);

  const clearResults = useCallback(() => {
    setTaskStates(new Map());
    setFinished(null);
  }, []);

  const otpSubmitted = useCallback((sourceId: string) => {
    setTaskStates(prev => {
      const next = new Map(prev);
      const state = next.get(sourceId);
      if (state?.status === 'otp-required') {
        next.set(sourceId, { ...state, status: 'running' });
      }
      return next;
    });
  }, []);

  return {
    send,
    connection,
    taskStates,
    runStatus,
    finished,
    runError,
    clearResults,
    otpSubmitted,
  };
}
