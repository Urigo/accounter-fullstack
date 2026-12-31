// @vitest-environment happy-dom

import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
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

describe('TaskRow — links to the charges in Accounter', () => {
  const linkedState = {
    status: 'done',
    inserted: 2,
    skipped: 0,
    insertedTransactions: [
      { id: 'new-1', description: 'Coffee', chargeId: 'charge-1' },
      { id: 'new-2', description: 'Tea', chargeId: null },
    ],
    changedTransactions: [
      { id: 'changed-1', chargeId: 'charge-2', changedFields: [{ field: 'x', newValue: '1' }] },
      { id: 'changed-2', changedFields: [{ field: 'y', newValue: '2' }] },
    ],
  } as TaskState;

  async function openLinkedDetails(accounterWebUrl?: string) {
    render(
      <TaskRow
        sourceId="poalim-1"
        nickname="Poalim"
        state={linkedState}
        accounterWebUrl={accounterWebUrl}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /details/i }));
    await userEvent.click(screen.getByRole('button', { name: /changed transactions/i }));
  }

  it('links a new or changed row to its charge, in a new tab', async () => {
    await openLinkedDetails('https://www.accounter.tax');
    const links = screen.getAllByRole('link');
    expect(links.map(l => l.getAttribute('href'))).toEqual([
      'https://www.accounter.tax/charges/charge-1',
      'https://www.accounter.tax/charges/charge-2',
    ]);
    expect(links.every(l => l.getAttribute('target') === '_blank')).toBe(true);
    expect(screen.getByRole('link', { name: 'changed-1' })).toBeTruthy();
    // A row without a charge keeps its id as plain text.
    expect(screen.getByText('changed-2').closest('a')).toBeNull();
  });

  it('links nothing when the Accounter address is not set', async () => {
    await openLinkedDetails();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText('changed-1')).toBeTruthy();
  });
});

describe('TaskRow — value dates restated after the ledger', () => {
  it('lists them first, open, with what moved and a link to the charge', async () => {
    const restatedState = {
      status: 'done',
      inserted: 0,
      skipped: 2,
      changedTransactions: [
        {
          id: 'exec-1',
          chargeId: 'charge-9',
          changedFields: [{ field: 'value_date', oldValue: '2026-11-10', newValue: '2026-11-12' }],
          valueDateRestatement: {
            oldValueDate: '2026-11-10',
            newValueDate: '2026-11-12',
            ledgerBuilt: true,
            inLockedPeriod: false,
          },
        },
        { id: 'other-1', changedFields: [{ field: 'x', newValue: '1' }] },
      ],
    } as TaskState;
    render(
      <TaskRow
        sourceId="poalim-1"
        nickname="Poalim"
        state={restatedState}
        accounterWebUrl="https://www.accounter.tax"
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /details/i }));

    const group = screen.getByRole('button', { name: /value dates restated after the ledger \(1\)/i });
    expect(group.getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByText(
        'Value date moved from 2026-11-10 to 2026-11-12; the ledger was built with the old date.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'exec-1' }).getAttribute('href')).toBe(
      'https://www.accounter.tax/charges/charge-9',
    );
  });
});

