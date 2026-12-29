import pg from 'pg';
import { loadEnvFiles } from '../src/shared/helpers/env-files.js';

loadEnvFiles(['.env', '../../.env']);

const { Client } = pg;

async function main() {
  const email = process.env['SUPER_ADMIN_EMAIL']?.trim().toLowerCase();
  const note = process.env['NOTE'] ?? null;

  if (!email) {
    console.error('❌ Say who: the address they sign in with');
    console.error(
      '   Usage: SUPER_ADMIN_EMAIL=ops@example.com yarn workspace @accounter/server seed:super-admin',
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
      `SELECT id FROM accounter_schema.user_accounts WHERE email = $1`,
      [email],
    );
    const [account, ...others] = rows;
    if (!account) {
      throw new Error('Nobody has signed in with this address yet. They have to do that first.');
    }
    if (others.length > 0) {
      throw new Error(
        `Several accounts have this address: ${rows.map(({ id }) => id).join(', ')}. See "Registering a Super-Admin" in docs/super-user/super-admin-runbook.md.`,
      );
    }
    await client.query(
      `INSERT INTO accounter_schema.super_admins (user_id, note)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [account.id, note],
    );
    console.log(`✅ Super admin seeded: ${email}`);
  } finally {
    await client.end();
  }
}

main().catch(err => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
