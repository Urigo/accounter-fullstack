// @vitest-environment happy-dom

import type { ReactElement } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MissingAccounts } from '../../shared/ws-protocol.js';
import type { SourceConfig } from '../lib/source-types.js';
import { useHistory } from '../lib/use-history.js';
import { useRunSocket } from '../lib/ws.js';
import { Run } from '../screens/run.js';
import { EXAMPLE, fakeApi, SETTINGS, type FakeVault } from './helpers/fake-api.js';
import { fakeSocket } from './helpers/fake-socket.js';
import { renderInVault } from './helpers/vault-ctx.js';

const OFFICE: SourceConfig = {
  id: 'src-1',
  type: 'poalim',
  nickname: 'Office account',
  userCode: 'AB12',
  password: 'p',
};
const MAX: SourceConfig = { id: 'src-2', type: 'max', username: 'someone', password: 'p' };

const NOT_SET_UP: MissingAccounts = {
  businessId: 'acc-biz-1',
  businessName: 'Example Ltd',
  accounts: [
    {
      type: 'BANK_ACCOUNT',
      number: '100002',
      bankNumber: 12,
      branchNumber: 600,
      currencies: ['ILS'],
      suggestedName: 'Account 100002',
      reason: 'NOT_SET_UP',
    },
  ],
};

function RunScreen(): ReactElement {
  const socket = useRunSocket();
  const history = useHistory(socket.finished);
  return <Run socket={socket} history={history} />;
}

let socket: ReturnType<typeof fakeSocket>;

beforeEach(() => {
  socket = fakeSocket();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderRun(vault: Partial<FakeVault> = {}) {
  fakeApi({ sources: [OFFICE, MAX], businesses: [EXAMPLE], ...vault });
  renderInVault(<RunScreen />);
  await screen.findByRole('group', { name: 'Office account' });
}

const card = (name = 'Office account') => within(screen.getByRole('group', { name }));
const runButton = (sources = 2) =>
  screen.getByRole<HTMLButtonElement>('button', {
    name: sources === 1 ? 'Run 1 source' : `Run ${sources} sources`,
  });

describe('Run — what to read', () => {
  it('runs every source, over the months the settings say', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 11) });
    // More than a bank serves is fine: each source applies its own limit.
    await renderRun({ settings: { ...SETTINGS, defaultDateRangeMonths: 30 } });
    expect(await screen.findByText('11 Jun 2024 to today')).toBeTruthy();

    await userEvent.click(runButton());
    expect(socket.sent).toEqual([
      { type: 'run-start', sourceIds: ['src-1', 'src-2'], dateFrom: '2024-06-11' },
    ]);
  });

  it('leaves out the sources that are not ticked', async () => {
    await renderRun();
    await userEvent.click(card('Max').getByRole('checkbox', { name: 'Max' }));
    await userEvent.click(runButton(1));
    expect(socket.sent).toMatchObject([{ type: 'run-start', sourceIds: ['src-1'] }]);

    await userEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(runButton(2)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Select none' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Run' }).disabled).toBe(true);
  });

  it('reads between two days, and does not start on days in the wrong order', async () => {
    await renderRun();
    await userEvent.click(screen.getByRole('radio', { name: 'Dates' }));
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });

    type('First day', '2026-10-05');
    type('Last day', '2026-10-01');
    expect(screen.getByRole('alert').textContent).toBe('The last day is before the first.');
    expect(runButton().disabled).toBe(true);

    type('Last day', '2026-10-31');
    await userEvent.click(runButton());
    expect(socket.sent).toMatchObject([{ dateFrom: '2026-10-05', dateTo: '2026-10-31' }]);
  });

  it.each(['', '0', '1.5', '99999999'])('does not start on %j months', async months => {
    await renderRun();
    socket.push({ type: 'task-done', sourceId: 'src-1', inserted: 0, skipped: 0, insertedIds: [] });
    socket.push({ type: 'run-complete', totalInserted: 0, totalSkipped: 0, errors: 0 });
    fireEvent.change(screen.getByLabelText('Months to read'), { target: { value: months } });

    expect(screen.getByRole('alert').textContent).toBe('Give a whole number of months.');
    expect(runButton().disabled).toBe(true);
    const runAgain = card().getByRole<HTMLButtonElement>('button', { name: 'Run again' });
    expect(runAgain.disabled).toBe(true);
  });

  it('sends the user to add a source when there is none', async () => {
    fakeApi();
    renderInVault(<RunScreen />);
    expect(await screen.findByText('No banks or cards yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a source' }).getAttribute('href')).toBe(
      '#/sources',
    );
  });

  it('says when each source ran last', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 11, 15) });
    const startedAt = new Date(2026, 11, 10, 9, 5).toISOString();
    const source = { sourceType: 'poalim', inserted: 0, skipped: 0 };
    await renderRun({
      history: {
        persisted: true,
        records: [
          {
            id: 'run-1',
            startedAt,
            completedAt: startedAt,
            totalInserted: 0,
            totalSkipped: 0,
            errorCount: 1,
            sources: [
              { ...source, sourceId: 'src-1', nickname: 'Office account', status: 'done' },
              { ...source, sourceId: 'src-2', nickname: 'Max', status: 'error' },
            ],
          },
        ],
      },
    });
    expect(await card().findByText('Last run yesterday, 09:05')).toBeTruthy();
    expect(card('Max').getByText('Failed yesterday, 09:05')).toBeTruthy();
  });
});

