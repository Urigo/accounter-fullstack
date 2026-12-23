// @vitest-environment happy-dom

import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SourcesTab } from '../screens/config/sources-tab.js';
import type { SourceConfig } from '../screens/config/source-types.js';
import { clearServerToken } from '../lib/api.js';
import { stubFetch } from './helpers/fetch.js';

function mockFetch(sources: SourceConfig[]) {
  const fetchMock = stubFetch(async (url: string, options?: RequestInit) => {
    const method = options?.method ?? 'GET';

    if (method === 'GET') {
      return { ok: true, json: async () => sources } as Response;
    }

    if (method === 'POST') {
      const body = JSON.parse(options!.body as string) as Partial<SourceConfig>;
      const added = { ...body, id: 'new-id-1' } as SourceConfig;
      sources = [...sources, added];
      return { ok: true, json: async () => sources } as Response;
    }

    if (method === 'PUT') {
      const id = (url as string).split('/').pop()!;
      const patch = JSON.parse(options!.body as string) as Partial<SourceConfig>;
      sources = sources.map(s => (s.id === id ? ({ ...s, ...patch } as SourceConfig) : s));
      return { ok: true, json: async () => sources } as Response;
    }

    if (method === 'DELETE') {
      const id = (url as string).split('/').pop()!;
      sources = sources.filter(s => s.id !== id);
      return { ok: true, json: async () => sources } as Response;
    }

    return { ok: false, json: async () => ({}) } as Response;
  });

  return fetchMock;
}

beforeEach(() => {
  mockFetch([]);
});

afterEach(() => {
  clearServerToken();
  vi.unstubAllGlobals();
});

describe('SourcesTab', () => {
  it('renders empty state message', async () => {
    render(<SourcesTab />);
    await waitFor(() => {
      expect(screen.getByText(/no sources configured/i)).toBeTruthy();
    });
  });

  it('renders a list of existing sources', async () => {
    const sources: SourceConfig[] = [
      { id: 's1', type: 'poalim', userCode: 'u1', password: 'p1', nickname: 'My Poalim' },
    ];
    vi.unstubAllGlobals();
    mockFetch(sources);

    render(<SourcesTab />);
    await waitFor(() => {
      expect(screen.getByText(/My Poalim/)).toBeTruthy();
    });
  });

  it('opens add form when Add Source is clicked', async () => {
    render(<SourcesTab />);
    await waitFor(() => screen.getByText(/no sources/i));

    await userEvent.click(screen.getByRole('button', { name: /add source/i }));
    expect(screen.getByRole('button', { name: /save/i })).toBeTruthy();
  });

  it('adds a poalim source via form submission', async () => {
    render(<SourcesTab />);
    await waitFor(() => screen.getByText(/no sources/i));

    await userEvent.click(screen.getByRole('button', { name: /add source/i }));

    await userEvent.type(screen.getByLabelText(/user code/i), 'user123');
    await userEvent.type(screen.getByLabelText(/^password/i), 'pass456');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^save$/i })).toBeNull();
    });
  });

  it('adds a payoneer source, explaining the verification step', async () => {
    const fetchMock = mockFetch([]);
    render(<SourcesTab />);
    await waitFor(() => screen.getByText(/no sources/i));

    await userEvent.selectOptions(screen.getByLabelText('Source type'), 'payoneer');
    await userEvent.click(screen.getByRole('button', { name: /add source/i }));

    expect(screen.getByText(/verification code/i)).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/email/i), 'someone@example.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'pass456');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^save$/i })).toBeNull();
    });
    const post = fetchMock.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(post![1]!.body as string)).toMatchObject({
      type: 'payoneer',
      username: 'someone@example.com',
      password: 'pass456',
    });
  });

  it('flags a browser profile folder that is not a full path and does not save it', async () => {
    const fetchMock = mockFetch([]);
    render(<SourcesTab />);
    await waitFor(() => screen.getByText(/no sources/i));

    await userEvent.selectOptions(screen.getByLabelText('Source type'), 'payoneer');
    await userEvent.click(screen.getByRole('button', { name: /add source/i }));
    await userEvent.type(screen.getByLabelText(/email/i), 'someone@example.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'pass456');
    await userEvent.type(screen.getByLabelText(/browser profile folder/i), 'Users/me/profile');

    expect(screen.getByRole('alert').textContent).toMatch(/not a full path/);
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);

    await userEvent.clear(screen.getByLabelText(/browser profile folder/i));
    await userEvent.type(screen.getByLabelText(/browser profile folder/i), '~/.accounter/p');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("shows the server's reason when it refuses a source", async () => {
    vi.unstubAllGlobals();
    stubFetch(async (_url: string, options?: RequestInit) =>
      (options?.method ?? 'GET') === 'GET'
        ? ({ ok: true, json: async () => [] } as Response)
        : ({
            ok: false,
            status: 400,
            json: async () => ({ error: 'Browser profile folder is inside the checkout.' }),
          } as Response),
    );
    render(<SourcesTab />);
    await waitFor(() => screen.getByText(/no sources/i));

    await userEvent.selectOptions(screen.getByLabelText('Source type'), 'payoneer');
    await userEvent.click(screen.getByRole('button', { name: /add source/i }));
    await userEvent.type(screen.getByLabelText(/email/i), 'someone@example.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'pass456');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.getByText('Browser profile folder is inside the checkout.')).toBeTruthy();
    });
  });

  it('opens edit form with existing values', async () => {
    const sources: SourceConfig[] = [
      { id: 's1', type: 'max', username: 'maxuser', password: 'pw', nickname: 'Max Account' },
    ];
    vi.unstubAllGlobals();
    mockFetch(sources);

    render(<SourcesTab />);
    await waitFor(() => screen.getByText(/Max Account/));

    await userEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect((screen.getByLabelText(/username/i) as HTMLInputElement).value).toBe('maxuser');
  });

  it('deletes a source when Delete is clicked', async () => {
    const sources: SourceConfig[] = [
      { id: 's1', type: 'max', username: 'maxuser', password: 'pw' },
    ];
    vi.unstubAllGlobals();
    mockFetch(sources);

    render(<SourcesTab />);
    await waitFor(() => screen.getByRole('button', { name: /^delete$/i }));

    await userEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    await waitFor(() => screen.getByRole('button', { name: /confirm delete/i }));
    await userEvent.click(screen.getByRole('button', { name: /confirm delete/i }));

    await waitFor(() => {
      expect(screen.getByText(/no sources/i)).toBeTruthy();
    });
  });

  it('closes form on Cancel', async () => {
    render(<SourcesTab />);
    await waitFor(() => screen.getByText(/no sources/i));

    await userEvent.click(screen.getByRole('button', { name: /add source/i }));
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(screen.queryByRole('button', { name: /^save$/i })).toBeNull();
  });
});
