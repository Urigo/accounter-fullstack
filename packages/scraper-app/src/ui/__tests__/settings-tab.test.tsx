// @vitest-environment happy-dom

import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsTab } from '../screens/config/settings-tab.js';
import { clearServerToken } from '../lib/api.js';
import { stubFetch } from './helpers/fetch.js';

const DEFAULT_SETTINGS = {
  showBrowser: false,
  concurrentScraping: true,
  persistHistory: false,
  historyFilePath: './history.json',
};

function mockFetch(settings: typeof DEFAULT_SETTINGS & { accounterWebUrl?: string } = DEFAULT_SETTINGS) {
  let current = { ...settings };
  const fetchMock = stubFetch(async (url: string, options?: RequestInit) => {
    if (url === '/api/vault/settings') {
      if (!options || options.method !== 'PUT') {
        return { ok: true, json: async () => ({ ...current }) } as Response;
      }
      const patch = JSON.parse(options.body as string) as typeof current;
      current = { ...current, ...patch };
      return { ok: true, json: async () => ({ ...current }) } as Response;
    }
    return { ok: false, json: async () => ({}) } as Response;
  });
  return fetchMock;
}

beforeEach(() => {
  mockFetch();
});

afterEach(() => {
  clearServerToken();
  vi.unstubAllGlobals();
});

describe('SettingsTab', () => {
  it('renders boolean toggles', async () => {
    render(<SettingsTab />);
    await waitFor(() => screen.getByLabelText(/show browser/i));
    expect(screen.getByLabelText(/show browser/i)).toBeTruthy();
    expect(screen.queryByLabelText(/bank of israel/i)).toBeNull();
    expect(screen.getByLabelText(/scrape different banks at the same time/i)).toBeTruthy();
  });

  it('renders the date range field', async () => {
    render(<SettingsTab />);
    await waitFor(() => screen.getByLabelText(/default date range/i));
  });

  it('keeps run history off by default and hides the file path', async () => {
    render(<SettingsTab />);
    await waitFor(() => screen.getByLabelText(/save run history to a file/i));
    expect((screen.getByLabelText(/save run history to a file/i) as HTMLInputElement).checked).toBe(
      false,
    );
    expect(screen.queryByLabelText(/history file path/i)).toBeNull();
  });

  it('opting in to run history saves the setting and shows the file path', async () => {
    const fetchMock = mockFetch();
    render(<SettingsTab />);
    await waitFor(() => screen.getByLabelText(/save run history to a file/i));
    await userEvent.click(screen.getByLabelText(/save run history to a file/i));

    expect(screen.getByLabelText(/history file path/i)).toBeTruthy();
    await waitFor(() => {
      const bodies = fetchMock.mock.calls
        .filter(([, opts]) => (opts as RequestInit | undefined)?.method === 'PUT')
        .map(([, opts]) => JSON.parse((opts as RequestInit).body as string) as Record<string, unknown>);
      expect(bodies).toContainEqual({ persistHistory: true });
    });
  });

  it('auto-saves on toggle change', async () => {
    const fetchMock = mockFetch();
    render(<SettingsTab />);
    await waitFor(() => screen.getByLabelText(/show browser/i));

    await userEvent.click(screen.getByLabelText(/show browser/i));

    await waitFor(() => {
      const putCalls = fetchMock.mock.calls.filter(
        ([, opts]) => (opts as RequestInit | undefined)?.method === 'PUT',
      );
      expect(putCalls.length).toBeGreaterThan(0);
      const body = JSON.parse(putCalls[0][1]!.body as string) as { showBrowser: boolean };
      expect(body.showBrowser).toBe(true);
    });
  });

  it('saves the Accounter web app address, and refuses one that is not http(s)', async () => {
    const fetchMock = mockFetch();
    render(<SettingsTab />);
    const field = await waitFor(() => screen.getByLabelText(/accounter web app address/i));
    const puts = () =>
      fetchMock.mock.calls
        .filter(([, opts]) => (opts as RequestInit | undefined)?.method === 'PUT')
        .map(([, opts]) => JSON.parse((opts as RequestInit).body as string) as object);

    await userEvent.type(field, 'ftp://nope');
    await userEvent.tab();
    expect(screen.getByRole('alert').textContent).toMatch(/http:\/\/ or https:\/\//);
    expect(puts()).toEqual([]);

    await userEvent.clear(field);
    await userEvent.type(field, 'http://localhost:3001');
    await userEvent.tab();
    await waitFor(() => expect(puts()).toEqual([{ accounterWebUrl: 'http://localhost:3001' }]));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears the address error when the saved address is typed back in', async () => {
    const fetchMock = mockFetch({ ...DEFAULT_SETTINGS, accounterWebUrl: 'http://localhost:3001' });
    render(<SettingsTab />);
    const field = await waitFor(() => screen.getByLabelText(/accounter web app address/i));

    await userEvent.clear(field);
    await userEvent.type(field, 'nope');
    await userEvent.tab();
    expect(screen.getByRole('alert')).toBeDefined();

    await userEvent.clear(field);
    await userEvent.type(field, 'http://localhost:3001');
    await userEvent.tab();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([, opts]) => (opts as RequestInit | undefined)?.method === 'PUT'),
    ).toEqual([]);
  });

  it('reflects initial values from the server', async () => {
    mockFetch({ ...DEFAULT_SETTINGS, showBrowser: true });
    render(<SettingsTab />);
    await waitFor(() => {
      expect((screen.getByLabelText(/show browser/i) as HTMLInputElement).checked).toBe(true);
    });
  });

  it('no longer offers a vault file location', async () => {
    render(<SettingsTab />);
    await waitFor(() => screen.getByLabelText(/show browser/i));
    expect(screen.queryByLabelText(/vault file path/i)).toBeNull();
  });
});
