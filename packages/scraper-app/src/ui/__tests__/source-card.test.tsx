// @vitest-environment happy-dom

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MissingAccount } from '../../shared/ws-protocol.js';
import { SourceCard, type SourceCardProps } from '../components/run/source-card.js';
import type { VaultAccount } from '../lib/api.js';
import type { SourceConfig } from '../lib/source-types.js';
import type { TaskState } from '../lib/ws.js';
import { EXAMPLE, fakeApi, PRIVATE, SETTINGS, type FakeVault } from './helpers/fake-api.js';
import { renderInVault } from './helpers/vault-ctx.js';

const POALIM: SourceConfig = { id: 'src-1', type: 'poalim', userCode: 'AB12', password: 'p' };
const WEB_ADDRESS = 'http://localhost:3001';

const account = (number: string, decision: Partial<VaultAccount>): VaultAccount => ({
  id: `record-${number}`,
  sourceId: 'src-1',
  sourceType: 'poalim',
  accountNumber: number,
  status: 'pending',
  ...decision,
});

function renderCard(
  state: TaskState | undefined,
  props: Partial<SourceCardProps> = {},
  vault: Partial<FakeVault> = {},
) {
  const api = fakeApi({
    sources: [POALIM],
    businesses: [EXAMPLE, PRIVATE],
    settings: { ...SETTINGS, accounterWebUrl: WEB_ADDRESS },
    ...vault,
  });
  const send = vi.fn();
  const card = (current: TaskState | undefined) => (
    <SourceCard
      id="src-1"
      name="Office account"
      detail={null}
      source={POALIM}
      accounts={vault.accounts ?? []}
      state={current}
      lastRun={undefined}
      selected
      locked={false}
      onSelect={() => {}}
      onRunAgain={() => {}}
      send={send}
      onEnterCode={() => {}}
      {...props}
    />
  );
  const view = renderInVault(card(state));
  return { ...api, send, update: (next: TaskState) => view.rerender(card(next)) };
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const region = (name: string) => within(screen.getByRole('region', { name }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SourceCard — before a run', () => {
  it('says which business its accounts go to, and which still have none', async () => {
    renderCard(
      undefined,
      {},
      {
        accounts: [
          account('600-100001', { status: 'accepted', businessId: 'biz-1' }),
          account('600-100002', { status: 'accepted', businessId: 'biz-1' }),
          account('600-100003', { status: 'accepted', businessId: 'biz-2' }),
          account('600-100004', { status: 'ignored' }),
          account('600-100005', { status: 'pending' }),
          // Its business was removed from the vault.
          account('600-100006', { status: 'accepted', businessId: 'gone' }),
        ],
      },
    );
    await waitFor(() =>
      expect(screen.getByRole('group').textContent).toMatch(
        /2 accountsExample Ltd1 accountPrivate Ltd2 to decide1 not scraped/,
      ),
    );
    expect(screen.getByRole('link', { name: '2 to decide' }).getAttribute('href')).toBe(
      '#/sources',
    );
  });

  it('says that the accounts of a new source are found by running it', async () => {
    renderCard(undefined);
    expect(await screen.findByText('Its accounts are listed once it runs')).toBeTruthy();
  });
});

describe('SourceCard — what a run brought', () => {
  const coffee = {
    id: 'new-1',
    description: 'Coffee',
    date: '2026-10-01',
    amount: '-1234.5',
    account: '100001',
    chargeId: 'charge-1',
  };
  const DONE: TaskState = {
    status: 'done',
    inserted: 2,
    skipped: 0,
    insertedTransactions: [coffee, { id: 'new-2', description: 'Tea', chargeId: null }],
    changedTransactions: [
      {
        id: 'row-aaaa0001',
        chargeId: 'charge-2',
        changedFields: [{ field: 'description', oldValue: 'A', newValue: 'B' }],
      },
      {
        id: 'row-aaaa0002',
        changedFields: [{ field: 'description', oldValue: 'C', newValue: null }],
      },
    ],
  };

  it('lists the new transactions, and folds the changed ones by what changed', async () => {
    renderCard(DONE);
    const row = within(region('New transactions').getByRole('row', { name: /Coffee/ }));
    const cells = row.getAllByRole('cell').map(cell => cell.textContent);
    expect(cells.slice(0, 4)).toEqual(['1 Oct 2026', 'Coffee', '100001', '-1,234.50']);

    const changed = region('Changed by the bank');
    expect(changed.queryByText('aaaa0001')).toBeNull();
    await userEvent.click(changed.getByRole('button', { name: /^Description/ }));
    expect(changed.getByText('aaaa0001')).toBeTruthy();
    expect(changed.getByText('B')).toBeTruthy();
    expect(changed.getByText('nothing')).toBeTruthy();
    await userEvent.click(changed.getByRole('button', { name: /^Description/ }));
    expect(changed.queryByText('aaaa0001')).toBeNull();
  });

  it('links each row to its charge in Accounter, in a new tab', async () => {
    renderCard(DONE);
    await userEvent.click(button(/^Description/));
    const links = await screen.findAllByRole('link', { name: 'Charge' });
    // The rows that are in no charge have no link.
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      `${WEB_ADDRESS}/charges/charge-1`,
      `${WEB_ADDRESS}/charges/charge-2`,
    ]);
    expect(links.every(link => link.getAttribute('target') === '_blank')).toBe(true);
  });

  it('links nothing when Accounter’s web address is not set', async () => {
    renderCard(
      { ...DONE, accountSteps: [{ accountId: '600-100001' }] },
      {},
      {
        settings: SETTINGS,
        accounts: [account('600-100001', { status: 'accepted', businessId: 'biz-2' })],
      },
    );
    // The settings are read together with the businesses, so they are there once one shows.
    await userEvent.click(button('Steps'));
    expect(await screen.findByText('Private Ltd')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps what is no transaction apart, and out of the count', async () => {
    renderCard({
      status: 'done',
      inserted: 3,
      skipped: 0,
      insertedTransactions: [
        coffee,
        { id: 'new-2', description: 'TOTAL FOR DATE', amount: '1234.5' },
        { id: 'new-3', description: 'SOME FUND', txnType: 'securitiesInfo' },
      ],
    });
    expect(screen.getByText('1 new')).toBeTruthy();
    const rows = region('New transactions');
    expect(rows.queryByText('SOME FUND')).toBeNull();
    expect(
      rows.getByText(/1 total line from the card company and 1 security\./).textContent,
    ).toContain('Also stored, but not as transactions');

    await userEvent.click(rows.getByRole('button', { name: 'Show' }));
    const others = within(rows.getByRole('table', { name: 'Not transactions' }));
    expect(others.getByText('TOTAL FOR DATE')).toBeTruthy();
    expect(others.getByText('SOME FUND')).toBeTruthy();
  });

  it('shows the first rows of a long list, and the rest on request', async () => {
    renderCard({
      status: 'done',
      inserted: 15,
      skipped: 0,
      insertedTransactions: Array.from({ length: 15 }, (_, i) => ({ id: `new-${i}` })),
    });
    const rows = () => region('New transactions').getAllByRole('row').length - 1;
    expect(rows()).toBe(10);
    await userEvent.click(button('Show all 15'));
    expect(rows()).toBe(15);
  });

  it('puts a value date that reaches a built ledger first, with what moved', async () => {
    renderCard({
      status: 'done',
      inserted: 0,
      skipped: 2,
      changedTransactions: [
        { id: 'row-other', changedFields: [{ field: 'memo', newValue: '1' }] },
        {
          id: 'row-exec',
          chargeId: 'charge-9',
          changedFields: [{ field: 'value_date', oldValue: '2026-11-10', newValue: '2026-11-12' }],
          valueDateRestatement: {
            oldValueDate: '2026-11-10',
            newValueDate: '2026-11-12',
            ledgerBuilt: true,
            inLockedPeriod: false,
          },
        },
      ],
    });
    const attention = region('Value dates restated after the ledger');
    expect(attention.getByText('A value date changed after its ledger was made')).toBeTruthy();
    expect(attention.getByRole('listitem').textContent).toContain(
      'Value date moved from 10 Nov 2026 to 12 Nov 2026; the ledger was built with the old date.',
    );
    expect((await attention.findByRole('link')).getAttribute('href')).toBe(
      `${WEB_ADDRESS}/charges/charge-9`,
    );
  });

  it('names the businesses only when its accounts go to more than one', () => {
    const example = { id: 'biz-1', name: 'Example Ltd', inserted: 3, skipped: 1 };
    const { update } = renderCard({
      status: 'done',
      inserted: 3,
      skipped: 1,
      businesses: [example],
      insertedTransactions: [{ ...coffee, businessId: 'biz-1' }],
    });
    expect(screen.getByText('3 new')).toBeTruthy();
    expect(screen.queryByText(/Example Ltd/)).toBeNull();

    update({
      status: 'done',
      inserted: 5,
      skipped: 1,
      businesses: [example, { id: 'biz-2', name: 'Private Ltd', inserted: 2, skipped: 0 }],
      insertedTransactions: [{ ...coffee, businessId: 'biz-2' }],
    });
    expect(screen.getByRole('group').textContent).toContain(
      '5 new: 3 in Example Ltd and 2 in Private Ltd',
    );
    expect(screen.getByRole('columnheader', { name: 'Business' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'Private Ltd' })).toBeTruthy();
  });

  it('stays folded when it brought nothing', async () => {
    renderCard({
      status: 'done',
      inserted: 0,
      skipped: 8,
      accountSteps: [{ accountId: '600-100001', ils: { phase: 'done', inserted: 0, skipped: 8 } }],
    });
    expect(screen.getByText('Nothing new')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Steps' })).toBeNull();
    await userEvent.click(button('Show details of Office account'));
    expect(button('Steps')).toBeTruthy();
  });
});

describe('SourceCard — steps', () => {
  it('shows every step of an account from the start, and how far each got', () => {
    renderCard({
      status: 'running',
      accountSteps: [
        {
          accountId: '600-100001',
          vaultStatus: 'accepted',
          ils: { phase: 'done', inserted: 3, skipped: 0 },
          foreign: { phase: 'uploading', count: 12 },
        },
        { accountId: '600-100002', vaultStatus: 'ignored' },
      ],
    });
    const steps = within(screen.getByRole('list', { name: 'Steps of account 600-100001' }));
    expect(steps.getAllByRole('listitem').map(step => step.textContent)).toEqual([
      'Shekel: done3 new',
      'Foreign: in progressUploading 12',
      'SWIFT: waiting',
      'Transfers: waiting',
    ]);
    expect(screen.getByText('Not scraped, as you chose: 600-100002')).toBeTruthy();
  });

  it('tells a month that uploaded in full from one with a warning', () => {
    renderCard({
      status: 'running',
      monthSteps: [
        { month: '2026-11', phase: 'uploaded', inserted: 2, skipped: 0 },
        { month: '2026-12', phase: 'uploaded', inserted: 3, skipped: 0 },
      ],
      stepWarnings: [{ step: '2026-12', message: 'a card was NOT uploaded' }],
    });
    const months = within(screen.getByRole('list', { name: 'Months' }));
    expect(months.getAllByRole('listitem').map(step => step.textContent)).toEqual([
      'Nov 2026: done2 new',
      'Dec 2026: done, with a warning3 new',
    ]);
  });

  it('says where each account goes', async () => {
    renderCard(
      { status: 'running', accountSteps: [{ accountId: '600-100001', vaultStatus: 'accepted' }] },
      {},
      { accounts: [account('600-100001', { status: 'accepted', businessId: 'biz-2' })] },
    );
    expect(await screen.findByText('Private Ltd')).toBeTruthy();
  });
});

describe('SourceCard — warnings', () => {
  it('spells out each one, of an account and of the source, with the steps folded', () => {
    renderCard({
      status: 'done',
      inserted: 0,
      skipped: 0,
      accountSteps: [
        {
          accountId: '600-100001',
          securityBalances: { phase: 'done', inserted: 0, skipped: 0, warning: 'NOT uploaded' },
        },
        { accountId: '600-100002', ils: { phase: 'done', inserted: 0, skipped: 0 } },
      ],
      monthSteps: [{ month: 'security prices', phase: 'uploaded', inserted: 4, skipped: 1 }],
      stepWarnings: [{ step: 'security prices', message: 'one date had two different closes' }],
    });
    const warnings = region('Warnings');
    expect(warnings.getByText('2 warnings')).toBeTruthy();
    expect(warnings.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      '600-100001 · Holdings: NOT uploaded',
      'Security prices: one date had two different closes',
    ]);
    expect(screen.queryByRole('list', { name: /Steps of/ })).toBeNull();
  });
});

