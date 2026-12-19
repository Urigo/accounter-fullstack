import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Adds Oracle NetSuite to the providers a tenant can save credentials for. NetSuite is reached with
 * OAuth 2.0 client credentials: the encrypted payload holds the account ID, the integration's client
 * ID, the certificate ID NetSuite assigned and our private key.
 */
export default {
  name: '2026-12-19T11-00-00.provider-key-netsuite.sql',
  run: ({ sql }) => sql`
    ALTER TYPE accounter_schema.provider_key ADD VALUE IF NOT EXISTS 'netsuite';
  `,
} satisfies MigrationExecutor;
