import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import {
  seedDemoUsers,
  type SeedDemoUsersDBConnection,
} from '../demo-fixtures/helpers/seed-demo-users.js';

describe('seedDemoUsers', () => {
  const businessId = makeUUID('business', 'admin-business');
  const adminUserId = makeUUID('user', 'demo-admin');
  const accountantUserId = makeUUID('user', 'demo-accountant');

  const originalDemoAuth0UserId = process.env.DEMO_AUTH0_USER_ID;

  beforeEach(() => {
    process.env.DEMO_AUTH0_USER_ID = 'auth0|demo-admin';
  });

  afterEach(() => {
    if (originalDemoAuth0UserId === undefined) {
      delete process.env.DEMO_AUTH0_USER_ID;
    } else {
      process.env.DEMO_AUTH0_USER_ID = originalDemoAuth0UserId;
    }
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
      expect.stringContaining('FROM accounter_schema.user_accounts WHERE auth0_user_id = $1'),
      ['auth0|demo-admin'],
    );
    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('INSERT INTO accounter_schema.user_accounts'),
      [adminUserId, 'auth0|demo-admin', accountantUserId],
    );
    expect(query).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('INSERT INTO accounter_schema.business_users'),
      [adminUserId, businessId, 'auth0|demo-admin', accountantUserId],
    );

    const accountsSql = query.mock.calls[1][0] as string;
    expect(accountsSql).toContain('ON CONFLICT (id) DO NOTHING');

    const sql = query.mock.calls[2][0] as string;
    expect(sql).toContain('(user_id, business_id, role_id, auth0_user_id)');
    expect(sql).toContain("($1, $2, 'business_owner', $3)");
    expect(sql).toContain("($4, $2, 'accountant', NULL)");
    expect(sql).toContain('ON CONFLICT (user_id, business_id) DO NOTHING');
  });

  it("joins the demo Auth0 user's existing account instead of minting a second id", async () => {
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
      'auth0|demo-admin',
      accountantUserId,
    ]);
  });

  it('uses null auth0_user_id when DEMO_AUTH0_USER_ID is not set', async () => {
    delete process.env.DEMO_AUTH0_USER_ID;

    const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 2 });
    const dbConnection: SeedDemoUsersDBConnection = { query };

    await seedDemoUsers(dbConnection, businessId);

    // No Auth0 user to look up.
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenNthCalledWith(1, expect.any(String), [
      adminUserId,
      null,
      accountantUserId,
    ]);
    expect(query).toHaveBeenNthCalledWith(2, expect.any(String), [
      adminUserId,
      businessId,
      null,
      accountantUserId,
    ]);
  });
});