describe('SourceCard — accounts not set up in Accounter', () => {
  const bank: MissingAccount = {
    type: 'BANK_ACCOUNT',
    number: '100001',
    bankNumber: 12,
    branchNumber: 600,
    currencies: ['ILS'],
    suggestedName: 'Account 100001',
    reason: 'NOT_SET_UP',
  };
  const card: MissingAccount = {
    type: 'CREDIT_CARD',
    number: '1111',
    bankNumber: null,
    branchNumber: null,
    currencies: ['ILS', 'USD'],
    suggestedName: 'Card 1111',
    reason: 'NOT_SET_UP',
  };
  const failed = (accounts: MissingAccount[]): TaskState => ({
    status: 'error',
    error: 'Some accounts are not set up.',
    missingAccounts: [{ businessId: 'acc-biz-1', businessName: 'Example Ltd', accounts }],
  });

  it('lists each with a link that creates it there', async () => {
    renderCard(failed([bank, card]));
    const links = await screen.findAllByRole('link', { name: 'Create in Accounter' });
    expect(links[1]!.getAttribute('href')).toBe(
      `${WEB_ADDRESS}/businesses/acc-biz-1?tab=accounts&newAccount=1&type=CREDIT_CARD&number=1111&name=Card+1111&currencies=ILS%2CUSD`,
    );
    expect(links[1]!.getAttribute('target')).toBe('_blank');
    expect(links[1]!.getAttribute('rel')).toBe('noopener noreferrer');

    const panel = region('Accounts not set up in Accounter');
    expect(panel.getByText('Bank account 100001, bank 12, branch 600')).toBeTruthy();
    expect(panel.getByText('Card ending 1111')).toBeTruthy();
    expect(panel.getByText(/the ledger needs one/)).toBeTruthy();
    // An account of another business is not one to create here.
    expect(panel.getByRole('link', { name: 'Sources' })).toBeTruthy();
    expect(panel.queryByRole('link', { name: 'Settings' })).toBeNull();
    expect(panel.getByText('Then run this source again.')).toBeTruthy();
  });

  it('points to Settings when Accounter’s web address is not set', async () => {
    renderCard(failed([bank]), {}, { settings: SETTINGS });
    expect(await screen.findByRole('link', { name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Create in Accounter' })).toBeNull();
  });

  it('sends one that is there with other bank details to correct them, not to create it', async () => {
    renderCard(
      failed([
        { ...bank, reason: 'NO_BANK_DETAILS' },
        {
          ...bank,
          number: '100002',
          reason: 'BANK_BRANCH_MISMATCH',
          setUpAs: [{ bankNumber: 12, branchNumber: 601 }],
        },
      ]),
    );
    const links = await screen.findAllByRole('link', { name: 'Open in Accounter' });
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      `${WEB_ADDRESS}/businesses/acc-biz-1?tab=accounts`,
      `${WEB_ADDRESS}/businesses/acc-biz-1?tab=accounts`,
    ]);
    expect(screen.queryByRole('link', { name: 'Create in Accounter' })).toBeNull();
    expect(screen.getByText('To fix in Example Ltd')).toBeTruthy();
    expect(screen.getByText(/without bank details: add its bank and branch/)).toBeTruthy();
    expect(screen.getByText(/under bank-branch 12-601: correct its bank details/)).toBeTruthy();
    expect(screen.queryByText(/the ledger needs one/)).toBeNull();
  });

  it('lists them under the business each belongs in', async () => {
    renderCard({
      status: 'error',
      error: 'Some accounts are not set up.',
      missingAccounts: [
        { businessId: 'acc-biz-1', businessName: 'Example Ltd', accounts: [bank] },
        { businessId: 'acc-biz-2', businessName: 'Private Ltd', accounts: [card] },
      ],
    });
    const links = await screen.findAllByRole('link', { name: 'Create in Accounter' });
    expect(links.map(link => new URL(link.getAttribute('href')!).pathname)).toEqual([
      '/businesses/acc-biz-1',
      '/businesses/acc-biz-2',
    ]);
    expect(screen.getByText('Not set up in Example Ltd')).toBeTruthy();
    expect(screen.getByText('Not set up in Private Ltd')).toBeTruthy();
    // One set of instructions for all of them.
    expect(screen.getAllByText(/the ledger needs one/)).toHaveLength(1);
  });

  it('shows no panel for any other error, nor a console hint when there is nothing there', () => {
    renderCard({ status: 'error', error: 'server down', details: 'Code: X' });
    const alert = screen.getByRole('alert').textContent;
    expect(alert).toContain('Code: X');
    expect(alert).not.toContain('developer console');
    expect(screen.queryByRole('region', { name: 'Accounts not set up in Accounter' })).toBeNull();
  });
});

describe('SourceCard — paused for accounts', () => {
  const PAUSED: TaskState = { status: 'accounts-pending', pendingAccounts: ['600-100001'] };

  it('asks where a new account goes, right there', async () => {
    const { writes } = renderCard(PAUSED, {}, { accounts: [account('600-100001', {})] });
    await userEvent.click(
      await screen.findByRole('combobox', { name: 'Where 600-100001 goes' }),
    );
    await userEvent.click(await screen.findByRole('option', { name: 'Private Ltd' }));
    expect(writes).toEqual([
      {
        request: 'PUT /api/vault/accounts/record-600-100001',
        body: { status: 'accepted', businessId: 'biz-2' },
      },
    ]);
  });

  it('checks once at a time, until the server answers', async () => {
    const { send, update } = renderCard(PAUSED);
    await userEvent.click(button('Check again'));
    expect(button('Checking…').disabled).toBe(true);
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: 'accounts-recheck',
      sourceId: 'src-1',
    });

    // The server answers with the same account still undecided.
    update({ ...PAUSED });
    expect(button('Check again').disabled).toBe(false);
  });
});

