// @vitest-environment happy-dom

import type { ReactElement } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunRecord, SourceRunRecord } from '../../shared/types.js';
import { useHistory } from '../lib/use-history.js';
import { History } from '../screens/history.js';
import { fakeApi, Refusal } from './helpers/fake-api.js';
import { renderInVault } from './helpers/vault-ctx.js';

const at = (day: number, hour: number, minute = 0, second = 0) =>
  new Date(2026, 11, day, hour, minute, second).toISOString();

const CARDS: SourceRunRecord = {
  sourceId: 'src-1',
  nickname: 'Office cards',
  sourceType: 'max',
  status: 'done',
  inserted: 7,
  skipped: 1,
};

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  return {
    id: 'run-1',
    startedAt: at(10, 9),
    completedAt: at(10, 9, 2, 30),
    totalInserted: 10,
    totalSkipped: 2,
    errorCount: 0,
    sources: [CARDS],
    ...overrides,
  };
}

function HistoryScreen(): ReactElement {
  return <History history={useHistory(null)} />;
}

function renderHistory(records: RunRecord[], persisted = true) {
  const api = fakeApi({ history: { records, persisted } });
  renderInVault(<HistoryScreen />);
  return api;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 11, 15) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('History', () => {
  it('says so when nothing ran yet', async () => {
    renderHistory([]);
    expect(await screen.findByText('No runs yet')).toBeTruthy();
  });

  it('lists the runs, the latest first, each with how it went', async () => {
    renderHistory([
      run({
        id: 'older',
        startedAt: at(1, 8),
        completedAt: at(1, 8, 0, 5),
        sources: [{ ...CARDS, status: 'error' }, { ...CARDS, sourceId: 'src-2' }],
        totalInserted: 1200,
      }),
      run({ id: 'newer' }),
    ]);
    const list = await screen.findByRole('list', { name: 'Runs' });
    expect(within(list).getAllByRole('button').map(row => row.textContent)).toEqual([
      'Yesterday, 09:001 source in 2m 30sDone10 new2 known',
      '1 Dec, 08:002 sources in 5s1 of 2 not finished1,200 new2 known',
    ]);
  });

  it('opens a run to tell what became of each source', async () => {
    renderHistory([
      run({
        sources: [
          {
            ...CARDS,
            businesses: [
              { id: 'biz-1', name: 'Example Ltd', inserted: 5, skipped: 1 },
              { id: 'biz-2', name: 'Private Ltd', inserted: 2, skipped: 0 },
            ],
          },
          // Without a nickname it is recorded by its id.
          { ...CARDS, sourceId: 'src-2', nickname: 'src-2', status: 'error', error: 'server down' },
          {
            ...CARDS,
            sourceId: 'src-3',
            sourceType: 'poalim',
            nickname: 'src-3',
            status: 'blocked',
            blockedAccounts: ['600-100001'],
          },
        ],
      }),
    ]);
    await userEvent.click(await screen.findByRole('button', { name: /Yesterday, 09:00/ }));
    const table = screen.getByRole('table', { name: 'Sources of the run of yesterday, 09:00' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map(row => within(row).getAllByRole('cell').map(cell => cell.textContent)),
    ).toEqual([
      ['Office cards', 'Done', '7', '1', 'Example Ltd: 5 new · Private Ltd: 2 new'],
      ['Max', 'Failed', '7', '1', 'server down'],
      ['Bank Hapoalim', 'Stopped', '7', '1', 'No business was chosen for 600-100001'],
    ]);
  });

  it('says when only this session’s runs are kept, and where to change that', async () => {
    renderHistory([run()], false);
    expect(await screen.findByText('Only this session’s runs are listed')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('#/settings');
  });

  it('does not say it when the history is kept in a file', async () => {
    renderHistory([run()]);
    await screen.findByRole('list', { name: 'Runs' });
    expect(screen.queryByText(/this session’s runs/)).toBeNull();
  });

  it('offers to read it again when that failed', async () => {
    let broken = true;
    fakeApi(
      {},
      {
        'GET /api/history': () =>
          broken ? new Refusal(500, 'boom') : { records: [run()], persisted: true },
      },
    );
    renderInVault(<HistoryScreen />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not read the run history.',
    );
    broken = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Runs' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
