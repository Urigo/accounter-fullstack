// @vitest-environment happy-dom

import { screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Settings as VaultSettings } from '../../server/vault.js';
import { Settings } from '../screens/settings.js';
import { fakeApi, Refusal, SETTINGS } from './helpers/fake-api.js';
import { renderInVault } from './helpers/vault-ctx.js';

async function renderSettings(settings: Partial<VaultSettings> = {}) {
  const api = fakeApi({ settings: { ...SETTINGS, ...settings } });
  renderInVault(<Settings />);
  await screen.findByRole('switch', { name: 'Show browser' });
  return { ...api, saved: () => api.writes.map(({ body }) => body) };
}

const isOn = (name: string) =>
  screen.getByRole('switch', { name }).getAttribute('aria-checked') === 'true';
const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

async function retype(label: string, text: string) {
  await userEvent.clear(input(label));
  if (text) await userEvent.type(input(label), text);
  await userEvent.tab();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Settings', () => {
  it('shows what the vault has', async () => {
    await renderSettings({ showBrowser: true, defaultDateRangeMonths: 6 });
    expect(isOn('Show browser')).toBe(true);
    expect(isOn('Read different banks at the same time')).toBe(true);
    expect(input('Months to read').value).toBe('6');
  });

  it('saves a switch as soon as it is turned', async () => {
    const { saved } = await renderSettings();
    await userEvent.click(screen.getByRole('switch', { name: 'Show browser' }));
    await waitFor(() => expect(isOn('Show browser')).toBe(true));
    expect(saved()).toEqual([{ showBrowser: true }]);
  });

  it('keeps the history out of any file until it is asked to', async () => {
    const { saved } = await renderSettings();
    expect(isOn('Keep the history in a file')).toBe(false);
    expect(screen.queryByLabelText('History file')).toBeNull();

    await userEvent.click(screen.getByRole('switch', { name: 'Keep the history in a file' }));
    expect(await screen.findByLabelText('History file')).toBeTruthy();
    await retype('History file', '/tmp/runs.json');
    await waitFor(() =>
      expect(saved()).toEqual([{ persistHistory: true }, { historyFilePath: '/tmp/runs.json' }]),
    );
  });

  it('saves a number of months, and refuses what is none', async () => {
    const { saved } = await renderSettings();
    await retype('Months to read', '0');
    expect(screen.getByRole('alert').textContent).toBe('Give a whole number of months.');
    await retype('Months to read', '12');
    await waitFor(() => expect(saved()).toEqual([{ defaultDateRangeMonths: 12 }]));
    expect(screen.queryByRole('alert')).toBeNull();

    // Emptied, it goes back to what is saved.
    await retype('Months to read', '');
    expect(input('Months to read').value).toBe('12');
    expect(saved()).toHaveLength(1);
  });

  it('saves the web address on Enter, and refuses one that is not http(s)', async () => {
    const { saved } = await renderSettings();
    await retype('Web address', 'ftp://nope');
    expect(screen.getByRole('alert').textContent).toMatch(/http:\/\/ or https:\/\//);
    expect(saved()).toEqual([]);

    await userEvent.clear(input('Web address'));
    await userEvent.type(input('Web address'), 'http://localhost:3001{Enter}');
    await waitFor(() => expect(saved()).toEqual([{ accounterWebUrl: 'http://localhost:3001' }]));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes the error away when the saved address is typed back in', async () => {
    const { saved } = await renderSettings({ accounterWebUrl: 'http://localhost:3001' });
    await retype('Web address', 'nope');
    expect(screen.getByRole('alert')).toBeTruthy();
    await retype('Web address', 'http://localhost:3001');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(saved()).toEqual([]);
  });

  it('clears the web address', async () => {
    const { saved } = await renderSettings({ accounterWebUrl: 'http://localhost:3001' });
    await retype('Web address', '');
    await waitFor(() => expect(saved()).toEqual([{ accounterWebUrl: '' }]));
  });

  it('says when a setting could not be saved, and shows what is stored', async () => {
    fakeApi({}, { 'PUT /api/vault/settings': () => new Refusal(500, 'HTTP 500') });
    renderInVault(<Settings />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Show browser' }));
    expect(await screen.findByText('Could not save the setting. Please try again.')).toBeTruthy();
    expect(isOn('Show browser')).toBe(false);
  });
});