describe('TaskRow — accounts not set up in Accounter', () => {
  const missingState = {
    status: 'error',
    error: '2 accounts are not set up in Accounter for this business.',
    details: 'Code: ACCOUNT_NOT_SET_UP',
    missingAccounts: [{
      businessId: 'biz-1',
      accounts: [
        {
          type: 'BANK_ACCOUNT',
          number: '12345',
          bankNumber: 10,
          branchNumber: 800,
          currencies: ['ILS'],
          suggestedName: 'Leumi 12345',
          reason: 'NOT_SET_UP',
        },
        {
          type: 'CREDIT_CARD',
          number: '1234',
          bankNumber: null,
          branchNumber: null,
          currencies: ['ILS', 'USD'],
          suggestedName: 'Leumi card 1234',
          reason: 'NOT_SET_UP',
        },
      ],
    }],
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

  it('points to Accounts for an account that belongs to another business', async () => {
    const onNavigateAccounts = vi.fn();
    render(
      <TaskRow
        sourceId="leumi-1"
        nickname="Leumi"
        state={missingState}
        onNavigateAccounts={onNavigateAccounts}
      />,
    );

    expect(screen.getByText(/belongs to another business/i)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Accounts' }));
    expect(onNavigateAccounts).toHaveBeenCalledOnce();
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

  it('sends an account set up with other bank details to correct them, not to create it', () => {
    const account = {
      type: 'BANK_ACCOUNT' as const,
      bankNumber: 12,
      branchNumber: 600,
      currencies: [],
    };
    render(
      <TaskRow
        sourceId="poalim-1"
        nickname="Poalim"
        state={
          {
            status: 'error',
            error: '2 accounts are set up in Accounter without matching bank details.',
            missingAccounts: [{
              businessId: 'biz-1',
              accounts: [
                {
                  ...account,
                  number: '111',
                  suggestedName: 'Account 111',
                  reason: 'NO_BANK_DETAILS',
                },
                {
                  ...account,
                  number: '222',
                  suggestedName: 'Account 222',
                  reason: 'BANK_BRANCH_MISMATCH',
                  setUpAs: [{ bankNumber: 12, branchNumber: 532 }],
                },
              ],
            }],
          } as TaskState
        }
        accounterWebUrl="http://localhost:3001"
      />,
    );

    expect(screen.queryByRole('link', { name: /create in accounter/i })).toBeNull();
    const links = screen.getAllByRole('link', { name: /open in accounter/i });
    expect(links.map(l => l.getAttribute('href'))).toEqual([
      'http://localhost:3001/businesses/biz-1?tab=accounts',
      'http://localhost:3001/businesses/biz-1?tab=accounts',
    ]);
    expect(screen.getByText(/without bank details: add its bank and branch/i)).toBeTruthy();
    expect(screen.getByText(/under bank-branch 12-532: correct its bank details/i)).toBeTruthy();
    expect(screen.queryByText(/the ledger needs one/i)).toBeNull();
  });

  it('shows the message of any error at once, and points to the console for the full one', () => {
    render(
      <TaskRow
        sourceId="poalim-1"
        nickname="Poalim"
        state={{ status: 'error', error: 'Could not sign in.', technical: 'Error: x\n  at y' }}
      />,
    );
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toContain('Could not sign in.');
    expect(alert).toContain('developer console');
    expect(alert).not.toContain('at y');
  });

  it('does not point to the console when there is nothing more there', () => {
    render(
      <TaskRow
        sourceId="poalim-1"
        nickname="Poalim"
        state={{ status: 'error', error: 'server down', details: 'Code: X' }}
      />,
    );
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toContain('Code: X');
    expect(alert).not.toContain('developer console');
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

describe('TaskRow — a source whose accounts go to several businesses', () => {
  const card = {
    type: 'CREDIT_CARD' as const,
    bankNumber: null,
    branchNumber: null,
    currencies: ['ILS'],
    reason: 'NOT_SET_UP' as const,
  };

  it('lists missing accounts under the business each belongs in', () => {
    render(
      <TaskRow
        sourceId="max-1"
        nickname="Max"
        accounterWebUrl="http://localhost:3001"
        state={{
          status: 'error',
          error: '2 accounts are not set up.',
          missingAccounts: [
            {
              businessId: 'acc-biz-1',
              businessName: 'Example Ltd',
              accounts: [{ ...card, number: '1111', suggestedName: 'Max card 1111' }],
            },
            {
              businessId: 'acc-biz-2',
              businessName: 'Private Ltd',
              accounts: [{ ...card, number: '2222', suggestedName: 'Max card 2222' }],
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('Not set up in Example Ltd')).toBeTruthy();
    expect(screen.getByText('Not set up in Private Ltd')).toBeTruthy();
    const links = screen.getAllByRole('link', { name: /create in accounter/i });
    expect(links.map(l => new URL(l.getAttribute('href')!).pathname)).toEqual([
      '/businesses/acc-biz-1',
      '/businesses/acc-biz-2',
    ]);
    // One set of instructions for all of them.
    expect(screen.getAllByText(/the ledger needs one/i)).toHaveLength(1);
  });

  it('says what each business got, only when there is more than one', () => {
    const example = { id: 'biz-1', name: 'Example Ltd', inserted: 3, skipped: 1 };
    const { rerender } = render(
      <TaskRow
        sourceId="max-1"
        nickname="Max"
        state={{ status: 'done', inserted: 3, skipped: 1, businesses: [example] }}
      />,
    );
    expect(screen.queryByText(/Example Ltd/)).toBeNull();

    rerender(
      <TaskRow
        sourceId="max-1"
        nickname="Max"
        state={{
          status: 'done',
          inserted: 5,
          skipped: 1,
          businesses: [example, { id: 'biz-2', name: 'Private Ltd', inserted: 2, skipped: 0 }],
        }}
      />,
    );
    expect(screen.getByText('Example Ltd: 3 new / 1 skipped')).toBeTruthy();
    expect(screen.getByText('Private Ltd: 2 new / 0 skipped')).toBeTruthy();
  });

  it('names the business whose restated data is reviewed', () => {
    render(
      <TaskRow
        sourceId="otsar-1"
        nickname="Otsar"
        state={{
          status: 'restatements-pending',
          restatementsBusiness: 'Private Ltd',
          pendingRestatements: [{ id: 'r1', changedFields: [{ field: 'name', newValue: 'B' }] }],
        }}
      />,
    );
    expect(screen.getByText('Private Ltd')).toBeTruthy();
  });
});

describe('TaskRow — paused for accounts', () => {
  const pausedState = {
    status: 'accounts-pending',
    pendingAccounts: [],
    missingAccounts: [{
      businessId: 'biz-1',
      accounts: [
        {
          type: 'CREDIT_CARD',
          number: '1111',
          bankNumber: null,
          branchNumber: null,
          currencies: ['ILS'],
          suggestedName: 'Leumi card 1111',
          reason: 'NOT_SET_UP',
        },
      ],
    }],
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
    expect(screen.queryByText(/no business chosen yet/i)).toBeNull();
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

describe('TaskRow — restated transactions to review', () => {
  const reviewState = {
    status: 'restatements-pending',
    pendingRestatements: [
      { id: 'r1', changedFields: [{ field: 'date', oldValue: '2026-01-02', newValue: '2026-01-01' }] },
      { id: 'r2', changedFields: [{ field: 'name', oldValue: 'SHOP', newValue: 'SHOP LTD' }] },
    ],
  } as TaskState;

  it('shows each change, set to update, and says skipped ones come back', () => {
    render(<TaskRow sourceId="otsar-1" nickname="Otsar" state={reviewState} />);

    expect(screen.getByText('Needs review')).toBeTruthy();
    expect(screen.getByText(/offered again on the next scrape/i)).toBeTruthy();
    expect(screen.getByText('SHOP LTD')).toBeTruthy();
    const updates = screen.getAllByRole('radio', { name: /update/i }) as HTMLInputElement[];
    expect(updates.map(r => r.checked)).toEqual([true, true]);
  });

  it('gives each open review its own radio groups, so two reviews never share one', async () => {
    // Two tasks can wait at once; the same restatement id would otherwise name one page-wide group.
    render(
      <>
        <TaskRow sourceId="otsar-1" nickname="Otsar" state={reviewState} />
        <TaskRow sourceId="otsar-2" nickname="Otsar 2" state={reviewState} />
      </>,
    );
    const radios = screen.getAllByRole('radio', { name: /update/i }) as HTMLInputElement[];
    expect(radios).toHaveLength(4);
    expect(new Set(radios.map(radio => radio.name)).size).toBe(4);

    // Skipping in one review leaves the other as it was.
    await userEvent.click(screen.getAllByRole('radio', { name: /skip/i })[0]!);
    const updates = screen.getAllByRole('radio', { name: /update/i }) as HTMLInputElement[];
    expect(updates.map(radio => radio.checked)).toEqual([false, true, true, true]);
  });

  it('applies only the changes left on update, once', async () => {
    const sent: string[][] = [];
    render(
      <TaskRow
        sourceId="otsar-1"
        nickname="Otsar"
        state={reviewState}
        onSubmitRestatements={ids => sent.push(ids)}
      />,
    );

    await userEvent.click(screen.getAllByRole('radio', { name: /skip/i })[0]!);
    await userEvent.click(screen.getByRole('button', { name: /apply \(1 to update\)/i }));
    expect(sent).toEqual([['r2']]);

    const applying = screen.getByRole('button', { name: /applying/i }) as HTMLButtonElement;
    expect(applying.disabled).toBe(true);
    expect((screen.getByRole('button', { name: /skip all/i }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('skips them all', async () => {
    const sent: string[][] = [];
    render(
      <TaskRow
        sourceId="otsar-1"
        nickname="Otsar"
        state={reviewState}
        onSubmitRestatements={ids => sent.push(ids)}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: /skip all/i }));
    expect(sent).toEqual([[]]);
  });
});

describe('TaskRow — account warnings', () => {
  const warnedState = {
    status: 'done',
    inserted: 0,
    skipped: 0,
    accountSteps: [
      {
        accountId: '600-100000',
        transferOrders: {
          phase: 'done',
          inserted: 3,
          skipped: 0,
          warning: 'saved beneficiaries could not be read for account 600-100000',
        },
      },
      { accountId: '600-200000', transferOrders: { phase: 'done', inserted: 0, skipped: 0 } },
    ],
  } as TaskState;

  // The accounts table collapses once the run is done, so the warnings stay outside it
  it('spells out each warning, not only in a tooltip, with the accounts table collapsed', () => {
    render(<TaskRow sourceId="poalim-1" nickname="Poalim" state={warnedState} />);
    expect(screen.getByRole('button', { name: /accounts \(2\)/i }).textContent).toContain('▸');
    expect(
      screen.getByText(
        '⚠ 600-100000 · Transfers: saved beneficiaries could not be read for account 600-100000',
      ),
    ).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('TaskRow — rewritten price histories to review', () => {
  // Invented keys and prices.
  const priceState = {
    status: 'restatements-pending',
    restatementsKind: 'security-prices',
    pendingRestatements: [
      {
        id: '99000001',
        title: 'Security 99000001',
        note: '1 date up to 2026-11-18, new ÷ stored ≈ 0.5 (looks like a 2-for-1 split)',
        changedFields: [{ field: '2026-11-18', oldValue: '40', newValue: '20' }],
      },
    ],
  } as TaskState;

  it('names the security, its ratio and the changed dates, and sends its key', async () => {
    const sent: string[][] = [];
    render(
      <TaskRow
        sourceId="poalim-1"
        nickname="Poalim"
        state={priceState}
        onSubmitRestatements={ids => sent.push(ids)}
      />,
    );

    expect(screen.getByText(/rewrote the price history of a security/i)).toBeTruthy();
    expect(screen.getByText('Security 99000001')).toBeTruthy();
    expect(screen.getByText(/looks like a 2-for-1 split/)).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Stored' })).toBeTruthy();
    expect(screen.getByText('2026-11-18')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /apply \(1 to update\)/i }));
    expect(sent).toEqual([['99000001']]);
  });
});

describe('TaskRow — source step warnings', () => {
  it('lists the warnings of a source step next to the account ones, in a Steps table', async () => {
    const stepState = {
      status: 'done',
      inserted: 0,
      skipped: 0,
      accountSteps: [
        {
          accountId: '600-100000',
          securityBalances: { phase: 'done', inserted: 0, skipped: 0, warning: 'NOT uploaded' },
        },
      ],
      monthSteps: [{ month: 'security prices', phase: 'uploaded', inserted: 4, skipped: 1 }],
      stepWarnings: [
        { step: 'security prices', message: '1 date came back with two different closes' },
      ],
    } as TaskState;
    render(<TaskRow sourceId="poalim-1" nickname="Poalim" state={stepState} />);

    expect(screen.getByRole('button', { name: /steps \(1\)/i })).toBeTruthy();
    expect(screen.getByText('⚠ 600-100000 · Holdings: NOT uploaded')).toBeTruthy();
    expect(
      screen.getByText('⚠ security prices: 1 date came back with two different closes'),
    ).toBeTruthy();

    // The price steps are steps counted in prices, not months of transactions.
    await userEvent.click(screen.getByRole('button', { name: /steps \(1\)/i }));
    const headings = screen.getAllByRole('columnheader').map(th => th.textContent);
    expect(headings).toEqual(expect.arrayContaining(['Step', 'Prices']));
    expect(headings).not.toContain('Month');
    expect(headings).not.toContain('Transactions');
  });
});
