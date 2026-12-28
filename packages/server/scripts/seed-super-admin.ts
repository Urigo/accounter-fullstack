import pg from 'pg';
import { loadEnvFiles } from '../src/shared/helpers/env-files.js';

loadEnvFiles(['.env', '../../.env']);

const { Client } = pg;

async function main() {
  const email = process.env['SUPER_ADMIN_EMAIL']?.trim().toLowerCase() || null;
  const auth0UserId = process.env['AUTH0_USER_ID']?.trim() || null;
  const note = process.env['NOTE'] ?? null;

  if (!email && !auth0UserId) {
    console.error('❌ Say who: the address they sign in with, or their Auth0 id');
    console.error(
      '   Usage: SUPER_ADMIN_EMAIL=ops@example.com yarn workspace @accounter/server seed:super-admin',
    );
    console.error(
      '          AUTH0_USER_ID=auth0|xxx yarn workspace @accounter/server seed:super-admin',
    );
    process.exit(1);
  }

  const client = new Client({
    user: process.env['POSTGRES_USER'] ?? 'postgres',
    password: process.env['POSTGRES_PASSWORD'] ?? 'postgres',
    host: process.env['POSTGRES_HOST'] ?? 'localhost',
    port: parseInt(process.env['POSTGRES_PORT'] ?? '5432', 10),
    database: process.env['POSTGRES_DB'] ?? 'accounter',
    ssl: process.env['POSTGRES_SSL'] === '1',
  });

  await client.connect();

  try {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM accounter_schema.user_accounts
       WHERE email = $1 OR auth0_user_id = $2`,
      [email, auth0UserId],
    );
    if (rows.length > 1) {
      throw new Error('Two people match. Pass their Auth0 id only.');
    }
    const userId = rows[0]?.id ?? null;
    if (!userId && !auth0UserId) {
      throw new Error('Nobody has signed in with this address yet. They have to do that first.');
    }
    await client.query(
      `INSERT INTO accounter_schema.super_admins (user_id, auth0_user_id, note)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [userId, auth0UserId, note],
    );
    console.log(`✅ Super admin seeded: ${email ?? auth0UserId}`);
  } finally {
    await client.end();
  }
}

main().catch(err => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
