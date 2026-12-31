// @vitest-environment happy-dom

import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Welcome } from '../screens/welcome.js';
import { makeVaultCtx, WithVault } from './helpers/vault-ctx.js';

const file = new File(['QUJD'], 'mine.vault');

function renderWelcome() {
  const ctx = makeVaultCtx({ phase: 'welcome' });
  render(
    <WithVault ctx={ctx}>
      <Welcome />
    </WithVault>,
  );
  return ctx;
}

const chooseFile = () => userEvent.click(screen.getByRole('button', { name: 'Choose file…' }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Welcome', () => {
  it('offers both ways in', async () => {
    const ctx = renderWelcome();
    expect(screen.getByRole('region', { name: 'Open my vault' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Create a new vault' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Get started' }));
    expect(ctx.startCreate).toHaveBeenCalledOnce();
  });

  it('takes a file from the file input, where the browser has no picker', async () => {
    const ctx = renderWelcome();
    await userEvent.upload(screen.getByLabelText('Vault file'), file);
    expect(ctx.chooseFile).toHaveBeenCalledExactlyOnceWith({ file, handle: null });
  });

  it('uses the browser’s picker, which lets it save to the same file later', async () => {
    const handle = { getFile: async () => file };
    vi.stubGlobal('showOpenFilePicker', async () => [handle]);
    const ctx = renderWelcome();
    await chooseFile();
    expect(ctx.chooseFile).toHaveBeenCalledExactlyOnceWith({ file, handle });
  });

  it('does nothing when the picker was cancelled', async () => {
    vi.stubGlobal('showOpenFilePicker', async () => {
      throw new DOMException('cancelled', 'AbortError');
    });
    const ctx = renderWelcome();
    await chooseFile();
    expect(ctx.chooseFile).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
