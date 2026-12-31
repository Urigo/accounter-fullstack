// @vitest-environment happy-dom

import { useState, type ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { VaultUnlock } from '../screens/vault-unlock.js';
import { makeVaultCtx, WithVault } from './helpers/vault-ctx.js';

const picked = { file: new File(['QUJD'], 'company.vault'), handle: null };
const WRONG = 'Wrong password. Please try again.';

function renderUnlock() {
  const ctx = makeVaultCtx({ phase: 'unlocking', picked });
  render(
    <WithVault ctx={ctx}>
      <VaultUnlock />
    </WithVault>,
  );
  return ctx;
}

const password = () => screen.getByLabelText<HTMLInputElement>('Master password');
const unlock = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Unlock' });

describe('VaultUnlock', () => {
  it('opens the picked file with the typed password', async () => {
    const ctx = renderUnlock();
    expect(screen.getByText('company.vault')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(unlock().disabled).toBe(true);
    await userEvent.type(password(), 'made-up-1!{Enter}');
    expect(ctx.open).toHaveBeenCalledExactlyOnceWith('made-up-1!');
  });

  it('says that the password is wrong, at its field', async () => {
    function Screen(): ReactElement {
      const [error, setError] = useState<string | null>(null);
      const open = vi.fn(async () => setError(WRONG));
      return (
        <WithVault ctx={makeVaultCtx({ phase: 'unlocking', picked, error, open })}>
          <VaultUnlock />
        </WithVault>
      );
    }
    render(<Screen />);
    await userEvent.type(password(), 'bad');
    await userEvent.click(unlock());
    expect((await screen.findByRole('alert')).textContent).toBe(WRONG);
    expect(password().getAttribute('aria-invalid')).toBe('true');
    expect(password().getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  });

  it.each(['Change', 'Back'])('can go back to another file: %s', async name => {
    const ctx = renderUnlock();
    await userEvent.click(screen.getByRole('button', { name }));
    expect(ctx.backToWelcome).toHaveBeenCalledOnce();
  });
});
