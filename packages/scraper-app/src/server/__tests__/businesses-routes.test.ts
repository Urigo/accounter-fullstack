import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BusinessSummary, VaultChanges } from '../../shared/types.js';
import { registerVaultRoutes } from '../vault-routes.js';
import { closeVault, createVault, getVault, openVault } from '../vault-store.js';
import { defaultVault, encryptVault, type AccountRecord } from '../vault.js';

const { checkApiKey } = vi.hoisted(() => ({
  checkApiKey: vi.fn<typeof import('../graphql/check-api-key.js').checkApiKey>(),
}));
vi.mock('../graphql/check-api-key.js', () => ({ checkApiKey }));

const PASSWORD = 'test-password-123';
const SERVER_URL = 'http://localhost:4000/graphql';
const URL = '/api/vault/businesses';

const EXAMPLE = { accounterId: 'a-1', name: 'Example Ltd' };
const SECOND = { accounterId: 'a-2', name: 'Second Ltd' };

const account = (accountNumber: string, decision: Partial<AccountRecord>): AccountRecord => ({
  id: `rec-${accountNumber}`,
  sourceId: 'poalim-1',
  sourceType: 'poalim',
  accountNumber,
  status: 'accepted',
  ...decision,
});

let app: FastifyInstance;

const accepts = (business?: { accounterId: string; name?: string }) =>
  checkApiKey.mockResolvedValue({ ok: true, latencyMs: 7, ...(business && { business }) });

const add = (payload: object) => app.inject({ method: 'POST', url: URL, payload });
const edit = (id: string, payload: object) =>
  app.inject({ method: 'PUT', url: `${URL}/${id}`, payload });
const changes = async (): Promise<VaultChanges> =>
  (await app.inject({ method: 'GET', url: '/api/vault/changes' })).json();

/** Opens a vault with one business the app already knows by name. */
async function openWithExample(records: AccountRecord[] = []) {
  const vault = defaultVault();
  vault.settings.serverUrl = SERVER_URL;
  vault.businesses.push({ id: 'biz-1', apiKey: 'key-one-1111', ...EXAMPLE });
  vault.accountRecords.push(...records);
  await openVault(await encryptVault(vault, PASSWORD), PASSWORD, 'mine.vault');
}

beforeEach(async () => {
  checkApiKey.mockReset();
  app = Fastify();
  await registerVaultRoutes(app);
  await app.ready();
});

afterEach(async () => {
  closeVault();
  await app.close();
});

describe('GET /api/vault/businesses', () => {
  it('lists the businesses without their keys', async () => {
    await openWithExample();
    const res = await app.inject({ method: 'GET', url: URL });
    expect(res.json()).toEqual([{ id: 'biz-1', ...EXAMPLE, keyHint: '1111' }]);
    expect(res.body).not.toContain('key-one');
  });

  it('answers 401 while the vault is locked, as every other route here does', async () => {
    const answers = await Promise.all([
      app.inject({ method: 'GET', url: URL }),
      add({ apiKey: 'k' }),
      edit('biz-1', { name: 'x' }),
      app.inject({ method: 'DELETE', url: `${URL}/biz-1` }),
      app.inject({ method: 'POST', url: `${URL}/biz-1/check` }),
    ]);
    expect(answers.map(a => a.statusCode)).toEqual([401, 401, 401, 401, 401]);
    expect(checkApiKey).not.toHaveBeenCalled();
  });
});

