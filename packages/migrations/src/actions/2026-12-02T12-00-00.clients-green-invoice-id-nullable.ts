import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Makes `clients.green_invoice_id` nullable, so a client can exist without a Green Invoice
 * counterpart. Existing values are untouched.
 *
 * The migrator runs forward only. To roll back by hand (fails if any row has NULL):
 * `ALTER TABLE accounter_schema.clients ALTER COLUMN green_invoice_id SET NOT NULL;`
 */
export default {
  name: '2026-12-02T12-00-00.clients-green-invoice-id-nullable.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.clients
      ALTER COLUMN green_invoice_id DROP NOT NULL;
  `,
} satisfies MigrationExecutor;
