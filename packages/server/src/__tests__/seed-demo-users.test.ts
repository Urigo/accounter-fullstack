import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import {
  seedDemoUsers,
  type SeedDemoUsersDBConnection,
} from '../demo-fixtures/helpers/seed-demo-users.js';

describe('seedDemoUsers', () => {
  const businessId = makeUUID('business', 'admin-business');
  const ownerEmail = 'demo@example.com';
  const adminUserId = makeUUID('user', ownerEmail);
  const accountantUserId = makeUUID('user', 'demo-accountant');

  beforeEach(() => {
    vi.stubEnv('DEMO_OWNER_EMAIL', ' Demo@Example.com');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('inserts deterministic admin and accountant users with idempotent SQL', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 2 });
    const dbConnection: SeedDemoUsersDBConnection = { query };

    const result = await seedDemoUsers(dbConnection, businessId);

    expect(result).toEqual({
      adminUserId,
      accountantUserId,
    });

    expect(query).toHaveBeenCalledTimes(3);
    expect(query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('FROM accounter_schema.user_accounts WHERE email = $1'),
      [ownerEmail],
    );
    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO accounter_schema.user_accounts'),
      [adminUserId, ownerEmail, accountantUserId],
    );
    expect(query).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('INSERT INTO accounter_schema.business_users'),
      [adminUserId, businessId, accountantUserId],
    );

    const accountsSql = query.mock.calls[1][0] as string;
    expect(accountsSql).toContain('ON CONFLICT (id) DO NOTHING');

    const sql = query.mock.calls[2][0] as string;
    expect(sql).toContain('(user_id, business_id, role_id)');
    expect(sql).toContain("($1, $2, 'business_owner')");
    expect(sql).toContain("($3, $2, 'accountant')");
    expect(sql).toContain('ON CONFLICT (user_id, business_id) DO NOTHING');
  });

  it('joins the account that has the address instead of minting a second id', async () => {
    const existingUserId = '00000000-0000-4000-8000-000000000042';
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: existingUserId }], rowCount: 1 })
      .mockResolvedValue({ rows: [], rowCount: 1 });
    const dbConnection: SeedDemoUsersDBConnection = { query };

    const result = await seedDemoUsers(dbConnection, businessId);

    expect(result).toEqual({ adminUserId: existingUserId, accountantUserId });
    expect(query).toHaveBeenNthCalledWith(3, expect.any(String), [
      existingUserId,
      businessId,
      accountantUserId,
    ]);
  });

  it('gives the admin account no address when DEMO_OWNER_EMAIL is not set', async () => {
    vi.stubEnv('DEMO_OWNER_EMAIL', undefined);

    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 2 });
    const dbConnection: SeedDemoUsersDBConnection = { query };

    const { adminUserId: unnamedAdminUserId } = await seedDemoUsers(dbConnection, businessId);

    expect(unnamedAdminUserId).toBe(makeUUID('user', 'demo-admin'));
    // No address to look up.
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenNthCalledWith(1, expect.any(String), [
      unnamedAdminUserId,
      null,
      accountantUserId,
    ]);
    expect(query).toHaveBeenNthCalledWith(2, expect.any(String), [
      unnamedAdminUserId,
      businessId,
      accountantUserId,
    ]);
  });
});