describe('POST /api/vault/businesses', () => {
  it('adds a business by its key alone, named as Accounter names it', async () => {
    await openWithExample();
    accepts(SECOND);
    const res = await add({ apiKey: '  key-two-2222 ' });

    expect(res.statusCode).toBe(201);
    expect(checkApiKey).toHaveBeenCalledWith(SERVER_URL, 'key-two-2222');
    expect(res.json()).toEqual([
      { id: 'biz-1', ...EXAMPLE, keyHint: '1111' },
      { id: expect.any(String), ...SECOND, keyHint: '2222' },
    ]);
    expect((await changes()).items).toMatchObject([
      { section: 'businesses', kind: 'added', label: 'Second Ltd' },
    ]);
  });

  it('asks for a name only when Accounter does not give one', async () => {
    await openWithExample();
    accepts();
    const unnamed = await add({ apiKey: 'key-two-2222' });
    expect(unnamed.statusCode).toBe(400);
    expect(unnamed.json()).toEqual({ error: 'name-needed' });

    const named = await add({ apiKey: 'key-two-2222', name: 'My other business' });
    expect(named.statusCode).toBe(201);
    expect((named.json() as BusinessSummary[])[1]).toMatchObject({ name: 'My other business' });
  });

  it('adds nothing for a key Accounter refuses', async () => {
    await openWithExample();
    checkApiKey.mockResolvedValue({ ok: false, latencyMs: 1, error: 'not this one' });
    const res = await add({ apiKey: 'wrong' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'not this one' });
    expect(getVault().businesses).toHaveLength(1);
  });

  it('adds no business twice, by the same key or another key of it', async () => {
    await openWithExample();
    accepts(EXAMPLE);
    for (const apiKey of ['key-one-1111', 'another-key-of-it']) {
      const res = await add({ apiKey });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toContain('Example Ltd');
    }
    expect(getVault().businesses).toHaveLength(1);
  });

  it('needs the server address first', async () => {
    createVault(PASSWORD);
    const res = await add({ apiKey: 'k' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('server address');
    expect(checkApiKey).not.toHaveBeenCalled();
  });

  it('does not add it to another vault, opened while Accounter was answering', async () => {
    await openWithExample();
    checkApiKey.mockImplementation(async () => {
      closeVault();
      createVault(PASSWORD, { serverUrl: SERVER_URL });
      return { ok: true, latencyMs: 1, business: SECOND };
    });
    expect((await add({ apiKey: 'key-two-2222' })).statusCode).toBe(409);
    expect(getVault().businesses).toEqual([]);
  });
});

describe('PUT /api/vault/businesses/:id', () => {
  it('replaces the key with another one of the same business', async () => {
    await openWithExample();
    accepts(EXAMPLE);
    const res = await edit('biz-1', { apiKey: 'rotated-9999' });
    expect(res.json()).toEqual([{ id: 'biz-1', ...EXAMPLE, keyHint: '9999' }]);
    expect(getVault().businesses[0]?.apiKey).toBe('rotated-9999');
  });

  it("refuses another business's key, which would send the accounts to its books", async () => {
    await openWithExample();
    accepts(SECOND);
    const res = await edit('biz-1', { apiKey: 'key-two-2222' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('Second Ltd');
    expect(getVault().businesses[0]?.apiKey).toBe('key-one-1111');
  });

  it('keeps the old key when Accounter refuses the new one', async () => {
    await openWithExample();
    checkApiKey.mockResolvedValue({ ok: false, latencyMs: 1, error: 'revoked' });
    expect((await edit('biz-1', { apiKey: 'wrong' })).json()).toEqual({ error: 'revoked' });
    expect(getVault().businesses[0]?.apiKey).toBe('key-one-1111');
  });

  it('answers 404 for a business the vault does not have', async () => {
    await openWithExample();
    expect((await edit('nope', { name: 'x' })).statusCode).toBe(404);
  });
});

describe('DELETE /api/vault/businesses/:id', () => {
  it('sends its accounts back to be decided on, and leaves the others alone', async () => {
    await openWithExample([
      account('600-1', { businessId: 'biz-1' }),
      account('600-2', { businessId: 'biz-2' }),
      account('600-3', { status: 'ignored' }),
    ]);
    accepts(SECOND);
    await add({ apiKey: 'key-two-2222' });
    const res = await app.inject({ method: 'DELETE', url: `${URL}/biz-1` });

    expect((res.json() as BusinessSummary[]).map(b => b.name)).toEqual(['Second Ltd']);
    expect(getVault().accountRecords).toEqual([
      expect.not.objectContaining({ businessId: expect.anything() }),
      account('600-2', { businessId: 'biz-2' }),
      account('600-3', { status: 'ignored' }),
    ]);
    expect(getVault().accountRecords[0]?.status).toBe('pending');
  });
});

describe('POST /api/vault/businesses/:id/check', () => {
  it('names a business that came from an older vault, without that being a change to save', async () => {
    const vault = defaultVault();
    Object.assign(vault.settings, { serverUrl: SERVER_URL, apiKey: 'old-key-0000' });
    await openVault(await encryptVault(vault, PASSWORD), PASSWORD, 'old.vault');
    const list = async (): Promise<BusinessSummary[]> =>
      (await app.inject({ method: 'GET', url: URL })).json();
    const [before] = await list();
    expect(before).toMatchObject({ name: 'Your Accounter business', keyHint: '0000' });

    accepts(EXAMPLE);
    const res = await app.inject({ method: 'POST', url: `${URL}/${before!.id}/check` });
    expect(res.json()).toEqual({ ok: true, latencyMs: 7 });
    expect(await list()).toEqual([{ id: before!.id, ...EXAMPLE, keyHint: '0000' }]);
    expect(await changes()).toEqual({ dirty: false, neverSaved: false, items: [] });
  });

  it('says what is wrong with a key that stopped working', async () => {
    await openWithExample();
    checkApiKey.mockResolvedValue({ ok: false, latencyMs: 3, error: 'revoked' });
    const res = await app.inject({ method: 'POST', url: `${URL}/biz-1/check` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: false, latencyMs: 3, error: 'revoked' });
  });
});
