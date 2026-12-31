import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Unique `(owner_id, id)` indexes on `charges`, `documents` and `transactions`.
 *
 * They back the composite foreign keys of `discussions`
 * (`2026-12-20T10-01-00.discussion-tables.ts`): a discussion references its item by
 * `(owner_id, <item>_id)`, so the database refuses a discussion on another business's item. `id`
 * is already the primary key, so no existing row can violate them.
 *
 * A foreign key may reference a plain unique index (not only a constraint) as long as it is
 * non-partial, has no expressions and is not deferrable, which these are. Building them as
 * constraints would need `ALTER TABLE`, which holds an ACCESS EXCLUSIVE lock for the whole build.
 *
 * CREATE INDEX CONCURRENTLY cannot run inside a transaction block, so this migration opts out of
 * the wrapping transaction (as `2026-08-31T11-00-00.index-financial-entity-names.ts` does). In
 * exchange, the three busiest tables keep taking writes while the indexes build.
 *
 * The migrator runs forward only. To roll back by hand (after dropping `discussions`):
 * `DROP INDEX CONCURRENTLY IF EXISTS accounter_schema.<table>_owner_id_id_unique;` per table.
 */
const INDEXES = [
  { table: 'charges', index: 'charges_owner_id_id_unique' },
  { table: 'documents', index: 'documents_owner_id_id_unique' },
  { table: 'transactions', index: 'transactions_owner_id_id_unique' },
] as const;

export default {
  name: '2026-12-20T10-00-00.index-owner-id-on-discussed-items.sql',
  noTransaction: true,
  run: async ({ connection }) => {
    for (const { table, index } of INDEXES) {
      // A CONCURRENTLY build that fails part-way leaves the index behind with indisvalid = false.
      // IF NOT EXISTS below matches on name alone and would no-op on the retry, recording this
      // migration as applied with an index the foreign keys cannot use. So drop an invalid
      // leftover first; a valid one is kept, so replaying the history does not rebuild it.
      const hasInvalidIndex = await connection.maybeOneFirst(sql.unsafe`
        SELECT true
        FROM pg_index i
        JOIN pg_class c ON c.oid = i.indexrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'accounter_schema'
          AND c.relname = ${index}
          AND NOT i.indisvalid
      `);

      if (hasInvalidIndex === true) {
        await connection.query(sql.unsafe`
          DROP INDEX CONCURRENTLY IF EXISTS accounter_schema.${sql.identifier([index])}
        `);
      }

      await connection.query(sql.unsafe`
        CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ${sql.identifier([index])}
          ON accounter_schema.${sql.identifier([table])} (owner_id, id)
      `);
    }
  },
} satisfies MigrationExecutor;
