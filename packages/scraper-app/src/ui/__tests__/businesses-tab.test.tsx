// @vitest-environment happy-dom

import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BusinessSummary } from '../../shared/types.js';
import { BusinessesTab } from '../screens/config/businesses-tab.js';

const EXAMPLE: BusinessSummary = {
  id: 'biz-1',
  name: 'Example Ltd',
  accounterId: 'acc-biz-1',
  keyHint: 'aaaa',
};
const ADDRESS = 'http://localhost:4000/graphql';

type Answer = { status?: number; body: unknown };
type Handler = (body: Record<string, unknown>) => Answer | Promise<Answer>;

/** A server that answers `METHOD path` with a handler, and records the requests that write. */
function mockServer(handlers: Record<string, Handler>, serverUrl = ADDRESS) {
  const writes: { request: string; body: unknown }[] = [];
  const all: Record<string, Handler> = {
    'GET /api/vault/settings': () => ({ body: { serverUrl } }),
    'PUT /api/vault/settings': body => ({ body }),
    ...handlers,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const request = `${init?.method ?? 'GET'} ${url}`;
      const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {};
      if (init?.method) writes.push({ request, body });
      const handler = all[request];
      if (!handler) throw new Error(`Unexpected request: ${request}`);
      const { status = 200, body: answer } = await handler(body);
      return { ok: status < 400, status, json: async () => answer } as Response;
    }),
  );
  return writes;
}

const keyInput = () => screen.getByLabelText<HTMLInputElement>(/api key of the business to add/i);
const addButton = () => screen.getByRole('button', { name: 'Add business' });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BusinessesTab', () => {
  it('lists the businesses, with the end of each key to tell them apart', async () => {
    mockServer({ 'GET /api/vault/businesses': () => ({ body: [EXAMPLE] }) });
    render(<BusinessesTab />);
    expect(await screen.findByText('Example Ltd')).toBeTruthy();
    expect(screen.getByText('API key ending aaaa')).toBeTruthy();
  });

  it('adds the business a key belongs to', async () => {
    let businesses: BusinessSummary[] = [];
    const writes = mockServer({
      'GET /api/vault/businesses': () => ({ body: businesses }),
      'POST /api/vault/businesses': () => {
        businesses = [EXAMPLE];
        return { status: 201, body: businesses };
      },
    });
    render(<BusinessesTab />);
    expect(await screen.findByText(/no businesses yet/i)).toBeTruthy();

    await userEvent.type(keyInput(), 'key-1');
    await userEvent.click(addButton());

    expect(await screen.findByText('Example Ltd')).toBeTruthy();
    expect(keyInput().value).toBe('');
    expect(writes).toEqual([
      { request: 'POST /api/vault/businesses', body: { apiKey: 'key-1' } },
    ]);
  });

  it('shows why a key was refused, and keeps it to correct', async () => {
    mockServer({
      'GET /api/vault/businesses': () => ({ body: [] }),
      'POST /api/vault/businesses': () => ({
        status: 400,
        body: { error: 'Accounter does not accept this API key.' },
      }),
    });
    render(<BusinessesTab />);
    await userEvent.type(keyInput(), 'wrong');
    await userEvent.click(addButton());

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Accounter does not accept this API key.',
    );
    expect(keyInput().value).toBe('wrong');
  });

  it('asks for a name only when Accounter gives none', async () => {
    const writes = mockServer({
      'GET /api/vault/businesses': () => ({ body: [] }),
      'POST /api/vault/businesses': ({ name }) =>
        name
          ? { status: 201, body: [EXAMPLE] }
          : { status: 400, body: { error: 'name-needed' } },
    });
    render(<BusinessesTab />);
    await userEvent.type(keyInput(), 'key-1');
    expect(screen.queryByLabelText('Name')).toBeNull();
    await userEvent.click(addButton());

    await userEvent.type(await screen.findByLabelText('Name'), 'Example Ltd');
    await userEvent.click(addButton());

    await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull());
    expect(writes.at(-1)?.body).toEqual({ apiKey: 'key-1', name: 'Example Ltd' });
  });

  it('saves an address typed just before the key is checked against it', async () => {
    let saveAddress = () => {};
    const writes = mockServer(
      {
        'GET /api/vault/businesses': () => ({ body: [] }),
        'PUT /api/vault/settings': body =>
          new Promise(resolve => {
            saveAddress = () => resolve({ body });
          }),
        'POST /api/vault/businesses': () => ({ status: 201, body: [EXAMPLE] }),
      },
      '',
    );
    render(<BusinessesTab />);
    await userEvent.type(keyInput(), 'key-1');
    await userEvent.type(screen.getByLabelText('Accounter server address'), ` ${ADDRESS}`);
    await userEvent.click(addButton());

    // Checked too early, the key would be refused for having no address.
    expect(writes).toEqual([
      { request: 'PUT /api/vault/settings', body: { serverUrl: ADDRESS } },
    ]);
    saveAddress();
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]?.request).toBe('POST /api/vault/businesses');
  });

  it('leaves the vault alone when the address did not change', async () => {
    const writes = mockServer({ 'GET /api/vault/businesses': () => ({ body: [] }) });
    render(<BusinessesTab />);
    await screen.findByDisplayValue(ADDRESS);
    await userEvent.click(screen.getByLabelText('Accounter server address'));
    await userEvent.tab();
    expect(writes).toEqual([]);
  });

  it('checks a key on request', async () => {
    const answers: Answer[] = [
      { body: { ok: true, latencyMs: 42 } },
      { body: { ok: false, error: 'Accounter does not accept this API key.' } },
    ];
    mockServer({
      'GET /api/vault/businesses': () => ({ body: [EXAMPLE] }),
      'POST /api/vault/businesses/biz-1/check': () => answers.shift()!,
    });
    render(<BusinessesTab />);

    await userEvent.click(await screen.findByRole('button', { name: 'Check Example Ltd' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Connected (42 ms)'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Check Example Ltd' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Accounter does not accept this API key.',
      ),
    );
  });

  it('replaces a key, unless it belongs to another business', async () => {
    const writes = mockServer({
      'GET /api/vault/businesses': () => ({ body: [EXAMPLE] }),
      'PUT /api/vault/businesses/biz-1': ({ apiKey }) =>
        apiKey === 'key-2'
          ? { body: [EXAMPLE] }
          : { status: 409, body: { error: 'This key belongs to Private Ltd.' } },
    });
    render(<BusinessesTab />);
    const replace = { name: 'Replace the API key of Example Ltd' };
    await userEvent.click(await screen.findByRole('button', replace));

    const newKey = screen.getByLabelText<HTMLInputElement>('New API key of Example Ltd');
    await userEvent.type(newKey, 'private-key');
    await userEvent.click(screen.getByRole('button', { name: 'Save key' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This key belongs to Private Ltd.');

    await userEvent.clear(newKey);
    await userEvent.type(newKey, 'key-2');
    await userEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await waitFor(() => expect(screen.queryByLabelText('New API key of Example Ltd')).toBeNull());
    expect(writes.at(-1)?.body).toEqual({ apiKey: 'key-2' });
  });

  it('removes a business once confirmed', async () => {
    let businesses = [EXAMPLE];
    const writes = mockServer({
      'GET /api/vault/businesses': () => ({ body: businesses }),
      'DELETE /api/vault/businesses/biz-1': () => {
        businesses = [];
        return { body: businesses };
      },
    });
    render(<BusinessesTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Example Ltd' }));
    expect(writes).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Remove business' }));
    expect(await screen.findByText(/no businesses yet/i)).toBeTruthy();
  });
});
