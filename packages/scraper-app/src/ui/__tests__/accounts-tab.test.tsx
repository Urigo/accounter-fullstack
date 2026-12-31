// @vitest-environment happy-dom

import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BusinessSummary } from '../../shared/types.js';
import type { VaultAccount } from '../lib/api.js';
import { AccountsTab } from '../screens/config/accounts-tab.js';

const BUSINESSES: BusinessSummary[] = [
  { id: 'biz-1', name: 'Example Ltd', keyHint: 'aaaa' },
  { id: 'biz-2', name: 'Private Ltd', keyHint: 'bbbb' },
];

const PENDING: VaultAccount = {
  id: 'acc-1',
  sourceId: 'src-a',
  sourceType: 'poalim',
  accountNumber: '123456',
  branchNumber: '700',
  status: 'pending',
};
const ACCEPTED: VaultAccount = {
  id: 'acc-2',
  sourceId: 'src-a',
  sourceType: 'poalim',
  accountNumber: '789012',
  status: 'accepted',
  businessId: 'biz-1',
};
const IGNORED: VaultAccount = {
  id: 'acc-3',
  sourceId: 'src-b',
  sourceType: 'max',
  accountNumber: '333333',
  status: 'ignored',
};

function mockFetch(initial: VaultAccount[], businesses = BUSINESSES) {
  let accounts = [...initial];
  const decisions: unknown[] = [];
  const answer = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === '/api/vault/businesses') return answer(businesses);
      const id = /\/api\/vault\/accounts\/(.+)/.exec(url)?.[1];
      if (id && options?.method === 'PUT') {
        const decision = JSON.parse(options.body as string) as Partial<VaultAccount>;
        decisions.push({ id, ...decision });
        accounts = accounts.map(a => {
          const { businessId: _previous, ...rest } = a;
          return a.id === id ? { ...rest, ...decision } : a;
        });
      }
      if (id && options?.method === 'DELETE') accounts = accounts.filter(a => a.id !== id);
      return answer(accounts);
    }),
  );
  return decisions;
}

const destinationOf = (label: string) =>
  screen.findByRole<HTMLSelectElement>('combobox', { name: `Where ${label} goes` });
const chosen = (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AccountsTab', () => {
  it('says how accounts get here when there are none', async () => {
    mockFetch([]);
    render(<AccountsTab />);
    expect(await screen.findByText(/no accounts discovered yet/i)).toBeTruthy();
  });

  it('shows where each account goes', async () => {
    mockFetch([PENDING, ACCEPTED, IGNORED]);
    render(<AccountsTab />);

    expect(chosen(await destinationOf('123456 / branch 700'))).toBe('Choose where it goes…');
    expect(chosen(await destinationOf('789012'))).toBe('Example Ltd');
    expect(chosen(await destinationOf('333333'))).toBe('Ignore it');
  });

  it('sends the business an account goes to, or that it is ignored', async () => {
    const decisions = mockFetch([PENDING, ACCEPTED]);
    render(<AccountsTab />);

    await userEvent.selectOptions(await destinationOf('123456 / branch 700'), 'Private Ltd');
    await waitFor(async () =>
      expect(chosen(await destinationOf('123456 / branch 700'))).toBe('Private Ltd'),
    );
    await userEvent.selectOptions(await destinationOf('789012'), 'Ignore it');

    expect(decisions).toEqual([
      { id: 'acc-1', status: 'accepted', businessId: 'biz-2' },
      { id: 'acc-2', status: 'ignored' },
    ]);
  });

  it('asks again about an accepted account whose business is no longer in the vault', async () => {
    mockFetch([{ ...ACCEPTED, businessId: 'removed' }]);
    render(<AccountsTab />);

    expect(chosen(await destinationOf('789012'))).toBe('Choose where it goes…');
    expect(screen.getByRole('button', { name: 'Show 1 to decide' })).toBeTruthy();
  });

  it('can show only the accounts that wait for a decision', async () => {
    mockFetch([PENDING, ACCEPTED, IGNORED]);
    render(<AccountsTab />);

    await userEvent.click(await screen.findByRole('button', { name: 'Show 1 to decide' }));
    expect(screen.getAllByRole('combobox')).toHaveLength(1);

    // Deciding the last one brings the whole list back, rather than an empty page.
    await userEvent.selectOptions(await destinationOf('123456 / branch 700'), 'Example Ltd');
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(3));
  });

  it('sends the user to add a business first when there is none', async () => {
    mockFetch([PENDING], []);
    const onNavigateBusinesses = vi.fn();
    render(<AccountsTab onNavigateBusinesses={onNavigateBusinesses} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Add a business' }));
    expect(onNavigateBusinesses).toHaveBeenCalled();
    // Ignoring needs no business.
    const options = within(await destinationOf('123456 / branch 700')).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(['Choose where it goes…', 'Ignore it']);
  });

  it('groups the accounts by the login they came from', async () => {
    mockFetch([PENDING, ACCEPTED, { ...IGNORED, nickname: 'Office: cards' }]);
    render(<AccountsTab />);

    expect(await screen.findByRole('heading', { name: 'Bank Hapoalim (src-a)' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Max (Office: cards)' })).toBeTruthy();
  });

  it('deletes an account', async () => {
    mockFetch([PENDING, ACCEPTED]);
    render(<AccountsTab />);

    await userEvent.click(await screen.findByRole('button', { name: 'Delete 789012' }));
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(1));
  });
});
