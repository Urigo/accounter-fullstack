import type { Client } from 'pg';
import { makeUUID } from './deterministic-uuid.js';

export type SeedDemoUsersResult = {
  adminUserId: string;
  accountantUserId: string;
};

export type SeedDemoUsersDBConnection = Pick<Client, 'query'>;

export async function seedDemoUsers(
  dbConnection: SeedDemoUsersDBConnection,
  businessId: string,
): Promise<SeedDemoUsersResult> {
  const demoAuth0UserId = process.env.DEMO_AUTH0_USER_ID ?? null;

  // One Auth0 identity has one local id. When the demo admin's Auth0 user already has an account
  // (it belongs to other businesses on this database), the demo membership joins that account.
  let adminUserId = makeUUID('user', 'demo-admin');
  if (demoAuth0UserId) {
    const existing = await dbConnection.query<{ id: string }>(
      `SELECT id FROM accounter_schema.user_accounts WHERE auth0_user_id = $1`,
      [demoAuth0UserId],
    );
    adminUserId = existing.rows[0]?.id ?? adminUserId;
  }
  const accountantUserId = makeUUID('user', 'demo-accountant');

  await dbConnection.query(
    `INSERT INTO accounter_schema.user_accounts (id, auth0_user_id)
     VALUES ($1, $2), ($3, NULL)
     ON CONFLICT (id) DO NOTHING`,
    [adminUserId, demoAuth0UserId, accountantUserId],
  );

  await dbConnection.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id, auth0_user_id)
     VALUES
       ($1, $2, 'business_owner', $3),
       ($4, $2, 'accountant', NULL)
     ON CONFLICT (user_id, business_id) DO NOTHING`,
    [adminUserId, businessId, demoAuth0UserId, accountantUserId],
  );

  return {
    adminUserId,
    accountantUserId,
  };
}
