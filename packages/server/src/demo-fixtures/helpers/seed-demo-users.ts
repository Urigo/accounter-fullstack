import type { Client } from 'pg';
import { makeUUID } from './deterministic-uuid.js';

export type SeedDemoUsersResult = {
  adminUserId: string;
  accountantUserId: string;
};

export type SeedDemoUsersDBConnection = Pick<Client, 'query'>;

/**
 * The demo business's owner and accountant. Whoever signs in with `DEMO_OWNER_EMAIL` is the owner.
 * Without it nobody can sign in as either, and local development acts as them with dev auth.
 */
export async function seedDemoUsers(
  dbConnection: SeedDemoUsersDBConnection,
  businessId: string,
): Promise<SeedDemoUsersResult> {
  const ownerEmail = process.env.DEMO_OWNER_EMAIL?.trim().toLowerCase() || null;

  // One person has one account. When the address has one already (they signed in before, or belong
  // to other businesses on this database), the demo membership joins it.
  let adminUserId = makeUUID('user', ownerEmail ?? 'demo-admin');
  if (ownerEmail) {
    const existing = await dbConnection.query<{ id: string }>(
      `SELECT id FROM accounter_schema.user_accounts WHERE email = $1 ORDER BY created_at LIMIT 1`,
      [ownerEmail],
    );
    adminUserId = existing.rows[0]?.id ?? adminUserId;
  }
  const accountantUserId = makeUUID('user', 'demo-accountant');

  await dbConnection.query(
    `INSERT INTO accounter_schema.user_accounts (id, email)
     VALUES ($1, $2), ($3, NULL)
     ON CONFLICT (id) DO NOTHING`,
    [adminUserId, ownerEmail, accountantUserId],
  );

  await dbConnection.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES
       ($1, $2, 'business_owner'),
       ($3, $2, 'accountant')
     ON CONFLICT (user_id, business_id) DO NOTHING`,
    [adminUserId, businessId, accountantUserId],
  );

  return {
    adminUserId,
    accountantUserId,
  };
}
