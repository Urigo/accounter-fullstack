import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultVault, encryptVault } from '../vault.js';
import { closeVault, getSessionInfo, openVault } from '../vault-store.js';
import { registerVaultRoutes } from '../vault-routes.js';
import { BUSINESS } from './helpers/business.js';

const PASSWORD = 'test-password-123';

let app: FastifyInstance;

beforeEach(async () => {

  const vault = defaultVault();
  vault.accountRecords.push({
    id: 'acc-1',
    sourceId: 'src-a',
    sourceType: 'poalim',
    accountNumber: '123456',
    branchNumber: '700',
    status: 'pending',
  });
  vault.businesses.push(BUSINESS, { id: 'biz-2', name: 'Second Ltd', apiKey: 'key-2' });
  await openVault(await encryptVault(vault, PASSWORD), PASSWORD, 'test.vault');

  app = Fastify();
  await registerVaultRoutes(app);
  await app.ready();
});

afterEach(async () => {
  closeVault();
  await app.close();
});

describe('GET /api/vault/accounts', () => {
  it('returns the pre-seeded account', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/vault/accounts' });
    expect(res.statusCode).toBe(200);
    const list = res.json() as Array<{ id: string; status: string }>;
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('acc-1');
    expect(list[0].status).toBe('pending');
  });

  it('returns 401 when vault is locked', async () => {
    closeVault();
    const res = await app.inject({ method: 'GET', url: '/api/vault/accounts' });
    expect(res.statusCode).toBe(401);
  });
});

describe('PUT /api/vault/accounts/:id', () => {
  const decide = (payload: Record<string, string>) =>
    app.inject({ method: 'PUT', url: '/api/vault/accounts/acc-1', payload });

  it('sends an account to a business, moves it to another, and forgets both once ignored', async () => {
    const first = (await decide({ status: 'accepted', businessId: BUSINESS.id })).json();
    expect(first).toEqual([expect.objectContaining({ status: 'accepted', businessId: 'biz-1' })]);

    const second = (await decide({ status: 'accepted', businessId: 'biz-2' })).json();
    expect(second).toEqual([expect.objectContaining({ status: 'accepted', businessId: 'biz-2' })]);

    const ignored = (await decide({ status: 'ignored' })).json() as object[];
    expect(ignored[0]).toMatchObject({ status: 'ignored' });
    expect(ignored[0]).not.toHaveProperty('businessId');
  });

  it('refuses to accept an account with no business, or one the vault does not have', async () => {
    expect((await decide({ status: 'accepted' })).statusCode).toBe(400);
    expect((await decide({ status: 'accepted', businessId: 'nope' })).statusCode).toBe(400);
    const res = await app.inject({ method: 'GET', url: '/api/vault/accounts' });
    expect(res.json()).toMatchObject([{ status: 'pending' }]);
  });

  it('sets status to accepted and returns updated list', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/vault/accounts/acc-1',
      payload: { status: 'accepted', businessId: BUSINESS.id },
    });
    expect(res.statusCode).toBe(200);
    const list = res.json() as Array<{ id: string; status: string }>;
    expect(list[0].status).toBe('accepted');
  });

  it('sets status to ignored', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/vault/accounts/acc-1',
      payload: { status: 'ignored' },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as Array<{ status: string }>)[0].status).toBe('ignored');
  });

  it('survives an export and re-open of the vault file', async () => {
    await app.inject({
      method: 'PUT',
      url: '/api/vault/accounts/acc-1',
      payload: { status: 'accepted', businessId: BUSINESS.id },
    });

    const { blob } = (
      await app.inject({
        method: 'POST',
        url: '/api/vault/export',
        payload: { sessionId: getSessionInfo().sessionId },
      })
    ).json() as { blob: string };
    closeVault();
    await app.inject({
      method: 'POST',
      url: '/api/vault/open',
      payload: { blob, password: PASSWORD, fileName: 'test.vault' },
    });

    const res = await app.inject({ method: 'GET', url: '/api/vault/accounts' });
    expect((res.json() as Array<{ status: string }>)[0].status).toBe('accepted');
  });

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/vault/accounts/does-not-exist',
      payload: { status: 'accepted', businessId: BUSINESS.id },
    });
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 for invalid status value', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/vault/accounts/acc-1',
      payload: { status: 'pending' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 401 when vault is locked', async () => {
    closeVault();
    const res = await app.inject({
      method: 'PUT',
      url: '/api/vault/accounts/acc-1',
      payload: { status: 'accepted', businessId: BUSINESS.id },
    });
    expect(res.statusCode).toBe(401);
  });
});
