import { type MigrationExecutor } from '../pg-migrator.js';

export default {
  name: '2026-12-20T12-00-00.netsuite-bank-feed-role.sql',
  run: ({ sql }) => sql`
    -- The role of the API key a NetSuite bank feed plug-in calls Accounter with, to read the
    -- business's bank accounts and their transactions. It holds no write permission.
    INSERT INTO accounter_schema.roles (id, name, description) VALUES
      ('netsuite_bank_feed', 'NetSuite Bank Feed', 'Automated role for the NetSuite bank feed plug-in. Reads bank accounts and their transactions')
    ON CONFLICT (id) DO NOTHING;
  `,
} satisfies MigrationExecutor;