describe('Run — while it runs', () => {
  it('follows each source, and sums the run up when it ends', async () => {
    await renderRun();
    await userEvent.click(runButton());

    socket.push(
      { type: 'task-pending', sourceId: 'src-1' },
      { type: 'task-pending', sourceId: 'src-2' },
    );
    expect(card().getByText('Waiting')).toBeTruthy();

    socket.push({ type: 'task-running', sourceId: 'src-1' });
    expect(card().getByText('Running')).toBeTruthy();
    expect(card().getByText('Signing in to Bank Hapoalim')).toBeTruthy();

    socket.push({
      type: 'task-done',
      sourceId: 'src-1',
      durationMs: 65_000,
      inserted: 5,
      skipped: 2,
      insertedIds: [],
      businesses: [{ id: 'biz-1', name: 'Example Ltd', inserted: 5, skipped: 2 }],
    });
    expect(card().getByText('Done')).toBeTruthy();
    expect(card().getByText('1m 05s')).toBeTruthy();
    expect(card().getByText('5 new')).toBeTruthy();
    expect(card().getByText('2 already there')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /1 of 2 done/ }).disabled).toBe(
      true,
    );

    socket.push(
      { type: 'task-error', sourceId: 'src-2', message: 'Could not sign in.' },
      { type: 'run-complete', totalInserted: 5, totalSkipped: 2, errors: 1 },
    );
    const summary = within(screen.getByRole('region', { name: 'Run summary' }));
    expect(summary.getByText('5')).toBeTruthy();
    expect(summary.getByText('new transactions in Example Ltd')).toBeTruthy();
    expect(summary.getByText(/2 already in Accounter/)).toBeTruthy();
    expect(summary.getByRole('alert').textContent).toContain('1 source did not finish: Max');
    expect(runButton().disabled).toBe(false);
  });

  it('tells how many new transactions each business got', async () => {
    await renderRun();
    socket.push(
      { type: 'task-pending', sourceId: 'src-1' },
      { type: 'task-pending', sourceId: 'src-2' },
      {
        type: 'task-done',
        sourceId: 'src-1',
        inserted: 5,
        skipped: 0,
        insertedIds: [],
        businesses: [
          { id: 'biz-1', name: 'Example Ltd', inserted: 2, skipped: 0 },
          { id: 'biz-2', name: 'Private Ltd', inserted: 3, skipped: 0 },
        ],
      },
      {
        type: 'task-done',
        sourceId: 'src-2',
        inserted: 4,
        skipped: 0,
        insertedIds: [],
        businesses: [{ id: 'biz-1', name: 'Example Ltd', inserted: 4, skipped: 0 }],
      },
      { type: 'run-complete', totalInserted: 9, totalSkipped: 0, errors: 0 },
    );
    expect(screen.getByRole('region', { name: 'Run summary' }).textContent).toContain(
      'new transactions: 6 in Example Ltd and 3 in Private Ltd',
    );
  });

  it('asks for a code by the name of its bank, and again from the source when it was put off', async () => {
    await renderRun();
    socket.push(
      { type: 'task-running', sourceId: 'src-1' },
      { type: 'otp-required', sourceId: 'src-1' },
    );
    const dialog = () => screen.queryByRole('dialog', { name: 'Enter the code from Bank Hapoalim' });
    expect(dialog()?.textContent).toContain('Office account');

    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(card().getByText('Needs a code')).toBeTruthy();

    await userEvent.click(card().getByRole('button', { name: 'Enter the code' }));
    await userEvent.type(screen.getByLabelText('One-time code'), ' 123456{Enter}');
    expect(socket.sent).toEqual([{ type: 'otp-submit', sourceId: 'src-1', otp: '123456' }]);
    await waitFor(() => expect(dialog()).toBeNull());
    expect(card().getByText('Running')).toBeTruthy();

    // A code the bank refused: it asks for another one.
    socket.push({ type: 'otp-required', sourceId: 'src-1' });
    expect(dialog()).toBeTruthy();
  });

  it('waits for accounts, and carries on after a check', async () => {
    await renderRun();
    socket.push(
      { type: 'task-running', sourceId: 'src-1' },
      {
        type: 'task-accounts-pending',
        sourceId: 'src-1',
        unknownAccounts: [],
        missingAccounts: [NOT_SET_UP],
      },
    );
    expect(card().getByText('Needs accounts')).toBeTruthy();
    expect(card().getByText('Not set up in Example Ltd')).toBeTruthy();
    expect(card().queryByRole('button', { name: 'Run again' })).toBeNull();

    await userEvent.click(card().getByRole('button', { name: 'Check again' }));
    await userEvent.click(card().getByRole('button', { name: 'Stop this source' }));
    expect(socket.sent).toEqual([
      { type: 'accounts-recheck', sourceId: 'src-1' },
      { type: 'accounts-cancel', sourceId: 'src-1' },
    ]);

    socket.push({ type: 'task-accounts-resolved', sourceId: 'src-1' });
    expect(card().getByText('Running')).toBeTruthy();
    expect(card().queryByText('Not set up in Example Ltd')).toBeNull();
  });

  it('waits for a review of what the bank restated', async () => {
    await renderRun();
    socket.push(
      { type: 'task-running', sourceId: 'src-1' },
      {
        type: 'task-restatements-pending',
        sourceId: 'src-1',
        restatements: [{ id: 'r1', changedFields: [{ field: 'date', newValue: '2026-01-01' }] }],
      },
    );
    expect(card().getByText('Needs review')).toBeTruthy();
    await userEvent.click(card().getByRole('button', { name: 'Update 1 of 1' }));
    expect(socket.sent).toEqual([
      { type: 'restatements-submit', sourceId: 'src-1', updateIds: ['r1'] },
    ]);

    socket.push({ type: 'task-restatements-resolved', sourceId: 'src-1' });
    expect(card().getByText('Running')).toBeTruthy();
    expect(card().queryByRole('button', { name: 'Skip all' })).toBeNull();
  });

  it('says it lost the app, and that it does not know how its sources ended', async () => {
    await renderRun();
    socket.push({ type: 'task-running', sourceId: 'src-1' });
    socket.lose();
    expect(screen.getByRole('alert').textContent).toContain('Not connected to the scraper app');
    expect(card().getByText('Unknown')).toBeTruthy();
    expect(runButton().disabled).toBe(true);
  });
});

