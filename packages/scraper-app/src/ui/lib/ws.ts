import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage,
  MissingAccounts,
  RestatementEntry,
  RestatementKind,
  RunCompleteMessage,
} from '../../shared/ws-protocol.js';
import { ServerMessageSchema } from '../../shared/ws-protocol.js';
import { serverToken } from './api.js';

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'error'
  | 'blocked'
  | 'otp-required'
  | 'accounts-pending'
  | 'restatements-pending';

export type InsertedTransactionSummary = {
  id: string;
  date?: string | null | undefined;
  description?: string | null | undefined;
  amount?: string | null | undefined;
  account?: string | null | undefined;
  /** The Accounter charge the row is in, when it has one. */
  chargeId?: string | null | undefined;
};

export type ChangedTransaction = {
  id: string;
  changedFields: {
    field: string;
    oldValue?: string | null | undefined;
    newValue?: string | null | undefined;
  }[];
  /** The Accounter charge the row is in, when it has one. */
  chargeId?: string | null | undefined;
  /** Set when the bank restated the row's value date and the row is in a charge. */
  valueDateRestatement?:
    | {
        oldValueDate?: string | null | undefined;
        newValueDate?: string | null | undefined;
        ledgerBuilt: boolean;
        inLockedPeriod: boolean;
      }
    | null
    | undefined;
};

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
  ils?: TxnTypeState;
  foreign?: TxnTypeState;
  swift?: TxnTypeState;
  transferOrders?: TxnTypeState;
  securitiesInfo?: TxnTypeState;
  securitiesTransactions?: TxnTypeState;
  depositTaxEvents?: TxnTypeState;
  securityBalances?: TxnTypeState;
};

/** A warning of a step of the source as a whole (a steps-table row), see `task-step-warning`. */
export type StepWarning = { step: string; message: string };

export type TaskState = {
  status: TaskStatus;
  inserted?: number;
  skipped?: number;
  /** How long the task took, once done. */
  durationMs?: number;
  error?: string;
  /** The original error in full. Not shown: it is logged to the developer console. */
  technical?: string;
  details?: string;
  /**
   * Accounts that aren't set up in Accounter: what the upload was refused for (`error`), or
   * what the paused task waits for (`accounts-pending`).
   */
  missingAccounts?: MissingAccounts;
  /** While `accounts-pending`: accounts still to approve in the Accounts tab. */
  pendingAccounts?: string[];
  blockedAccounts?: string[];
  otpSourceId?: string;
  /** While `restatements-pending`: what the bank restated, awaiting the user. */
  pendingRestatements?: RestatementEntry[];
  /** While `restatements-pending`: transactions, or securities' price histories. */
  restatementsKind?: RestatementKind;
  insertedTransactions?: InsertedTransactionSummary[];
  changedTransactions?: ChangedTransaction[];
  accountSteps?: AccountStep[];
  monthSteps?: MonthStep[];
  stepWarnings?: StepWarning[];
  /** What the user should know about the source as a whole: see `task-notice`. */
  notices?: string[];
};

export type RunStatus = 'idle' | 'running' | 'complete';

export type UseRunSocketResult = {
  send: (msg: ClientMessage) => void;
  taskStates: Map<string, TaskState>;
  runStatus: RunStatus;
  summary: RunCompleteMessage | null;
  dismissOtp: (sourceId: string) => void;
};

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
  const [summary, setSummary] = useState<RunCompleteMessage | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let cancelled = false;

    const onMessage = (event: MessageEvent) => {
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

      setTaskStates(prev => {
        const next = new Map(prev);
        const get = (id: string): TaskState => next.get(id) ?? { status: 'pending' };

        switch (msg.type) {
          case 'task-pending':
            next.set(msg.sourceId, { status: 'pending' });
            break;
          case 'task-running':
            next.set(msg.sourceId, { ...get(msg.sourceId), status: 'running' });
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
            });
            break;
          case 'task-error': {
            // The steps stay: the accounts that did upload before the error are still shown.
            const { accountSteps, monthSteps, stepWarnings } = get(msg.sourceId);
            next.set(msg.sourceId, {
              status: 'error',
              error: msg.message,
              technical: msg.technical,
              details: msg.details,
              missingAccounts: msg.missingAccounts,
              accountSteps,
              monthSteps,
              stepWarnings,
            });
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
            });
            break;
          case 'task-restatements-resolved':
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'running',
              pendingRestatements: undefined,
              restatementsKind: undefined,
            });
            break;
          case 'otp-required':
            next.set(msg.sourceId, {
              ...get(msg.sourceId),
              status: 'otp-required',
              otpSourceId: msg.sourceId,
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
        setSummary(msg);
      } else if (msg.type === 'task-running') {
        setRunStatus('running');
      }
    };

    // The server requires the token as the first message before it acknowledges the socket.
    const socket = new WebSocket(wsUrl());
    wsRef.current = socket;
    let token: string | null = null;
    let opened = socket.readyState === WebSocket.OPEN;
    let authSent = false;

    const sendAuth = () => {
      if (cancelled || authSent || !token || !opened) return;
      if (socket.readyState !== WebSocket.OPEN) return;
      authSent = true;
      socket.send(JSON.stringify({ type: 'auth', token }));
    };

    socket.onopen = () => {
      opened = true;
      sendAuth();
    };
    socket.onmessage = onMessage;

    void serverToken().then(
      value => {
        token = value;
        sendAuth();
      },
      (err: unknown) => {
        if (!cancelled) console.error('[scraper] could not get the server token', err);
      },
    );

    return () => {
      cancelled = true;
      wsRef.current = null;
      if (socket.readyState === WebSocket.CONNECTING) {
        socket.onopen = () => socket.close();
      } else {
        socket.close();
      }
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const dismissOtp = useCallback((sourceId: string) => {
    setTaskStates(prev => {
      const next = new Map(prev);
      const state = next.get(sourceId);
      if (state?.status === 'otp-required') {
        next.set(sourceId, { ...state, status: 'running' });
      }
      return next;
    });
  }, []);

  return { send, taskStates, runStatus, summary, dismissOtp };
}
