import { defineConfig } from 'drizzle-kit';

/**
 * Introspection only (`drizzle-kit pull`): the schema the charges provider builds its queries on.
 * Migrations stay in `@accounter-helper/migrations`; drizzle-kit never writes to the database.
 * Point it at a migrated local database:
 *   DRIZZLE_DATABASE_URL=postgres://postgres:postgres@localhost:5432/accounter yarn workspace @accounter/server drizzle:pull
 * then trim the output to the columns the queries read (see src/shared/drizzle/schema.ts).
 */
export default defineConfig({
  dialect: 'postgresql',
  out: './drizzle-introspection',
  schemaFilter: ['accounter_schema'],
  tablesFilter: [
    'business_tax_category_match',
    'business_trip_charges',
    'businesses',
    'businesses_securities',
    'charge_spread',
    'charge_tags',
    'charges',
    'charges_securities_executions',
    'documents',
    'documents_issued',
    'exchange_rates',
    'financial_entities',
    'ledger_records',
    'misc_expenses',
    'poalim_securities_transactions',
    'security_identifiers',
    'transactions',
    'user_context',
  ],
  introspect: { casing: 'preserve' },
  dbCredentials: { url: process.env.DRIZZLE_DATABASE_URL! },
});
