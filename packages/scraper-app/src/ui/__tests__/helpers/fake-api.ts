import { vi } from 'vitest';
import type { Settings } from '../../../server/vault.js';
import type { BusinessSummary, RunRecord, VaultChanges } from '../../../shared/types.js';
import type { VaultAccount } from '../../lib/api.js';
import type { SourceConfig } from '../../lib/source-types.js';

export const EXAMPLE: BusinessSummary = {
  id: 'biz-1',
  name: 'Example Ltd',
  accounterId: 'acc-biz-1',
  keyHint: 'aaaa',
};
export const PRIVATE: BusinessSummary = {
  id: 'biz-2',
  name: 'Private Ltd',
  accounterId: 'acc-biz-2',
  keyHint: 'bbbb',
};

export const SETTINGS: Settings = {
  showBrowser: false,
  concurrentScraping: true,
  defaultDateRangeMonths: 3,
  persistHistory: false,
  historyFilePath: './history.json',
};

const CLEAN: VaultChanges = { dirty: false, neverSaved: false, items: [] };

export type FakeVault = {
  sources: SourceConfig[];
  accounts: VaultAccount[];
  businesses: BusinessSummary[];
  settings: Settings;
  history: { records: RunRecord[]; persisted: boolean };
};

type Body = Record<string, unknown>;
type Answer = (body: Body, id: string) => unknown;

/** An answer that refuses the request, with the reason the server gives. */
export class Refusal {
  constructor(
    readonly status: number,
    readonly error: string,
  ) {}
}

/**
 * Stands in for the app's server: it holds an open vault and changes it as the routes do. What
 * depends on Accounter (whose an API key is, say) the test answers itself, with `answers`, by
 * `METHOD path`. A request nobody answers fails the test that sent it.
 */
export function fakeApi(initial: Partial<FakeVault> = {}, answers: Record<string, Answer> = {}) {
  const vault: FakeVault = {
    sources: [],
    accounts: [],
    businesses: [],
    settings: SETTINGS,
    history: { records: [], persisted: true },
    ...initial,
  };
  /** The requests that change something, in the order they came. */
  const writes: { request: string; body: Body }[] = [];

  const routes: Record<string, Answer> = {
    'GET /api/history': () => vault.history,
    'GET /api/vault/status': () => ({
      state: 'unlocked',
      sessionId: 'session-1',
      origin: 'opened',
      fileName: 'mine.vault',
      changes: CLEAN,
    }),
    'GET /api/vault/changes': () => CLEAN,

    'GET /api/vault/sources': () => vault.sources,
    'POST /api/vault/sources': body => {
      vault.sources = [...vault.sources, { ...body, id: 'src-new' } as SourceConfig];
      return vault.sources;
    },
    'PUT /api/vault/sources/:id': (body, id) => {
      vault.sources = vault.sources.map(s =>
        s.id === id ? ({ ...s, ...body } as SourceConfig) : s,
      );
      return vault.sources;
    },
    'DELETE /api/vault/sources/:id': (_, id) => {
      vault.sources = vault.sources.filter(s => s.id !== id);
      return vault.sources;
    },

    'GET /api/vault/accounts': () => vault.accounts,
    'PUT /api/vault/accounts/:id': (body, id) => {
      vault.accounts = vault.accounts.map(account => {
        if (account.id !== id) return account;
        const { businessId: _previous, ...rest } = account;
        return { ...rest, ...body } as VaultAccount;
      });
      return vault.accounts;
    },
    'DELETE /api/vault/accounts/:id': (_, id) => {
      vault.accounts = vault.accounts.filter(a => a.id !== id);
      return vault.accounts;
    },

    'GET /api/vault/businesses': () => vault.businesses,
    'DELETE /api/vault/businesses/:id': (_, id) => {
      vault.businesses = vault.businesses.filter(b => b.id !== id);
      return vault.businesses;
    },

    'GET /api/vault/settings': () => vault.settings,
    'PUT /api/vault/settings': body => {
      vault.settings = { ...vault.settings, ...body };
      return vault.settings;
    },
  };

  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const request = `${method} ${path}`;
    const body = init?.body ? (JSON.parse(init.body as string) as Body) : {};
    if (method !== 'GET') writes.push({ request, body });

    const id = path.split('/').at(-1)!;
    const answer =
      answers[request] ??
      routes[request] ??
      routes[`${method} ${path.slice(0, -id.length)}:id`];
    if (!answer) throw new Error(`Nobody answers ${request}`);
    const result = await answer(body, id);
    // Such a change is answered with the list it leads to, which is what the vault then holds.
    if (method !== 'GET' && path.startsWith('/api/vault/businesses') && Array.isArray(result)) {
      vault.businesses = result as BusinessSummary[];
    }
    return result instanceof Refusal
      ? new Response(JSON.stringify({ error: result.error }), { status: result.status })
      : new Response(JSON.stringify(result));
  });
  vi.stubGlobal('fetch', fetchMock);

  return { vault, writes, fetchMock };
}
