import { homedir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultVault, encryptVault } from '../vault.js';
import { closeVault, openVault } from '../vault-store.js';
import { registerVaultRoutes } from '../vault-routes.js';

const PASSWORD = 'test-password-123';

let app: FastifyInstance;

beforeEach(async () => {
  await openVault(await encryptVault(defaultVault(), PASSWORD), PASSWORD, 'test.vault');

  app = Fastify();
  await registerVaultRoutes(app);
  await app.ready();
});

afterEach(async () => {
  closeVault();
  await app.close();
});

describe('GET /api/vault/sources', () => {
  it('returns empty list initially', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/vault/sources' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('returns 401 when vault is locked', async () => {
    closeVault();
    const res = await app.inject({ method: 'GET', url: '/api/vault/sources' });
    expect(res.statusCode).toBe(401);
  });
});

describe('POST /api/vault/sources', () => {
  it('appends a poalim source and returns updated list', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/vault/sources',
      payload: { type: 'poalim', userCode: 'user1', password: 'pass1' },
    });
    expect(res.statusCode).toBe(200);
    const list = res.json() as Array<{ type: string; userCode: string; id: string }>;
    expect(list).toHaveLength(1);
    expect(list[0].type).toBe('poalim');
    expect(list[0].userCode).toBe('user1');
    expect(list[0].id).toBeTruthy();
  });

  it('appends a discount source', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/vault/sources',
      payload: { type: 'discount', ID: 'D123', password: 'pass2' },
    });
    expect(res.statusCode).toBe(200);
    const list = res.json() as Array<{ type: string }>;
    expect(list[0].type).toBe('discount');
  });

  it('returns 400 for missing required fields', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/vault/sources',
      payload: { type: 'poalim' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 401 when vault is locked', async () => {
    closeVault();
    const res = await app.inject({
      method: 'POST',
      url: '/api/vault/sources',
      payload: { type: 'poalim', userCode: 'user1', password: 'pass1' },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('PUT /api/vault/sources/:id', () => {
  it('updates a source and returns updated list', async () => {
    const addRes = await app.inject({
      method: 'POST',
      url: '/api/vault/sources',
      payload: { type: 'poalim', userCode: 'user1', password: 'pass1' },
    });
    const [added] = addRes.json() as Array<{ id: string; nickname?: string }>;

    const res = await app.inject({
      method: 'PUT',
      url: `/api/vault/sources/${added.id}`,
      payload: { nickname: 'My Poalim' },
    });
    expect(res.statusCode).toBe(200);
    const list = res.json() as Array<{ id: string; nickname?: string }>;
    expect(list[0].nickname).toBe('My Poalim');
  });

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/vault/sources/does-not-exist',
      payload: { nickname: 'x' },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('DELETE /api/vault/sources/:id', () => {
  it('removes a source and returns updated list', async () => {
    const addRes = await app.inject({
      method: 'POST',
      url: '/api/vault/sources',
      payload: { type: 'max', username: 'maxuser', password: 'pass3' },
    });
    const [added] = addRes.json() as Array<{ id: string }>;

    const res = await app.inject({
      method: 'DELETE',
      url: `/api/vault/sources/${added.id}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/vault/sources/ghost' });
    expect(res.statusCode).toBe(404);
  });
});

describe('Payoneer browser profile folder', () => {
  type Listed = Array<{ id: string; type: string; profileDir?: string }>;
  const payoneer = { type: 'payoneer', username: 'someone@example.com', password: 'pass' };

  async function add(profileDir?: string) {
    return app.inject({
      method: 'POST',
      url: '/api/vault/sources',
      payload: profileDir === undefined ? payoneer : { ...payoneer, profileDir },
    });
  }

  it('stores a ~ folder as the absolute path in the home folder', async () => {
    const res = await add('~/.accounter-test/payoneer-profile');
    expect(res.statusCode).toBe(200);
    expect((res.json() as Listed)[0]!.profileDir).toBe(
      join(homedir(), '.accounter-test', 'payoneer-profile'),
    );
  });

  it('refuses a relative folder with the reason as the error', async () => {
    const res = await add('Users/someone/.accounter/payoneer-profile');
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toMatch(/not a full path/);
    const list = await app.inject({ method: 'GET', url: '/api/vault/sources' });
    expect(list.json()).toEqual([]);
  });

  it('refuses a folder inside the checkout the app runs from', async () => {
    const res = await add(join(process.cwd(), 'payoneer-profile'));
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: string }).error).toMatch(/code checkout/);
  });

  it('drops an empty folder on create, and clears a stored one when emptied on edit', async () => {
    const created = (await add('')).json() as Listed;
    expect(created[0]).not.toHaveProperty('profileDir');

    const id = created[0]!.id;
    const set = await app.inject({
      method: 'PUT',
      url: `/api/vault/sources/${id}`,
      payload: { profileDir: '~/.accounter-test/p' },
    });
    expect((set.json() as Listed)[0]!.profileDir).toBe(join(homedir(), '.accounter-test', 'p'));

    const cleared = await app.inject({
      method: 'PUT',
      url: `/api/vault/sources/${id}`,
      payload: { profileDir: '' },
    });
    expect(cleared.statusCode).toBe(200);
    expect((cleared.json() as Listed)[0]).not.toHaveProperty('profileDir');
  });

  it('refuses a relative folder on edit and keeps the stored one', async () => {
    const created = (await add('~/.accounter-test/p')).json() as Listed;
    const res = await app.inject({
      method: 'PUT',
      url: `/api/vault/sources/${created[0]!.id}`,
      payload: { profileDir: 'relative/profile' },
    });
    expect(res.statusCode).toBe(400);
    const list = (await app.inject({ method: 'GET', url: '/api/vault/sources' })).json() as Listed;
    expect(list[0]!.profileDir).toBe(join(homedir(), '.accounter-test', 'p'));
  });
});
