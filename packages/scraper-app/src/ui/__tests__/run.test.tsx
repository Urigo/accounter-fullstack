// @vitest-environment happy-dom

import { render, screen, waitFor, act } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Run } from '../screens/run.js';
import { useRunSocket } from '../lib/ws.js';

function RunWithSocket(props: { onNavigateAccounts?: () => void }) {
  const socket = useRunSocket();
  return <Run {...socket} {...props} />;
}

// ── WebSocket mock ────────────────────────────────────────────────────────────

type MessageHandler = (event: { data: string }) => void;

let wsInstance: MockWs | null = null;

class MockWs {
  readyState = WebSocket.OPEN;
  onmessage: MessageHandler | null = null;
  sent: unknown[] = [];

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {}

  /** Push a server message into the component */
  push(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

beforeEach(() => {
  wsInstance = new MockWs();
  const MockWebSocketCtor = function MockWebSocketCtor() {
    return wsInstance;
  };
  MockWebSocketCtor.OPEN = 1;
  MockWebSocketCtor.CONNECTING = 0;
  MockWebSocketCtor.CLOSING = 2;
  MockWebSocketCtor.CLOSED = 3;
  vi.stubGlobal('WebSocket', MockWebSocketCtor);
  // Stub fetch → empty sources list
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => [] }) as Response),
  );
});

afterEach(() => {
  wsInstance = null;
  vi.unstubAllGlobals();
});

