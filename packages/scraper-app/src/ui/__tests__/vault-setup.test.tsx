// @vitest-environment happy-dom

import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { VaultContextValue } from '../contexts/vault-context.js';
import { VaultSetup } from '../screens/vault-setup.js';
import { makeVaultCtx, WithVault } from './helpers/vault-ctx.js';

const PASSWORD = 'made-up-1!';

function renderSetup(overrides: Partial<VaultContextValue> = {}) {
  const ctx = makeVaultCtx({
    phase: 'creating',
    origin: null,
    fileName: null,
    saveMode: 'save-as',
    changes: { dirty: true, neverSaved: true, items: [] },
    ...overrides,
  });
  render(
    <WithVault ctx={ctx}>
      <VaultSetup />
    </WithVault>,
  );
  return ctx;
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => userEvent.click(button(name));
const currentStep = () =>
  within(screen.getByRole('list', { name: 'Setup progress' }))
    .getAllByRole('listitem')
    .find(item => item.textContent?.includes('in progress'))?.textContent;

async function givePassword(password = PASSWORD, confirmed = password) {
  await userEvent.type(field('Master password'), password);
  await userEvent.type(field('Confirm password'), confirmed);
  await press('Next');
}

/** Creates the vault, up to its last step. */
async function createVault() {
  await givePassword();
  await press('Create vault');
}

describe('VaultSetup', () => {
  it('says what is wrong with a password, at the field it is about', async () => {
    renderSetup();
    await givePassword('short');
    expect(screen.getByRole('alert').textContent).toBe('The password needs at least 8 characters.');
    expect(field('Master password').getAttribute('aria-invalid')).toBe('true');
    expect(field('Confirm password').getAttribute('aria-invalid')).toBeNull();

    await userEvent.type(field('Master password'), '-but-longer');
    expect(screen.queryByRole('alert')).toBeNull();
    await press('Next');
    expect(screen.getByRole('alert').textContent).toBe('The passwords do not match.');
    expect(field('Confirm password').getAttribute('aria-invalid')).toBe('true');
    expect(currentStep()).toContain('Password');
  });

  it('creates the vault with the password and the connection to Accounter', async () => {
    const { create } = renderSetup();
    await givePassword();
    expect(currentStep()).toContain('Accounter');
    await userEvent.type(field('Server address'), 'http://localhost:4000/graphql');
    await userEvent.type(field('API key'), 'my-api-key');
    await press('Create vault');
    expect(create).toHaveBeenCalledExactlyOnceWith(
      PASSWORD,
      'http://localhost:4000/graphql',
      'my-api-key',
    );
    expect(screen.getByRole('heading', { name: 'Your vault is ready' })).toBeTruthy();
    expect(currentStep()).toContain('Save');
  });

  it('can go back to the password, which is still there', async () => {
    renderSetup();
    await givePassword();
    await press('Back');
    expect(field('Master password').value).toBe(PASSWORD);
  });

  it('cannot be left while the vault is being created', async () => {
    renderSetup({ create: vi.fn(() => new Promise<boolean>(() => {})) });
    await createVault();
    expect(button('Creating…').disabled).toBe(true);
    expect(button('Back').disabled).toBe(true);
    expect(button('Back to start').disabled).toBe(true);
  });

  it('says why the key was refused, until it is corrected', async () => {
    const refusal = 'Accounter does not accept this API key.';
    renderSetup({ create: vi.fn().mockResolvedValue(false), error: refusal });
    await createVault();
    expect(screen.getByRole('alert').textContent).toContain(refusal);
    expect(currentStep()).toContain('Accounter');

    await userEvent.type(field('API key'), 'the-right-key');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('VaultSetup — saving the new vault', () => {
  it('finishes once the file is saved', async () => {
    const ctx = renderSetup();
    await createVault();
    await press('Save vault file…');
    expect(ctx.save).toHaveBeenCalledOnce();
    expect(ctx.finishSetup).toHaveBeenCalledOnce();
  });

  it('stays when the save dialog was cancelled', async () => {
    const ctx = renderSetup({ save: vi.fn().mockResolvedValue('cancelled') });
    await createVault();
    await press('Save vault file…');
    expect(ctx.finishSetup).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Save vault file…').disabled).toBe(false);
  });

  it('stays, and says why, when the file could not be written', async () => {
    const ctx = renderSetup({ save: vi.fn().mockResolvedValue('denied') });
    await createVault();
    await press('Save vault file…');
    expect(screen.getByRole('alert').textContent).toContain('not allowed to write');
    expect(ctx.finishSetup).not.toHaveBeenCalled();
  });

  it('can be left for later', async () => {
    const ctx = renderSetup();
    await createVault();
    await press('I’ll do it later');
    expect(ctx.finishSetup).toHaveBeenCalledOnce();
    expect(ctx.save).not.toHaveBeenCalled();
  });

  it('is a download where the browser cannot pick a place', async () => {
    renderSetup({ saveMode: 'download' });
    await createVault();
    expect(button('Download vault file')).toBeTruthy();
  });
});