describe('SourceCard — a review of what the bank restated', () => {
  const REVIEW: TaskState = {
    status: 'restatements-pending',
    pendingRestatements: [
      {
        id: 'row-0000aa01',
        changedFields: [{ field: 'date', oldValue: '2026-01-02', newValue: '2026-01-01' }],
      },
      {
        id: 'row-0000aa02',
        title: 'Payment to a shop',
        changedFields: [{ field: 'name', oldValue: 'SHOP', newValue: 'SHOP LTD' }],
      },
    ],
  };
  const submitted = (updateIds: string[]) => ({
    type: 'restatements-submit',
    sourceId: 'src-1',
    updateIds,
  });

  it('updates all but what is unticked, once', async () => {
    const { send } = renderCard(REVIEW);
    const review = region('Restated transactions');
    expect(review.getByText(/the next run offers it again/)).toBeTruthy();
    expect(review.getByText('SHOP LTD')).toBeTruthy();
    expect(review.getByRole('checkbox', { name: 'Update Payment to a shop' })).toBeTruthy();

    await userEvent.click(review.getByRole('checkbox', { name: 'Update Transaction 0000aa01' }));
    await userEvent.click(button('Update 1 of 2'));
    expect(send).toHaveBeenCalledExactlyOnceWith(submitted(['row-0000aa02']));
    expect(button('Applying…').disabled).toBe(true);
    expect(button('Skip all').disabled).toBe(true);
  });

  it('skips them all', async () => {
    const { send } = renderCard(REVIEW);
    await userEvent.click(button('Skip all'));
    expect(send).toHaveBeenCalledExactlyOnceWith(submitted([]));
  });

  it('starts afresh for the next business, and names whose data it is', async () => {
    const { update } = renderCard({ ...REVIEW, restatementsBusiness: 'Example Ltd' });
    expect(screen.getByText('Example Ltd')).toBeTruthy();
    await userEvent.click(button('Skip all'));

    update({ ...REVIEW, restatementsBusiness: 'Private Ltd' });
    expect(screen.getByText('Private Ltd')).toBeTruthy();
    expect(button('Update 2 of 2').disabled).toBe(false);
  });

  it('names the security of a rewritten price history, its ratio and its dates', async () => {
    // Invented keys and prices.
    const { send } = renderCard({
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
    });
    const review = region('Rewritten price histories');
    expect(review.getByRole('checkbox', { name: 'Update Security 99000001' })).toBeTruthy();
    expect(review.getByText(/looks like a 2-for-1 split/)).toBeTruthy();
    expect(review.getByText('18 Nov 2026')).toBeTruthy();
    await userEvent.click(button('Update 1 of 1'));
    expect(send).toHaveBeenCalledExactlyOnceWith(submitted(['99000001']));
  });
});
