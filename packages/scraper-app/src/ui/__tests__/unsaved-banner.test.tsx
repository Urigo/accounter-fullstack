// @vitest-environment happy-dom

import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { VaultChanges } from '../../shared/types.js';
import { UnsavedBanner } from '../components/unsaved-banner.js';
import type { VaultContextValue } from '../contexts/vault-context.js';
import { makeVaultCtx, WithVault } from './helpers/vault-ctx.js';

const DIRTY: VaultChanges = {
  dirty: true,
  neverSaved: false,
  items: [
    { section: 'sources', kind: 'added', id: 's1', sourceType: 'poalim', label: 'Business' },
    { section: 'accounts', kind: 'added', id: 'a1', sourceType: 'poalim', label: '700-555' },
    { section: 'businesses', kind: 'removed', id: 'b1', label: 'Example Ltd' },
    { section: 'settings', kind: 'edited', id: 'defaultDateRangeMonths', label: 'x' },
    { section: 'settings', kind: 'edited', id: 'serverUrl', label: 'x' },
  ],
};

function renderBanner(overrides: Partial<VaultContextValue> = {}) {
  const ctx = makeVaultCtx({ changes: DIRTY, ...overrides });
  render(
    <WithVault ctx={ctx}>
      <UnsavedBanner />
    </WithVault>,
  );
  return ctx;
}

const banner = () => screen.queryByRole('region', { name: 'Unsaved vault changes' });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

describe('UnsavedBanner', () => {
  it('shows only while there is something to save', () => {
    renderBanner({ changes: { dirty: false, neverSaved: false, items: [] } });
    expect(banner()).toBeNull();
  });

  it('counts the changes and names the file', () => {
    renderBanner();
    expect(banner()?.textContent).toContain('5 unsaved changes to mine.vault');
  });

  it('lists the changes on request, under the part of the app each was made in', async () => {
    renderBanner();
    await userEvent.click(button('Review changes'));
    const listed = screen
      .getAllByRole('heading', { level: 3 })
      .map(heading => [
        heading.textContent,
        ...within(heading.parentElement!)
          .getAllByRole('listitem')
          .map(item => item.textContent),
      ]);
    expect(listed).toEqual([
      ['Sources', '+Bank Hapoalim: Business (added)'],
      ['Accounts', '+Bank Hapoalim account 700-555 (added)'],
      ['Businesses', '−Example Ltd (removed)', '~Accounter server address (edited)'],
      ['Settings', '~Months to read (edited)'],
    ]);
    await userEvent.click(button('Hide changes'));
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });

  it('saves to the opened file, and says so', async () => {
    const ctx = renderBanner();
    await userEvent.click(button('Save to mine.vault'));
    expect(ctx.save).toHaveBeenCalledOnce();
    expect(await screen.findByText('Saved to mine.vault')).toBeTruthy();
  });

  it('downloads a copy without marking anything as saved', async () => {
    const ctx = renderBanner();
    await userEvent.click(button('Download copy'));
    expect(ctx.downloadCopy).toHaveBeenCalledOnce();
    expect(ctx.save).not.toHaveBeenCalled();
    expect(screen.queryByText('Saved to mine.vault')).toBeNull();
  });

  it('calls out a new vault that was never saved', () => {
    renderBanner({ saveMode: 'save-as', changes: { dirty: true, neverSaved: true, items: [] } });
    expect(banner()?.textContent).toContain('This vault hasn’t been saved to a file yet');
    expect(button('Save vault file…')).toBeTruthy();
    // It has nothing to compare with.
    expect(screen.queryByRole('button', { name: 'Review changes' })).toBeNull();
  });

  it.each([
    ['denied', /The browser was not allowed to write to mine\.vault/],
    ['session-changed', /closed or replaced in another tab, so nothing was saved/],
  ] as const)('explains a save that was %s', async (outcome, message) => {
    renderBanner({ save: vi.fn().mockResolvedValue(outcome) });
    await userEvent.click(button('Save to mine.vault'));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('can save nothing else while a save is going', () => {
    renderBanner({ saving: true });
    expect(button('Saving…').disabled).toBe(true);
    expect(button('Download copy').disabled).toBe(true);
  });

  describe('in a browser that cannot overwrite files', () => {
    it('offers a download, and explains what to do with it', async () => {
      renderBanner({ saveMode: 'download' });
      expect(button('Download updated vault')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Download copy' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'I’ve replaced it' })).toBeNull();
      await userEvent.click(button('Review changes'));
      expect(banner()?.textContent).toContain('Replace your old vault file with it.');
    });

    it('stays until the user confirms they kept the downloaded file', async () => {
      const ctx = renderBanner({ saveMode: 'download', pendingDownload: true });
      expect(banner()?.textContent).toContain('5 unsaved changes');
      await userEvent.click(button('I’ve replaced it'));
      expect(ctx.confirmDownloaded).toHaveBeenCalledOnce();
      expect(await screen.findByText('Saved to mine.vault')).toBeTruthy();
    });

    it('does not speak of an old file to someone who never had one', () => {
      renderBanner({
        saveMode: 'download',
        pendingDownload: true,
        changes: { ...DIRTY, neverSaved: true },
      });
      expect(button('Download vault file')).toBeTruthy();
      expect(button('I’ve kept it')).toBeTruthy();
      expect(banner()?.textContent).not.toMatch(/old vault file/);
    });
  });
});
