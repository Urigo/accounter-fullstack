// @vitest-environment happy-dom

import { act, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app.js';
import { vaultEvents } from '../lib/api.js';
import type { SourceConfig } from '../lib/source-types.js';
import { EXAMPLE, fakeApi, PRIVATE } from './helpers/fake-api.js';
import { fakeSocket } from './helpers/fake-socket.js';

const POALIM: SourceConfig = { id: 'src-1', type: 'poalim', userCode: 'AB12', password: 'p' };

let socket: ReturnType<typeof fakeSocket>;

beforeEach(() => {
  socket = fakeSocket();
});

afterEach(() => {
  window.location.hash = '';
  vi.unstubAllGlobals();
});

const nav = () => within(screen.getByRole('navigation', { name: 'Screens' }));
const link = (name: string) => nav().getByRole('link', { name });
const heading = (name: string) => screen.queryByRole('heading', { level: 1, name });

describe('App — an open vault', () => {
  it('opens on Run, and shows one screen at a time', async () => {
    fakeApi({ sources: [POALIM], businesses: [EXAMPLE] });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Run' })).toBeTruthy();

    for (const name of ['Sources', 'Businesses', 'History', 'Settings', 'Run']) {
      await userEvent.click(link(name));
      expect(await screen.findByRole('heading', { level: 1 })).toBe(heading(name));
      expect(link(name).getAttribute('aria-current')).toBe('page');
    }
  });

  it('keeps what was set up on Run while another screen is open', async () => {
    fakeApi({ sources: [POALIM], businesses: [EXAMPLE] });
    render(<App />);
    const months = await screen.findByLabelText<HTMLInputElement>('Months to read');
    await userEvent.clear(months);
    await userEvent.type(months, '12');

    await userEvent.click(link('Sources'));
    await userEvent.click(link('Run'));
    expect(screen.getByLabelText<HTMLInputElement>('Months to read').value).toBe('12');
  });

  it('tells how a run goes on every screen, and in the title of the browser tab', async () => {
    fakeApi({ sources: [POALIM], businesses: [EXAMPLE] });
    render(<App />);
    await screen.findByRole('group', { name: 'Bank Hapoalim' });
    await userEvent.click(link('Sources'));

    socket.push({ type: 'task-running', sourceId: 'src-1' });
    expect(document.title).toBe('0/1 done · Accounter Scraper');
    expect(link('Run running')).toBeTruthy();

    socket.push({ type: 'otp-required', sourceId: 'src-1' });
    expect(document.title).toBe('Needs a code · Accounter Scraper');
    // A bank waits only a few minutes for a code, so it is asked for on any screen.
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(link('Run needs a code')).toBeTruthy());

    socket.push(
      { type: 'task-done', sourceId: 'src-1', inserted: 0, skipped: 0, insertedIds: [] },
      { type: 'run-complete', totalInserted: 0, totalSkipped: 0, errors: 0 },
    );
    expect(document.title).toBe('Accounter Scraper');
  });

  it('lists the accounts a run found, once it stops to ask about them', async () => {
    const { vault } = fakeApi({ sources: [POALIM], businesses: [EXAMPLE] });
    render(<App />);
    const card = within(await screen.findByRole('group', { name: 'Bank Hapoalim' }));

    // The server adds them to the vault itself.
    vault.accounts = [
      {
        id: 'acc-1',
        sourceId: 'src-1',
        sourceType: 'poalim',
        accountNumber: '600-100001',
        status: 'pending',
      },
    ];
    socket.push({
      type: 'task-accounts-pending',
      sourceId: 'src-1',
      unknownAccounts: ['600-100001'],
    });
    expect(await card.findByRole('combobox', { name: 'Where 600-100001 goes' })).toBeTruthy();
  });

  it('asks Accounter once what an unnamed business is called', async () => {
    const { accounterId: _unknown, ...unnamed } = { ...EXAMPLE, name: 'Your Accounter business' };
    const api = fakeApi(
      { businesses: [unnamed, PRIVATE] },
      {
        'POST /api/vault/businesses/biz-1/check': () => {
          api.vault.businesses = [EXAMPLE, PRIVATE];
          return { ok: true, latencyMs: 1 };
        },
      },
    );
    render(<App />);
    const checks = () => api.writes.filter(({ request }) => request.endsWith('/check'));
    await waitFor(() => expect(checks()).toHaveLength(1));

    await userEvent.click(link('Businesses'));
    expect(await screen.findByText('Example Ltd')).toBeTruthy();

    // Later changes to the vault read the list again, without asking again.
    await act(async () => void vaultEvents.dispatchEvent(new Event('vault-changed')));
    expect(checks().map(({ request }) => request)).toEqual([
      'POST /api/vault/businesses/biz-1/check',
    ]);
  });
});

describe('App — without a vault', () => {
  it('starts at the welcome page, and forgets the screen the last vault was left at', async () => {
    window.location.hash = '#/settings';
    fakeApi({}, { 'GET /api/vault/status': () => ({ state: 'empty' }) });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Open my vault' })).toBeTruthy();
    expect(window.location.hash).toBe('');
  });
});
