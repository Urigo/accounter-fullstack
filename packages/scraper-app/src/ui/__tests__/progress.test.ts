import { describe, expect, it } from 'vitest';
import {
  accountProgress,
  describeActivity,
  monthLabel,
  monthProgress,
  taskWarnings,
} from '../lib/progress.js';
import type { SourceConfig } from '../lib/source-types.js';
import type { AccountStep, TaskState } from '../lib/ws.js';

const POALIM: SourceConfig = {
  id: 'src-1',
  type: 'poalim',
  userCode: 'AB12',
  password: 'p',
  options: { fetchSecurities: true },
};
const LEUMI: SourceConfig = { id: 'src-2', type: 'leumi', username: 'someone', password: 'p' };

describe('accountProgress', () => {
  const labels = (source: SourceConfig | undefined, account: AccountStep) =>
    accountProgress(account, source, false).map(({ label }) => label);

  it('lists the steps this source goes through, and no others', () => {
    expect(labels(LEUMI, { accountId: '1' })).toEqual(['Shekel', 'Foreign']);
    expect(labels(POALIM, { accountId: '1' })).toEqual([
      'Shekel',
      'Foreign',
      'SWIFT',
      'Transfers',
      'Securities',
      'Holdings',
      'Trades',
    ]);
    // One it did go through shows, whatever the settings of the source say now.
    expect(labels(LEUMI, { accountId: '1', swift: { phase: 'fetching' } })).toContain('SWIFT');
  });

  it('tells how far each got, and that a run which ended never got to the rest', () => {
    const account: AccountStep = {
      accountId: '1',
      ils: { phase: 'done', inserted: 2, skipped: 0 },
      foreign: { phase: 'done', inserted: 0, skipped: 0, warning: 'NOT uploaded' },
      swift: { phase: 'uploading', count: 3 },
    };
    const states = (finished: boolean) =>
      accountProgress(account, POALIM, finished)
        .slice(0, 4)
        .map(({ state, detail }) => [state, detail]);
    expect(states(false)).toEqual([
      ['done', '2 new'],
      ['warning', 'Nothing new'],
      ['active', 'Uploading 3'],
      ['waiting', undefined],
    ]);
    expect(states(true).slice(2)).toEqual([
      ['off', undefined],
      ['off', undefined],
    ]);
  });
});

describe('monthProgress', () => {
  it('names a month, and a step that is none', () => {
    expect(['2026-12', 'credit-cards', 'security prices'].map(monthLabel)).toEqual([
      'Dec 2026',
      'Credit cards',
      'Security prices',
    ]);
  });

  it('shows no step as going on once the run has ended', () => {
    const steps = monthProgress(
      [
        { month: '2026-10', phase: 'fetching' },
        { month: '2026-11', phase: 'fetched', transactionCount: 4 },
        { month: '2026-12', phase: 'error', error: 'no answer' },
      ],
      true,
    );
    expect(steps.map(({ state }) => state)).toEqual(['off', 'done', 'error']);
  });

  it('does not show a month with a warning as simply done', () => {
    const steps = monthProgress(
      [
        { month: '2026-11', phase: 'uploaded', inserted: 2 },
        { month: '2026-12', phase: 'uploaded', inserted: 3 },
      ],
      true,
      [{ step: '2026-12', message: 'a card was NOT uploaded' }],
    );
    expect(steps.map(({ state }) => state)).toEqual(['done', 'warning']);
  });
});

describe('describeActivity', () => {
  const activity = (state: Partial<TaskState>) =>
    describeActivity({ status: 'running', ...state }, POALIM);

  it.each<[Partial<TaskState>, string]>([
    [{ status: 'pending' }, 'Waiting for its turn'],
    [{}, 'Signing in to Bank Hapoalim'],
    [
      {
        accountSteps: [
          { accountId: '600-100001', ils: { phase: 'fetching' } },
          { accountId: '600-100002', vaultStatus: 'ignored' },
        ],
      },
      'Reading account 600-100001',
    ],
    [
      {
        accountSteps: [
          { accountId: '600-100001', ils: { phase: 'fetching' } },
          { accountId: '600-100002', ils: { phase: 'fetching' } },
        ],
      },
      'Reading account 600-100002 (2 of 2)',
    ],
    [
      { accountSteps: [{ accountId: '600-100001', ils: { phase: 'uploading', count: 3 } }] },
      'Uploading account 600-100001',
    ],
    [{ monthSteps: [{ month: '2026-12', phase: 'fetching' }] }, 'Reading Dec 2026'],
    [{ monthSteps: [{ month: 'security prices', phase: 'uploading' }] }, 'Uploading security prices'],
    [{ status: 'accounts-pending' }, 'Paused, waiting for you'],
  ])('says what goes on: %j', (state, expected) => {
    expect(activity(state)).toBe(expected);
  });
});

describe('taskWarnings', () => {
  it('collects them from every part of a task', () => {
    expect(
      taskWarnings({
        status: 'done',
        notices: ['read from a later day'],
        accountSteps: [
          { accountId: '600-100001', ils: { phase: 'done', warning: 'a page is missing' } },
        ],
        stepWarnings: [{ step: 'security prices', message: 'one has no date' }],
        monthSteps: [{ month: '2026-12', phase: 'error', error: 'no answer' }],
      }),
    ).toEqual([
      { where: null, message: 'read from a later day' },
      { where: '600-100001 · Shekel', message: 'a page is missing' },
      { where: 'Security prices', message: 'one has no date' },
      { where: 'Dec 2026', message: 'no answer' },
    ]);
  });
});
