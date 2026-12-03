import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Whether a security is tradable (סחיר) or not (לא סחיר). The securities ledger books a
 * non-tradable security's holding to the tenant's `foreign_securities_non_tradable` financial
 * account, whose per-currency tax categories are apart from the tradable `foreign_securities`
 * ones. Set by hand; every security starts as tradable.
 */
export default {
  name: '2026-12-03T12-00-00.securities-is-tradable.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_securities
      ADD COLUMN IF NOT EXISTS is_tradable BOOLEAN NOT NULL DEFAULT TRUE;

    COMMENT ON COLUMN accounter_schema.businesses_securities.is_tradable IS
      'Tradable (סחיר) or not: picks the securities financial account its holding is booked to (foreign_securities or foreign_securities_non_tradable). Set by hand';
  `,
} satisfies MigrationExecutor;
