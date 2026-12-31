// @vitest-environment happy-dom

import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { VaultMenu } from '../components/vault-menu.js';
import type { VaultContextValue } from '../contexts/vault-context.js';
import { ApiError } from '../lib/api.js';
import { makeVaultCtx, WithVault } from './helpers/vault-ctx.js';

/** Renders the menu, opened. */
async function openMenu(overrides: Partial<VaultContextValue> = {}) {
  const ctx = makeVaultCtx(overrides);
  render(
    <WithVault ctx={ctx}>
      <VaultMenu />
    </WithVault>,
  );
  await userEvent.click(screen.getByRole('button', { name: /^Vault mine\.vault: / }));
  return ctx;
}

const choose = async (item: string) =>
  userEvent.click(await screen.findByRole('menuitem', { name: item }));

const dirty = (neverSaved: boolean) => ({ changes: { dirty: true, neverSaved, items: [] } });

describe('VaultMenu', () => {
  it.each([
    ['All changes saved', {}],
    ['Unsaved changes', dirty(false)],
    ['Not saved yet', dirty(true)],
  ])('says whether the vault is in its file: %s', async (state, overrides) => {
    await openMenu(overrides);
    // The menu is named by the button that opened it.
    const menu = screen.getByRole('menu', { name: `Vault mine.vault: ${state}` });
    expect(menu.textContent).toContain(state);
  });

  it('saves, and closes itself', async () => {
    const ctx = await openMenu();
    await choose('Save to mine.vault');
    expect(ctx.save).toHaveBeenCalledOnce();
    expect(await screen.findByText('Saved to mine.vault')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('reports a save that failed', async () => {
    await openMenu({ save: vi.fn().mockRejectedValue(new Error('boom')) });
    await choose('Save to mine.vault');
    expect(await screen.findByText('Could not save the vault. Please try again.')).toBeTruthy();
  });

  it('does not start a second save', async () => {
    await openMenu({ saving: true });
    const save = screen.getByRole('menuitem', { name: 'Save to mine.vault' });
    expect(save.getAttribute('aria-disabled')).toBe('true');
  });

  it('closes a saved vault straight away', async () => {
    const ctx = await openMenu();
    await choose('Close vault');
    expect(ctx.close).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('asks before it closes a vault with unsaved changes', async () => {
    const ctx = await openMenu(dirty(false));
    await choose('Close vault');
    expect(await screen.findByRole('alertdialog', { name: 'Close without saving?' })).toBeTruthy();
    expect(ctx.close).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Discard and close' }));
    expect(ctx.close).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('asks too when the server knows of changes this tab had not seen', async () => {
    const close = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(409, 'unsaved-changes'))
      .mockResolvedValueOnce(undefined);
    await openMenu({ close });
    await choose('Close vault');
    await userEvent.click(await screen.findByRole('button', { name: 'Discard and close' }));
    expect(close).toHaveBeenLastCalledWith(true);
  });

  it.each([
    [new ApiError(409, 'run-in-progress'), 'A run is going. Close the vault after it finishes.'],
    [new ApiError(409, 'session-changed'), 'This vault was already closed in another tab.'],
    [new TypeError('Failed to fetch'), 'Could not close the vault. Please try again.'],
  ])('explains why it could not be closed: %s', async (error, message) => {
    await openMenu({ close: vi.fn().mockRejectedValue(error) });
    await choose('Close vault');
    expect(await screen.findByText(message)).toBeTruthy();
  });
});
