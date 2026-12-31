// @vitest-environment happy-dom

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultAccount } from '../lib/api.js';
import type { SourceConfig } from '../lib/source-types.js';
import { Sources } from '../screens/sources.js';
import { EXAMPLE, fakeApi, PRIVATE, Refusal } from './helpers/fake-api.js';
import { renderInVault } from './helpers/vault-ctx.js';

const POALIM: SourceConfig = { id: 'src-a', type: 'poalim', userCode: 'AB12', password: 'p' };
const MAX: SourceConfig = { id: 'src-b', type: 'max', username: 'someone', password: 'p' };

const PENDING: VaultAccount = {
  id: 'acc-1',
  sourceId: 'src-a',
  sourceType: 'poalim',
  accountNumber: '600-100001',
  branchNumber: '600',
  status: 'pending',
};
const ACCEPTED: VaultAccount = {
  id: 'acc-2',
  sourceId: 'src-a',
  sourceType: 'poalim',
  accountNumber: '100002',
  branchNumber: '600',
  status: 'accepted',
  businessId: 'biz-1',
};
const IGNORED: VaultAccount = {
  id: 'acc-3',
  sourceId: 'src-b',
  sourceType: 'max',
  accountNumber: '3333',
  status: 'ignored',
};

const vaultWith = (...accounts: VaultAccount[]) => ({
  sources: [POALIM, MAX],
  businesses: [EXAMPLE, PRIVATE],
  accounts,
});

const destinationOf = (account: string) =>
  screen.findByRole('combobox', { name: `Where ${account} goes` });

async function choose(account: string, destination: string) {
  await userEvent.click(await destinationOf(account));
  await userEvent.click(await screen.findByRole('option', { name: destination }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Sources — where each account goes', () => {
  it('lists the accounts of each login, with where they go', async () => {
    fakeApi(vaultWith(PENDING, ACCEPTED, IGNORED));
    renderInVault(<Sources />);
    expect((await destinationOf('600-100001')).textContent).toBe('Choose where it goes');
    // An old vault keeps the branch apart from the number.
    expect((await destinationOf('600-100002')).textContent).toBe('Example Ltd');
    expect((await destinationOf('Card 3333')).textContent).toBe('Don’t scrape it');

    const poalim = within(screen.getByRole('group', { name: 'Bank Hapoalim' }));
    expect(poalim.getAllByRole('listitem')).toHaveLength(2);
    expect(poalim.getAllByText('To decide')).toHaveLength(1);
  });

  it('saves the business an account goes to, or that it is not scraped', async () => {
    const { writes } = fakeApi(vaultWith(PENDING, ACCEPTED));
    renderInVault(<Sources />);
    await choose('600-100001', 'Private Ltd');
    await waitFor(async () =>
      expect((await destinationOf('600-100001')).textContent).toBe('Private Ltd'),
    );
    await choose('600-100002', 'Don’t scrape it');
    expect(writes).toEqual([
      {
        request: 'PUT /api/vault/accounts/acc-1',
        body: { status: 'accepted', businessId: 'biz-2' },
      },
      { request: 'PUT /api/vault/accounts/acc-2', body: { status: 'ignored' } },
    ]);
  });

  it('can be chosen with the keyboard, which stays on the account', async () => {
    const { writes } = fakeApi(vaultWith(PENDING));
    renderInVault(<Sources />);
    const select = await destinationOf('600-100001');
    select.focus();
    await userEvent.keyboard('{Enter}');
    await screen.findByRole('option', { name: 'Private Ltd' });
    await userEvent.keyboard('{ArrowDown}{Enter}');

    await waitFor(() => expect(writes).toHaveLength(1));
    await waitFor(() => expect(select.textContent).toBe('Private Ltd'));
    expect(document.activeElement).toBe(select);
  });

  it('goes back to what is stored when it could not be saved, and says why', async () => {
    const reason = 'That business is no longer in the vault.';
    fakeApi(vaultWith(ACCEPTED), {
      'PUT /api/vault/accounts/acc-2': () => new Refusal(400, reason),
    });
    renderInVault(<Sources />);
    await choose('600-100002', 'Private Ltd');
    expect(await screen.findByText(reason)).toBeTruthy();
    expect((await destinationOf('600-100002')).textContent).toBe('Example Ltd');
  });

  it('asks again about an account whose business is no longer in the vault', async () => {
    fakeApi(vaultWith({ ...ACCEPTED, businessId: 'removed' }));
    renderInVault(<Sources />);
    expect((await destinationOf('600-100002')).textContent).toBe('Choose where it goes');
    expect(screen.getByText('One account waits for you to choose where it goes')).toBeTruthy();
  });

  it('can show only the accounts that wait for a decision', async () => {
    fakeApi(vaultWith(PENDING, ACCEPTED, IGNORED));
    renderInVault(<Sources />);
    await userEvent.click(await screen.findByRole('button', { name: 'Show only these' }));
    expect(screen.getAllByRole('combobox')).toHaveLength(1);

    // Deciding the last one brings the whole list back, rather than an empty page.
    await choose('600-100001', 'Example Ltd');
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(3));
  });

  it('sends the user to add a business first when there is none', async () => {
    fakeApi({ ...vaultWith(PENDING), businesses: [] });
    renderInVault(<Sources />);
    const link = await screen.findByRole('link', { name: 'Add a business' });
    expect(link.getAttribute('href')).toBe('#/businesses');
    // Not scraping it needs no business.
    await userEvent.click(await destinationOf('600-100001'));
    const options = await screen.findAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual(['Don’t scrape it']);
  });

  it('removes an account from the list', async () => {
    fakeApi(vaultWith(PENDING, ACCEPTED));
    renderInVault(<Sources />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove 600-100002 from the list' }),
    );
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(1));
    expect(await screen.findByText('600-100002 was removed from the list')).toBeTruthy();
  });

  it('marks what the vault file does not have yet', async () => {
    fakeApi(vaultWith(PENDING, ACCEPTED));
    renderInVault(<Sources />, {
      changes: {
        dirty: true,
        neverSaved: false,
        items: [
          { section: 'sources', kind: 'edited', id: 'src-a', label: 'x' },
          { section: 'accounts', kind: 'added', id: 'acc-1', label: 'x' },
        ],
      },
    });
    expect(await screen.findByText('Edited, not saved')).toBeTruthy();
    expect(screen.getByText('New, not saved')).toBeTruthy();
  });
});
