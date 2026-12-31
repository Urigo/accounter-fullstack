// @vitest-environment happy-dom

import { act, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BusinessSummary, VaultChanges } from '../../shared/types.js';
import { App } from '../app.js';
import { vaultEvents } from '../lib/api.js';

const CLEAN: VaultChanges = { dirty: false, neverSaved: false, items: [] };

beforeEach(() => {
  class SilentSocket {
    static readonly OPEN = 1;
    static readonly CONNECTING = 0;
    readyState = 1;
    close() {}
    send() {}
  }
  vi.stubGlobal('WebSocket', SilentSocket);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App — businesses of a vault from before they had names', () => {
  it('asks Accounter once what an unnamed business is called', async () => {
    let businesses: BusinessSummary[] = [
      { id: 'biz-1', name: 'Your Accounter business', keyHint: 'aaaa' },
      { id: 'biz-2', name: 'Private Ltd', accounterId: 'acc-biz-2', keyHint: 'bbbb' },
    ];
    const checks: string[] = [];
    const answers: Record<string, () => unknown> = {
      '/api/vault/status': () => ({
        state: 'unlocked',
        sessionId: 's1',
        origin: 'opened',
        fileName: 'mine.vault',
        changes: CLEAN,
      }),
      '/api/vault/changes': () => CLEAN,
      '/api/vault/settings': () => ({}),
      '/api/vault/sources': () => [],
      '/api/vault/businesses': () => businesses,
      '/api/vault/businesses/biz-1/check': () => {
        checks.push('biz-1');
        businesses = businesses.map(b =>
          b.id === 'biz-1' ? { ...b, name: 'Example Ltd', accounterId: 'acc-biz-1' } : b,
        );
        return { ok: true, latencyMs: 1 };
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const answer = answers[url];
        if (!answer) throw new Error(`Unexpected request: ${url}`);
        return { ok: true, json: async () => answer() } as Response;
      }),
    );

    render(<App />);
    await waitFor(() => expect(checks).toEqual(['biz-1']));

    await userEvent.click(await screen.findByRole('tab', { name: 'Config' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Businesses' }));
    expect(await screen.findByText('Example Ltd')).toBeTruthy();

    // Later changes to the vault read the list again, without asking again.
    await act(async () => void vaultEvents.dispatchEvent(new Event('vault-changed')));
    expect(checks).toEqual(['biz-1']);
  });
});
