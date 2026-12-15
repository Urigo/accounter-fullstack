import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Business trip names were unique across every tenant, so one business could not name a trip as
 * another business already had. They are now unique per owner. A trip synced from NetSuite is named
 * after its expense report and employee, which two tenants can well share.
 *
 * Every pair of trips this allows was already allowed by the old index, so nothing can fail.
 */
export default {
  name: '2026-12-19T13-00-00.business-trip-names-per-owner.sql',
  run: ({ sql }) => sql`
    CREATE UNIQUE INDEX IF NOT EXISTS business_trips_owner_id_name_uindex
      ON accounter_schema.business_trips (owner_id, name);

    DROP INDEX IF EXISTS accounter_schema.business_trips_name_uindex;
  `,
} satisfies MigrationExecutor;
