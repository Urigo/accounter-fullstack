import { format, isValid, parse } from 'date-fns';
import type { TxnType } from '../../shared/ws-protocol.js';
import type { Step, StepState } from '../components/honeycomb.js';
import { capitalize } from './format.js';
import { SOURCE_LABELS, type SourceConfig } from './source-types.js';
import type { AccountStep, MonthStep, StepWarning, TaskState } from './ws.js';

/** The steps of an account, in the order they are uploaded. */
const STEP_LABELS: [TxnType, string][] = [
  ['ils', 'Shekel'],
  ['foreign', 'Foreign'],
  ['swift', 'SWIFT'],
  ['transferOrders', 'Transfers'],
  ['securitiesInfo', 'Securities'],
  ['securityBalances', 'Holdings'],
  ['securitiesTransactions', 'Trades'],
  ['depositTaxEvents', 'Deposit tax'],
];

/** The steps a source goes through for each account, so all of them show from the start. */
function expectedSteps(source: SourceConfig | undefined): ReadonlySet<TxnType> {
  const steps = new Set<TxnType>(['ils', 'foreign']);
  if (source?.type !== 'poalim') return steps;
  steps.add('swift').add('transferOrders');
  if (source.options?.fetchSecurities) {
    steps.add('securitiesInfo').add('securityBalances').add('securitiesTransactions');
  }
  if (source.options?.fetchDepositsTaxEvents) steps.add('depositTaxEvents');
  return steps;
}

const newCount = (inserted: number | undefined) =>
  inserted ? `${inserted.toLocaleString('en-US')} new` : 'Nothing new';

/** How far each kind of data of one account got. */
export function accountProgress(
  account: AccountStep,
  source: SourceConfig | undefined,
  finished: boolean,
): Step[] {
  const expected = expectedSteps(source);
  return STEP_LABELS.flatMap(([key, label]): Step[] => {
    const step = account[key];
    if (!step) {
      if (!expected.has(key)) return [];
      return [{ key, label, state: finished ? 'off' : 'waiting', detail: undefined }];
    }
    if (step.phase === 'done') {
      return [
        {
          key,
          label,
          state: step.warning ? 'warning' : 'done',
          detail: newCount(step.inserted),
        },
      ];
    }
    // A run that ended here never got the rest of this step.
    const state: StepState = finished ? (step.warning ? 'warning' : 'off') : 'active';
    const detail = finished
      ? undefined
      : step.phase === 'uploading'
        ? `Uploading ${step.count ?? ''}`.trim()
        : 'Reading';
    return [{ key, label, state, detail }];
  });
}

/** A step's own name: `2026-12` is `Dec 2026`, and `security prices` is `Security prices`. */
export function monthLabel(month: string): string {
  const date = parse(month, 'yyyy-MM', new Date());
  if (isValid(date)) return format(date, 'MMM yyyy');
  return capitalize(month.replace(/-/g, ' '));
}

/** How far each month of a source, or each step of the source as a whole, got. */
export function monthProgress(
  steps: readonly MonthStep[],
  finished: boolean,
  warnings: readonly StepWarning[] = [],
): Step[] {
  return steps.map(step => {
    const base = { key: step.month, label: monthLabel(step.month) };
    const done: StepState = warnings.some(w => w.step === step.month) ? 'warning' : 'done';
    switch (step.phase) {
      case 'fetching':
        return { ...base, state: finished ? 'off' : 'active', detail: finished ? '' : 'Reading' };
      case 'fetched':
        return {
          ...base,
          state: finished ? done : 'active',
          detail: step.transactionCount ? `${step.transactionCount} read` : 'Empty',
        };
      case 'uploading':
        return { ...base, state: finished ? 'off' : 'active', detail: finished ? '' : 'Uploading' };
      case 'uploaded':
        return { ...base, state: done, detail: newCount(step.inserted) };
      case 'error':
        return { ...base, state: 'error', detail: 'Failed' };
    }
  });
}

/** What a task is doing right now, in a few words. */
export function describeActivity(state: TaskState, source: SourceConfig | undefined): string {
  if (state.status === 'pending') return 'Waiting for its turn';
  if (state.status === 'accounts-pending' || state.status === 'restatements-pending') {
    return 'Paused, waiting for you';
  }
  const accounts = (state.accountSteps ?? []).filter(a => a.vaultStatus !== 'ignored');
  const during = (account: AccountStep, phase: 'fetching' | 'uploading') =>
    STEP_LABELS.find(([key]) => account[key]?.phase === phase);

  for (const account of accounts) {
    if (during(account, 'uploading')) return `Uploading account ${account.accountId}`;
  }
  const month = state.monthSteps?.findLast(
    step => step.phase === 'fetching' || step.phase === 'uploading',
  );
  if (month) {
    const what = /^\d/.test(month.month)
      ? monthLabel(month.month)
      : monthLabel(month.month).toLowerCase();
    return `${month.phase === 'uploading' ? 'Uploading' : 'Reading'} ${what}`;
  }
  const reading = accounts.findLastIndex(account => during(account, 'fetching'));
  if (reading >= 0) {
    const position = accounts.length > 1 ? ` (${reading + 1} of ${accounts.length})` : '';
    return `Reading account ${accounts[reading]!.accountId}${position}`;
  }
  if (accounts.length > 0 || (state.monthSteps?.length ?? 0) > 0) return 'Working';
  return `Signing in to ${source ? SOURCE_LABELS[source.type] : 'the bank'}`;
}

export type TaskWarning = { where: string | null; message: string };

/**
 * Everything a task warned about, in words: about the source as a whole, about a step of an
 * account, about a step of the source, and the months that could not be read.
 */
export function taskWarnings(state: TaskState): TaskWarning[] {
  return [
    ...(state.notices ?? []).map(message => ({ where: null, message })),
    ...(state.accountSteps ?? []).flatMap(account =>
      STEP_LABELS.flatMap(([key, label]) => {
        const message = account[key]?.warning;
        return message ? [{ where: `${account.accountId} · ${label}`, message }] : [];
      }),
    ),
    ...(state.stepWarnings ?? []).map(({ step, message }) => ({
      where: monthLabel(step),
      message,
    })),
    ...(state.monthSteps ?? []).flatMap(({ month, error }) =>
      error ? [{ where: monthLabel(month), message: error }] : [],
    ),
  ];
}

/** Whether anything of the task's own steps can be shown. */
export function hasProgress(state: TaskState): boolean {
  return (state.accountSteps?.length ?? 0) > 0 || (state.monthSteps?.length ?? 0) > 0;
}
