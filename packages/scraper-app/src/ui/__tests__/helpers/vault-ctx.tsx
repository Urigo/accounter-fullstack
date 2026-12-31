import type { ReactElement, ReactNode } from 'react';
import { render } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, vi } from 'vitest';
import { Toaster } from '../../components/accounter.js';
import { VaultContext, type VaultContextValue } from '../../contexts/vault-context.js';
import { VaultDataProvider } from '../../contexts/vault-data.js';

// Toasts are kept outside React: the next test's `Toaster` would show them again.
afterEach(() => {
  toast.dismiss();
});

export function makeVaultCtx(overrides: Partial<VaultContextValue> = {}): VaultContextValue {
  return {
    phase: 'unlocked',
    error: null,
    picked: null,
    fileName: 'mine.vault',
    origin: 'opened',
    changes: { dirty: false, neverSaved: false, items: [] },
    saveMode: 'in-place',
    saving: false,
    pendingDownload: false,
    chooseFile: vi.fn(),
    startCreate: vi.fn(),
    backToWelcome: vi.fn(),
    open: vi.fn().mockResolvedValue(undefined),
    create: vi.fn().mockResolvedValue(true),
    finishSetup: vi.fn(),
    save: vi.fn().mockResolvedValue('saved'),
    confirmDownloaded: vi.fn().mockResolvedValue(undefined),
    downloadCopy: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    refreshChanges: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

/** The vault session, and the toasts that tell how an action went. */
export function WithVault({
  ctx,
  children,
}: {
  ctx: VaultContextValue;
  children: ReactNode;
}): ReactElement {
  return (
    <VaultContext.Provider value={ctx}>
      {children}
      <Toaster />
    </VaultContext.Provider>
  );
}

/** Renders a part of the app inside an open vault, whose contents come from `fakeApi`. */
export function renderInVault(ui: ReactElement, overrides: Partial<VaultContextValue> = {}) {
  const ctx = makeVaultCtx(overrides);
  return render(ui, {
    wrapper: ({ children }) => (
      <WithVault ctx={ctx}>
        <VaultDataProvider>{children}</VaultDataProvider>
      </WithVault>
    ),
  });
}
