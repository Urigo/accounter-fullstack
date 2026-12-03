// @vitest-environment happy-dom

import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { TaskRow } from '../components/task-row.js';
import type { TaskState } from '../lib/ws.js';

const state = {
  status: 'done',
  inserted: 1,
  skipped: 0,
  insertedTransactions: [{ id: 'new-1', date: '2026-10-01', description: 'Coffee', amount: '-12' }],
  changedTransactions: [
    { id: 'changed-1', changedFields: [{ field: 'description', oldValue: 'A', newValue: 'B' }] },
    { id: 'changed-2', changedFields: [{ field: 'amount', oldValue: '1', newValue: '2' }] },
  ],
} as TaskState;

async function openDetails() {
  render(<TaskRow sourceId="poalim-1" nickname="Poalim" state={state} />);
  await userEvent.click(screen.getByRole('button', { name: /details/i }));
}

describe('TaskRow — completed run details', () => {
  it('shows new transactions but keeps the changed-transactions list collapsed', async () => {
    await openDetails();
    expect(screen.getByText('Coffee')).toBeTruthy();
    const changed = screen.getByRole('button', { name: /changed transactions \(2\)/i });
    expect(changed.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('changed-1')).toBeNull();
  });

  it('expands and collapses the changed-transactions list', async () => {
    await openDetails();
    const changed = screen.getByRole('button', { name: /changed transactions/i });
    await userEvent.click(changed);
    expect(screen.getByText('changed-1')).toBeTruthy();
    expect(screen.getByText('changed-2')).toBeTruthy();
    await userEvent.click(changed);
    expect(screen.queryByText('changed-1')).toBeNull();
  });

  it('can collapse the new-transactions list too', async () => {
    await openDetails();
    await userEvent.click(screen.getByRole('button', { name: /new transactions \(1\)/i }));
    expect(screen.queryByText('Coffee')).toBeNull();
  });
});

describe('TaskRow — accounts not set up in Accounter', () => {
  const missingState = {
    status: 'error',
    error: '2 accounts are not set up in Accounter for this business.',
    details: 'Code: ACCOUNT_NOT_SET_UP',
    missingAccounts: {
      businessId: 'biz-1',
      accounts: [
        {
          type: 'BANK_ACCOUNT',
          number: '12345',
          bankNumber: 10,
          branchNumber: 800,
          currencies: ['ILS'],
          suggestedName: 'Leumi 12345',
        },
        {
          type: 'CREDIT_CARD',
          number: '1234',
          bankNumber: null,
          branchNumber: null,
          currencies: ['ILS', 'USD'],
          suggestedName: 'Leumi card 1234',
        },
      ],
    },
  } as TaskState;

  it('lists each missing account with a link that creates it in Accounter', () => {
    render(
      <TaskRow
        sourceId="leumi-1"
        nickname="Leumi"
        state={missingState}
        accounterWebUrl="http://localhost:3001"
      />,
    );

    expect(screen.getByText('Bank account 12345, bank 10, branch 800')).toBeTruthy();
    expect(screen.getByText('Card ending 1234')).toBeTruthy();
    const links = screen.getAllByRole('link', { name: /create in accounter/i });
    expect(links).toHaveLength(2);
    expect(links[1]!.getAttribute('href')).toBe(
      'http://localhost:3001/businesses/biz-1?tab=accounts&newAccount=1&type=CREDIT_CARD&number=1234&name=Leumi+card+1234&currencies=ILS%2CUSD',
    );
    expect(links[1]!.getAttribute('target')).toBe('_blank');
    expect(links[1]!.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText(/the ledger needs one/i)).toBeTruthy();
  });

  it('points to Settings when the Accounter address is not set', async () => {
    let navigated = false;
    render(
      <TaskRow
        sourceId="leumi-1"
        nickname="Leumi"
        state={missingState}
        onNavigateSettings={() => {
          navigated = true;
        }}
      />,
    );

    expect(screen.queryByRole('link', { name: /create in accounter/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(navigated).toBe(true);
  });

  it('runs the source again', async () => {
    let reruns = 0;
    const { rerender } = render(
      <TaskRow
        sourceId="leumi-1"
        nickname="Leumi"
        state={missingState}
        onRerun={() => {
          reruns += 1;
        }}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /run this source again/i }));
    expect(reruns).toBe(1);

    rerender(
      <TaskRow sourceId="leumi-1" nickname="Leumi" state={missingState} onRerun={() => {}} rerunDisabled />,
    );
    expect(
      (screen.getByRole('button', { name: /run this source again/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows no panel for any other error', () => {
    render(
      <TaskRow
        sourceId="leumi-1"
        nickname="Leumi"
        state={{ status: 'error', error: 'boom' } as TaskState}
        onRerun={() => {}}
      />,
    );
    expect(screen.queryByText(/not set up in accounter/i)).toBeNull();
  });
});

describe('TaskRow — paused for accounts', () => {
  const pausedState = {
    status: 'accounts-pending',
    pendingAccounts: [],
    missingAccounts: {
      businessId: 'biz-1',
      accounts: [
        {
          type: 'CREDIT_CARD',
          number: '1111',
          bankNumber: null,
          branchNumber: null,
          currencies: ['ILS'],
          suggestedName: 'Leumi card 1111',
        },
      ],
    },
  } as TaskState;

  it('says the scrape carries on after a check, and offers no re-run', () => {
    render(
      <TaskRow
        sourceId="leumi-1"
        nickname="Leumi"
        state={pausedState}
        accounterWebUrl="http://localhost:3001"
        onRerun={() => {}}
        onRecheck={() => {}}
        onCancelPending={() => {}}
      />,
    );

    expect(screen.getByText(/click check again: the scrape carries on/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /run this source again/i })).toBeNull();
    expect(screen.queryByText(/not approved yet/i)).toBeNull();
  });

  it('lets one check run at a time, until the server answers', async () => {
    let checks = 0;
    const onRecheck = () => {
      checks += 1;
    };
    const { rerender } = render(
      <TaskRow sourceId="leumi-1" nickname="Leumi" state={pausedState} onRecheck={onRecheck} />,
    );

    await userEvent.click(screen.getByRole('button', { name: /check again/i }));
    const checking = screen.getByRole('button', { name: /checking/i }) as HTMLButtonElement;
    expect(checking.disabled).toBe(true);
    expect(checks).toBe(1);

    // The server answers with the same accounts still missing.
    rerender(
      <TaskRow
        sourceId="leumi-1"
        nickname="Leumi"
        state={{ ...pausedState }}
        onRecheck={onRecheck}
      />,
    );
    expect(
      (screen.getByRole('button', { name: /check again/i }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});
