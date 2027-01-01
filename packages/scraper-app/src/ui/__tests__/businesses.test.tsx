// @vitest-environment happy-dom

import { screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultAccount } from '../lib/api.js';
import { Businesses } from '../screens/businesses.js';
import { EXAMPLE, fakeApi, Refusal, SETTINGS } from './helpers/fake-api.js';
import { renderInVault } from './helpers/vault-ctx.js';

const ADDRESS = 'http://localhost:4000/graphql';
const REFUSED = 'Accounter does not accept this API key.';

const CARD: VaultAccount = {
  id: 'acc-1',
  sourceId: 'src-1',
  sourceType: 'max',
  accountNumber: '1111',
  status: 'accepted',
  businessId: 'biz-1',
};

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const keyInput = () => screen.getByLabelText<HTMLInputElement>('API key');
const dialogClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

const openAddDialog = async () =>
  userEvent.click(await screen.findByRole('button', { name: 'Add a business' }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Businesses', () => {
  it('lists each with the accounts that go to it, and the end of its key', async () => {
    fakeApi({ businesses: [EXAMPLE], accounts: [CARD] });
    renderInVault(<Businesses />);
    expect((await screen.findByText('Example Ltd')).closest('li')?.textContent).toContain(
      '1 account goes to it · API key ending aaaa',
    );
  });

  it('adds the business a key belongs to', async () => {
    const { writes } = fakeApi({}, { 'POST /api/vault/businesses': () => [EXAMPLE] });
    renderInVault(<Businesses />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add your first business' }));
    expect(button('Add business').disabled).toBe(true);
    await userEvent.type(keyInput(), 'key-1');
    await userEvent.click(button('Add business'));

    expect(await screen.findByText('Example Ltd')).toBeTruthy();
    await dialogClosed();
    expect(writes).toEqual([
      { request: 'POST /api/vault/businesses', body: { apiKey: 'key-1' } },
    ]);
  });

  it('says why a key was refused, and keeps it to correct', async () => {
    fakeApi({}, { 'POST /api/vault/businesses': () => new Refusal(400, REFUSED) });
    renderInVault(<Businesses />);
    await openAddDialog();
    await userEvent.type(keyInput(), 'wrong');
    await userEvent.click(button('Add business'));
    expect((await screen.findByRole('alert')).textContent).toBe(REFUSED);
    expect(keyInput().value).toBe('wrong');
    expect(keyInput().getAttribute('aria-invalid')).toBe('true');
  });

  it('asks for a name only when Accounter gives none', async () => {
    const { writes } = fakeApi(
      {},
      {
        'POST /api/vault/businesses': ({ name }) =>
          name ? [EXAMPLE] : new Refusal(400, 'name-needed'),
      },
    );
    renderInVault(<Businesses />);
    await openAddDialog();
    await userEvent.type(keyInput(), 'key-1');
    expect(screen.queryByLabelText('Name')).toBeNull();
    await userEvent.click(button('Add business'));

    await userEvent.type(await screen.findByLabelText('Name'), 'Example Ltd');
    await userEvent.click(button('Add business'));
    await dialogClosed();
    expect(writes.at(-1)?.body).toEqual({ apiKey: 'key-1', name: 'Example Ltd' });
  });

  it('replaces a key, unless it belongs to another business', async () => {
    const reason = 'This key belongs to Private Ltd.';
    const { writes } = fakeApi(
      { businesses: [EXAMPLE] },
      {
        'PUT /api/vault/businesses/biz-1': ({ apiKey }) =>
          apiKey === 'key-2' ? [{ ...EXAMPLE, keyHint: 'cccc' }] : new Refusal(409, reason),
      },
    );
    renderInVault(<Businesses />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Replace the API key of Example Ltd' }),
    );
    await userEvent.type(keyInput(), 'private-key');
    await userEvent.click(button('Replace key'));
    expect((await screen.findByRole('alert')).textContent).toBe(reason);

    await userEvent.clear(keyInput());
    await userEvent.type(keyInput(), 'key-2');
    await userEvent.click(button('Replace key'));
    await dialogClosed();
    expect(await screen.findByText('Example Ltd has a new API key')).toBeTruthy();
    expect(writes.at(-1)?.body).toEqual({ apiKey: 'key-2' });
  });

  it('checks a key on request', async () => {
    const answers = [
      { ok: true, latencyMs: 42 },
      { ok: false, error: REFUSED },
    ];
    fakeApi(
      { businesses: [EXAMPLE] },
      { 'POST /api/vault/businesses/biz-1/check': () => answers.shift() },
    );
    renderInVault(<Businesses />);
    await userEvent.click(await screen.findByRole('button', { name: 'Check Example Ltd' }));
    expect(await screen.findByText('Connected')).toBeTruthy();

    await userEvent.click(button('Check Example Ltd'));
    expect((await screen.findByRole('alert')).textContent).toBe(REFUSED);
    expect(screen.queryByText('Connected')).toBeNull();
  });

  it('removes one once confirmed, and says what becomes of its accounts', async () => {
    const { vault } = fakeApi({ businesses: [EXAMPLE], accounts: [CARD] });
    renderInVault(<Businesses />);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Example Ltd' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remove Example Ltd?' });
    expect(dialog.textContent).toContain('waits until you choose where it goes');
    expect(vault.businesses).toHaveLength(1);

    await userEvent.click(button('Remove business'));
    expect(await screen.findByText('No businesses yet')).toBeTruthy();
    expect(vault.businesses).toEqual([]);
  });
});

describe('Businesses — the address of the Accounter server', () => {
  const addressInput = () => screen.findByLabelText<HTMLInputElement>('Server address');

  it('is saved before a key is checked against it', async () => {
    let saveAddress = () => {};
    const { writes } = fakeApi(
      {},
      {
        'PUT /api/vault/settings': body =>
          new Promise(resolve => {
            saveAddress = () => resolve({ ...SETTINGS, ...body });
          }),
        'POST /api/vault/businesses': () => [EXAMPLE],
      },
    );
    renderInVault(<Businesses />);
    await userEvent.type(await addressInput(), ` ${ADDRESS}`);
    await openAddDialog();
    await userEvent.type(keyInput(), 'key-1');
    await userEvent.click(button('Add business'));

    // Checked too early, the key would be refused for having no address.
    expect(button('Checking the key…').disabled).toBe(true);
    expect(writes).toEqual([
      { request: 'PUT /api/vault/settings', body: { serverUrl: ADDRESS } },
    ]);
    saveAddress();
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]?.request).toBe('POST /api/vault/businesses');
  });

  it('leaves the vault alone when it did not change', async () => {
    const { writes } = fakeApi({ settings: { ...SETTINGS, serverUrl: ADDRESS } });
    renderInVault(<Businesses />);
    const input = await addressInput();
    expect(input.value).toBe(ADDRESS);
    await userEvent.click(input);
    await userEvent.tab();
    expect(writes).toEqual([]);
  });
});