describe('Run — when something fails', () => {
  it('shows a plain message, and logs the full error to the console only, once', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderRun();
    socket.push(
      { type: 'task-pending', sourceId: 'src-1' },
      {
        type: 'task-error',
        sourceId: 'src-1',
        message: 'The website didn’t reach the expected page in time.',
        technical: 'TimeoutError: locator.click: Timeout 30000ms exceeded.\nCall log: …',
      },
    );
    const alert = card().getByRole('alert').textContent ?? '';
    expect(alert).toContain('The website didn’t reach the expected page in time.');
    expect(alert).toContain('developer console');
    expect(alert).not.toContain('locator.click');
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]!.join(' ')).toContain('TimeoutError: locator.click');
  });

  it('runs one source again, and keeps what the others brought', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderRun({ settings: { ...SETTINGS, accounterWebUrl: 'http://localhost:3001' } });
    socket.push(
      { type: 'task-pending', sourceId: 'src-1' },
      { type: 'task-pending', sourceId: 'src-2' },
      { type: 'task-done', sourceId: 'src-2', inserted: 7, skipped: 0, insertedIds: [] },
      {
        type: 'task-accounts-found',
        sourceId: 'src-1',
        accounts: [{ accountNumber: '100001', branchNumber: 600, bankNumber: 12 }],
      },
      {
        type: 'task-error',
        sourceId: 'src-1',
        message: '1 account is not set up in Example Ltd.',
        missingAccounts: [NOT_SET_UP],
      },
      { type: 'run-complete', totalInserted: 7, totalSkipped: 0, errors: 1 },
    );
    expect(
      card().getByRole('link', { name: 'Create in Accounter' }).getAttribute('href'),
    ).toContain('http://localhost:3001/businesses/acc-biz-1?');
    // What it read before the error can still be looked at.
    await userEvent.click(card().getByRole('button', { name: 'Steps' }));
    expect(card().getByRole('list', { name: 'Steps of account 600-100001' })).toBeTruthy();

    await userEvent.click(card().getByRole('button', { name: 'Run again' }));
    expect(socket.sent).toMatchObject([{ type: 'run-start', sourceIds: ['src-1'] }]);
    expect(card('Max').getByText('7 new')).toBeTruthy();
  });

  it('shows what was stored before a source failed, and counts it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderRun();
    socket.push(
      { type: 'task-pending', sourceId: 'src-1' },
      { type: 'task-error', sourceId: 'src-1', message: 'server down' },
      {
        type: 'task-partial',
        sourceId: 'src-1',
        inserted: 1,
        skipped: 4,
        insertedTransactions: [{ id: 'new-1', description: 'Coffee', businessId: 'biz-1' }],
        businesses: [{ id: 'biz-1', name: 'Example Ltd', inserted: 1, skipped: 4 }],
      },
      { type: 'run-complete', totalInserted: 1, totalSkipped: 4, errors: 1 },
    );
    expect(card().getByRole('alert').textContent).toContain('server down');
    expect(card().getByText('1 new')).toBeTruthy();
    expect(card().getByText('Coffee')).toBeTruthy();
    expect(screen.getByText('new transaction in Example Ltd')).toBeTruthy();
  });

  it('says why a run did not start, until the next try', async () => {
    await renderRun({ businesses: [] });
    socket.push({ type: 'run-error', message: 'There is nowhere to upload to yet.' });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('There is nowhere to upload to yet.');
    expect(within(alert).getByRole('link', { name: 'Businesses' })).toBeTruthy();

    await userEvent.click(runButton());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names the accounts a source was stopped for', async () => {
    await renderRun();
    socket.push({
      type: 'task-blocked',
      sourceId: 'src-1',
      sourceType: 'poalim',
      unknownAccounts: ['600-100001', '600-100002'],
    });
    expect(card().getByText('Stopped')).toBeTruthy();
    expect(card().getByText('600-100001')).toBeTruthy();
    expect(card().getByText('600-100002')).toBeTruthy();
  });

  it('shows a notice about the source as a whole', async () => {
    await renderRun();
    socket.push(
      { type: 'task-pending', sourceId: 'src-2' },
      {
        type: 'task-notice',
        sourceId: 'src-2',
        message: 'This bank serves 36 months back at most.',
      },
      { type: 'task-done', sourceId: 'src-2', inserted: 0, skipped: 0, insertedIds: [] },
    );
    expect(card('Max').getByText('This bank serves 36 months back at most.')).toBeTruthy();
  });
});