function ws(): MockWs {
  if (!wsInstance) throw new Error('no ws');
  return wsInstance;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function push(msg: object) {
  act(() => ws().push(msg));
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Run screen', () => {
  it('"Run" button fires run-start message', async () => {
    // provide one source so the button is not disabled due to no selection
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => [{ id: 'src-1', type: 'poalim', userCode: 'u', password: 'p' }],
      }) as Response),
    );

    render(<RunWithSocket />);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^run$/i })).toBeTruthy());

    await userEvent.click(screen.getByRole('button', { name: /^run$/i }));

    expect(ws().sent).toContainEqual(
      expect.objectContaining({ type: 'run-start', sourceIds: ['src-1'] }),
    );
  });

  it('"Last N months" starts from the Settings default and is what run-start sends', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11));
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) =>
          ({
            ok: true,
            json: async () =>
              url === '/api/vault/settings'
                ? { defaultDateRangeMonths: 24 }
                : [{ id: 'src-1', type: 'leumi', username: 'u', password: 'p' }],
          }) as Response,
      ),
    );

    try {
      render(<RunWithSocket />);
      await waitFor(() =>
        expect((screen.getByLabelText('months') as HTMLInputElement).value).toBe('24'),
      );
      await waitFor(() => expect(screen.queryByRole('button', { name: /^run$/i })).toBeTruthy());

      await userEvent.click(screen.getByRole('button', { name: /^run$/i }));

      expect(ws().sent).toContainEqual(
        // 24 months back; the day can shift by one with the time zone (`toISOString`).
        expect.objectContaining({ type: 'run-start', dateFrom: expect.stringMatching(/^2024-12-1[01]$/) }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('task-pending → task-running → TaskRow shows correct states', async () => {
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-pending', sourceId: 'src-1' });
    await waitFor(() => expect(screen.getAllByText(/pending/i).length).toBeGreaterThan(0));

    push({ type: 'task-running', sourceId: 'src-1' });
    // The badge text contains "Running…" (with ellipsis), distinct from the button "Running…"
    await waitFor(() => expect(screen.getAllByText(/running/i).length).toBeGreaterThan(0));
  });

  it('task-done → TaskRow shows green with counts', async () => {
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-pending', sourceId: 'src-1' });
    push({ type: 'task-done', sourceId: 'src-1', inserted: 5, skipped: 2, insertedIds: [] });

    await waitFor(() => {
      expect(screen.getByText(/done/i)).toBeTruthy();
      expect(screen.getByText(/5 new/i)).toBeTruthy();
      expect(screen.getByText(/2 skipped/i)).toBeTruthy();
    });
  });

  it('task-error → TaskRow shows red with message', async () => {
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-pending', sourceId: 'src-1' });
    push({ type: 'task-error', sourceId: 'src-1', message: 'Login failed' });

    await waitFor(() => {
      expect(screen.getByText(/error/i)).toBeTruthy();
    });
    // The message is shown as soon as the task fails, without opening anything.
    expect(screen.getByRole('alert').textContent).toContain('Login failed');
  });

  it('task-error → shows the plain message and logs the full error to the console only', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-pending', sourceId: 'src-1' });
    push({
      type: 'task-error',
      sourceId: 'src-1',
      message: "The website didn't reach the expected page in time.",
      technical: 'TimeoutError: locator.click: Timeout 30000ms exceeded.\nCall log: ...',
    });

    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toContain("The website didn't reach the expected page in time.");
    expect(alert).toContain('developer console');
    expect(alert).not.toContain('locator.click');
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]!.join(' ')).toContain(
      'TimeoutError: locator.click: Timeout 30000ms exceeded.',
    );
  });

  it('task-error for accounts not set up → keeps the steps and re-runs only that source', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () =>
          url === '/api/vault/settings'
            ? { accounterWebUrl: 'http://localhost:3001' }
            : [
                { id: 'src-1', type: 'leumi', username: 'u', password: 'p' },
                { id: 'src-2', type: 'poalim', userCode: 'u', password: 'p' },
              ],
      }) as Response),
    );

    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-pending', sourceId: 'src-1' });
    push({
      type: 'task-accounts-found',
      sourceId: 'src-1',
      accounts: [{ accountNumber: '111', branchNumber: 800, bankNumber: 10 }],
    });
    push({
      type: 'task-error',
      sourceId: 'src-1',
      message: '1 account is not set up in Accounter for this business.',
      missingAccounts: [{
        businessId: 'biz-1',
        accounts: [
          {
            type: 'BANK_ACCOUNT',
            number: '222',
            bankNumber: 10,
            branchNumber: null,
            currencies: ['ILS'],
            suggestedName: 'Leumi 222',
            reason: 'NOT_SET_UP',
          },
        ],
      }],
    });

    await waitFor(() =>
      expect(screen.getByRole('link', { name: /create in accounter/i }).getAttribute('href')).toContain(
        'http://localhost:3001/businesses/biz-1?',
      ),
    );
    // The account that was found before the error is still listed.
    expect(screen.getByRole('button', { name: /accounts \(1\)/i })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /run this source again/i }));
    expect(ws().sent).toContainEqual(
      expect.objectContaining({ type: 'run-start', sourceIds: ['src-1'] }),
    );
  });

  it('task-accounts-pending → pauses with the accounts; check again and cancel answer the server', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () =>
          url === '/api/vault/settings'
            ? { accounterWebUrl: 'http://localhost:3001' }
            : [{ id: 'src-1', type: 'leumi', username: 'u', password: 'p' }],
      }) as Response),
    );
    const onNavigateAccounts = vi.fn();
    render(<RunWithSocket onNavigateAccounts={onNavigateAccounts} />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-running', sourceId: 'src-1' });
    push({
      type: 'task-accounts-found',
      sourceId: 'src-1',
      accounts: [{ accountNumber: '111', branchNumber: 800, bankNumber: 10 }],
    });
    push({
      type: 'task-accounts-pending',
      sourceId: 'src-1',
      unknownAccounts: ['9999'],
      missingAccounts: [{
        businessId: 'biz-1',
        accounts: [
          {
            type: 'BANK_ACCOUNT',
            number: '111',
            bankNumber: 10,
            branchNumber: 800,
            currencies: ['ILS'],
            suggestedName: 'Leumi 111',
            reason: 'NOT_SET_UP',
          },
        ],
      }],
    });

    await waitFor(() => expect(screen.getByText('Needs accounts')).toBeTruthy());
    expect(screen.getByText(/9999/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /create in accounter/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /accounts \(1\)/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /run this source again/i })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /go to accounts tab/i }));
    expect(onNavigateAccounts).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /check again/i }));
    expect(ws().sent).toContainEqual({ type: 'accounts-recheck', sourceId: 'src-1' });
    expect(screen.getByRole('button', { name: /checking/i })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(ws().sent).toContainEqual({ type: 'accounts-cancel', sourceId: 'src-1' });

    push({ type: 'task-accounts-resolved', sourceId: 'src-1' });
    await waitFor(() => expect(screen.getByText('Running…')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /check again/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /create in accounter/i })).toBeNull();
  });

  it('task-restatements-pending → asks which to update; apply answers the server', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () =>
          url === '/api/vault/settings'
            ? {}
            : [{ id: 'src-1', type: 'otsar-hahayal', username: 'u', password: 'p' }],
      }) as Response),
    );
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-running', sourceId: 'src-1' });
    push({
      type: 'task-restatements-pending',
      sourceId: 'src-1',
      restatements: [
        { id: 'r1', changedFields: [{ field: 'date', oldValue: '2026-01-02', newValue: '2026-01-01' }] },
      ],
    });

    await waitFor(() => expect(screen.getByText('Needs review')).toBeTruthy());
    await userEvent.click(screen.getByRole('button', { name: /apply/i }));
    expect(ws().sent).toContainEqual({
      type: 'restatements-submit',
      sourceId: 'src-1',
      updateIds: ['r1'],
    });

    push({ type: 'task-restatements-resolved', sourceId: 'src-1' });
    await waitFor(() => expect(screen.getByText('Running…')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /skip all/i })).toBeNull();
  });

  it('run-error → says why the run did not start, until the next try', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => [{ id: 'src-1', type: 'poalim', userCode: 'u', password: 'p' }],
      }) as Response),
    );
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'run-error', message: 'There is nowhere to upload to yet.' });
    expect(screen.getByRole('alert').textContent).toBe('There is nowhere to upload to yet.');

    await userEvent.click(screen.getByRole('button', { name: /^run$/i }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('task-notice → shown in the source\'s section', async () => {
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-pending', sourceId: 'src-1' });
    push({
      type: 'task-notice',
      sourceId: 'src-1',
      message: 'This bank serves 36 months back at most: read from 2023-12-12 instead of 2022-01-01.',
    });

    await waitFor(() => expect(screen.getByText(/serves 36 months back at most/)).toBeTruthy());
  });

  it('"Last N months" accepts more than 24: each source applies its own limit', async () => {
    render(<RunWithSocket />);
    const input = (await waitFor(() => screen.getByLabelText('months'))) as HTMLInputElement;

    expect(input.max).toBe('');
  });

  it('task-blocked → TaskRow shows yellow with account IDs', async () => {
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({
      type: 'task-blocked',
      sourceId: 'src-1',
      sourceType: 'poalim',
      unknownAccounts: ['ACC-001', 'ACC-002'],
    });

    await waitFor(() => {
      expect(screen.getByText(/blocked/i)).toBeTruthy();
      expect(screen.getByText(/ACC-001/)).toBeTruthy();
      expect(screen.getByText(/ACC-002/)).toBeTruthy();
    });
  });

  it('otp-required → OtpModal appears; submit closes modal and sends otp-submit', async () => {
    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    push({ type: 'task-pending', sourceId: 'src-1' });
    push({ type: 'otp-required', sourceId: 'src-1' });

    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());

    await userEvent.type(screen.getByLabelText(/otp code/i), '123456');
    await userEvent.click(screen.getByRole('button', { name: /submit otp/i }));

    expect(ws().sent).toContainEqual({ type: 'otp-submit', sourceId: 'src-1', otp: '123456' });
  });

  it('run-complete → summary panel renders; Run button re-enabled', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => [{ id: 'src-1', type: 'poalim', userCode: 'u', password: 'p' }],
      }) as Response),
    );

    render(<RunWithSocket />);
    await waitFor(() => screen.getByRole('button', { name: /^run$/i }));

    // Simulate a running state then completion
    push({ type: 'task-pending', sourceId: 'src-1' });
    push({ type: 'task-running', sourceId: 'src-1' });
    push({ type: 'task-done', sourceId: 'src-1', inserted: 3, skipped: 1, insertedIds: [] });
    push({ type: 'run-complete', totalInserted: 3, totalSkipped: 1, errors: 0 });

    await waitFor(() => {
      expect(screen.getByRole('region', { name: /run summary/i })).toBeTruthy();
    });

    // Run button should be enabled again
    const runBtn = screen.getByRole('button', { name: /^run$/i });
    expect((runBtn as HTMLButtonElement).disabled).toBe(false);
  });
});
