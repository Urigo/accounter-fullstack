// @vitest-environment happy-dom

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SourceConfig } from '../lib/source-types.js';
import { Sources } from '../screens/sources.js';
import { fakeApi, Refusal } from './helpers/fake-api.js';
import { renderInVault } from './helpers/vault-ctx.js';

const MAX: SourceConfig = {
  id: 'src-1',
  type: 'max',
  username: 'someone',
  password: 'old-password',
  nickname: 'Office cards',
};
const POALIM: SourceConfig = {
  id: 'src-2',
  type: 'poalim',
  userCode: 'AB12',
  password: 'p',
  // An option this form doesn't know, from an older vault.
  options: { fetchSecurities: true, ignoredBranchNumbers: ['700'] },
};

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
const dialogClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

async function openAddForm(bank: string) {
  await userEvent.click(await screen.findByRole('button', { name: 'Add a source' }));
  await userEvent.click(button(bank));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Sources — the logins', () => {
  it('offers to add the first one when there is none', async () => {
    fakeApi();
    renderInVault(<Sources />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add your first source' }));
    expect(screen.getByRole('dialog', { name: 'Add a source' })).toBeTruthy();
  });

  it('lists each by its nickname or its bank, with its login', async () => {
    fakeApi({ sources: [MAX, POALIM] });
    renderInVault(<Sources />);
    const max = within(await screen.findByRole('group', { name: 'Office cards' }));
    expect(max.getByText('Max · someone')).toBeTruthy();
    const poalim = within(screen.getByRole('group', { name: 'Bank Hapoalim' }));
    expect(poalim.getByText('user code AB12')).toBeTruthy();
    expect(poalim.getByText('No accounts yet. They are listed here once it runs.')).toBeTruthy();
  });

  it('adds one, leaving out what was not filled in', async () => {
    const { writes } = fakeApi();
    renderInVault(<Sources />);
    await openAddForm('Bank Hapoalim');
    await userEvent.type(field('User code'), ' AB12 ');
    await userEvent.type(field('Password'), 'secret ');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Read securities' }));
    await userEvent.click(button('Add source'));

    expect(await screen.findByRole('group', { name: 'Bank Hapoalim' })).toBeTruthy();
    await dialogClosed();
    expect(await screen.findByText('Bank Hapoalim added')).toBeTruthy();
    expect(writes).toEqual([
      {
        request: 'POST /api/vault/sources',
        body: {
          type: 'poalim',
          userCode: 'AB12',
          // A password can end with a space.
          password: 'secret ',
          options: {
            isBusinessAccount: false,
            fetchSecurities: true,
            fetchDepositsTaxEvents: false,
          },
        },
      },
    ]);
  });

  it('explains what Payoneer asks for on every run', async () => {
    const { writes } = fakeApi();
    renderInVault(<Sources />);
    await openAddForm('Payoneer');
    expect(screen.getByText(/A Payoneer run always opens a browser window/)).toBeTruthy();
    await userEvent.type(field('Email'), 'someone@example.com');
    await userEvent.type(field('Password'), 'secret');
    await userEvent.click(button('Add source'));
    await waitFor(() =>
      expect(writes[0]?.body).toEqual({
        type: 'payoneer',
        username: 'someone@example.com',
        password: 'secret',
      }),
    );
  });

  it('does not save a browser profile folder that is not a full path', async () => {
    const { writes } = fakeApi();
    renderInVault(<Sources />);
    await openAddForm('Payoneer');
    await userEvent.type(field('Email'), 'someone@example.com');
    await userEvent.type(field('Password'), 'secret');
    const folder = field(/^Browser profile folder/);
    await userEvent.type(folder, 'Users/me/profile');
    expect(screen.getByRole('alert').textContent).toContain('not a full path');
    await userEvent.click(button('Add source'));
    expect(writes).toEqual([]);

    await userEvent.clear(folder);
    await userEvent.type(folder, '~/.accounter/profile');
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(button('Add source'));
    await waitFor(() => expect(writes).toHaveLength(1));
  });

  it('keeps what was typed when the server refuses it, and says why', async () => {
    const reason = 'The browser profile folder is inside this app’s own folder.';
    fakeApi({}, { 'POST /api/vault/sources': () => new Refusal(400, reason) });
    renderInVault(<Sources />);
    await openAddForm('Max');
    await userEvent.type(field('Username'), 'someone');
    await userEvent.type(field('Password'), 'secret');
    await userEvent.click(button('Add source'));
    expect((await screen.findByRole('alert')).textContent).toBe(reason);
    expect(field('Username').value).toBe('someone');
    expect(button('Add source').disabled).toBe(false);
  });

  it('edits one from its stored values, and clears a nickname that was emptied', async () => {
    const { writes } = fakeApi({ sources: [MAX] });
    renderInVault(<Sources />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Office cards' }));
    expect(field('Username').value).toBe('someone');
    expect(field('Password').type).toBe('password');
    await userEvent.click(button('Show password'));
    expect(field('Password').type).toBe('text');

    await userEvent.clear(field(/^Nickname/));
    await userEvent.clear(field('Password'));
    await userEvent.type(field('Password'), 'new-password');
    await userEvent.click(button('Save changes'));

    expect(await screen.findByRole('group', { name: 'Max' })).toBeTruthy();
    expect(writes).toEqual([
      {
        request: 'PUT /api/vault/sources/src-1',
        body: { nickname: '', username: 'someone', password: 'new-password' },
      },
    ]);
  });

  it('keeps the options it does not show', async () => {
    const { writes } = fakeApi({ sources: [POALIM] });
    renderInVault(<Sources />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Bank Hapoalim' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Read securities' }));
    await userEvent.click(button('Save changes'));
    await waitFor(() =>
      expect(writes[0]?.body.options).toEqual({
        isBusinessAccount: false,
        fetchSecurities: false,
        fetchDepositsTaxEvents: false,
        ignoredBranchNumbers: ['700'],
      }),
    );
  });

  it('closes without saving on Cancel', async () => {
    const { writes } = fakeApi({ sources: [MAX] });
    renderInVault(<Sources />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Office cards' }));
    await userEvent.type(field('Username'), ' else');
    await userEvent.click(button('Cancel'));
    await dialogClosed();
    expect(writes).toEqual([]);
  });

  it('deletes one once confirmed, and says that its accounts stay', async () => {
    const { vault } = fakeApi({
      sources: [MAX],
      accounts: [
        { id: 'a1', sourceId: 'src-1', sourceType: 'max', accountNumber: '1111', status: 'ignored' },
      ],
    });
    renderInVault(<Sources />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Office cards' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Office cards?' });
    expect(dialog.textContent).toContain('Its account stays in the list');
    expect(vault.sources).toHaveLength(1);

    await userEvent.click(button('Delete source'));
    expect(await screen.findByText('Office cards deleted')).toBeTruthy();
    const orphans = await screen.findByRole('region', { name: 'Accounts without a login' });
    expect(within(orphans).getByText('Card 1111')).toBeTruthy();
  });

  it('offers to try again when the vault could not be read', async () => {
    let broken = true;
    fakeApi(
      {},
      {
        'GET /api/vault/sources': () => (broken ? new Refusal(500, 'boom') : [MAX]),
      },
    );
    renderInVault(<Sources />);
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load the sources');
    broken = false;
    await userEvent.click(button('Try again'));
    expect(await screen.findByRole('group', { name: 'Office cards' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
