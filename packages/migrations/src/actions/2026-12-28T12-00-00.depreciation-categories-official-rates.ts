import { sql } from 'slonik';
import { upsertOfficialDepreciationCategories } from '../data/upsert-official-depreciation-categories.js';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Turns `depreciation_categories` into the list of statutory depreciation rates.
 *
 * - New columns, all optional: `key` (stable identifier of an official row), `name_he`,
 *   `legal_reference`, `asset_class` (the Form 6111 group it is normally reported in), `notes`, and
 *   `is_system` (true for a row that comes from the regulations).
 * - `percentage` goes from numeric(5,2) to numeric(7,4), so that a rate such as 6⅔% is held as
 *   6.6667. Existing values keep their value (33.00 becomes 33.0000). No view depends on the
 *   column, and the table is small, so the rewrite is cheap.
 * - The official rows are inserted from `../data/official-depreciation-rates.ts`. Rows that were
 *   already there keep their id, name and rate; the few that are the same thing as an official row
 *   become that row in place (see `upsertOfficialDepreciationCategories`).
 *
 * The table is shared by all businesses and has no row-level security, so the data statements need
 * no business context.
 *
 * To roll back. The official rows that no asset uses are deleted; one in use keeps its row and
 * loses the new columns. A row that existed before this migration and was adopted (personal
 * computers, equipment, goodwill) cannot be told from one this migration inserted, so the first
 * statement keeps the rows of those three keys, whichever they are: where nothing was adopted,
 * that leaves up to three rows of the list behind as ordinary categories.
 * ```sql
 * UPDATE accounter_schema.depreciation_categories
 *   SET is_system = FALSE
 *   WHERE key IN (
 *     'il-1941-b-electronics-personal-computers', 'il-1941-b-machinery-general', 'il-2003-goodwill'
 *   );
 * DELETE FROM accounter_schema.depreciation_categories c
 *   WHERE c.is_system
 *     AND NOT EXISTS (SELECT 1 FROM accounter_schema.depreciation d WHERE d.category = c.id);
 * ALTER TABLE accounter_schema.depreciation_categories
 *   DROP COLUMN IF EXISTS key,
 *   DROP COLUMN IF EXISTS name_he,
 *   DROP COLUMN IF EXISTS legal_reference,
 *   DROP COLUMN IF EXISTS asset_class,
 *   DROP COLUMN IF EXISTS notes,
 *   DROP COLUMN IF EXISTS is_system;
 * DROP TYPE IF EXISTS accounter_schema.depreciation_asset_class;
 * -- only when no rate has more than two decimals left:
 * ALTER TABLE accounter_schema.depreciation_categories
 *   ALTER COLUMN percentage TYPE numeric(5, 2);
 * ```
 */
export default {
  name: '2026-12-28T12-00-00.depreciation-categories-official-rates.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_type t
          JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = 'accounter_schema' AND t.typname = 'depreciation_asset_class'
        ) THEN
          CREATE TYPE accounter_schema.depreciation_asset_class AS ENUM (
            'BUILDINGS',
            'LEASEHOLD_IMPROVEMENTS',
            'MACHINERY_AND_EQUIPMENT',
            'VEHICLES',
            'COMPUTERS',
            'FURNITURE',
            'OTHER_FIXED',
            'GOODWILL',
            'PATENTS_AND_COPYRIGHTS',
            'OTHER_INTANGIBLE'
          );
        END IF;
      END
      $$;
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.depreciation_categories
        ALTER COLUMN percentage TYPE numeric(7, 4),
        ADD COLUMN IF NOT EXISTS key text,
        ADD COLUMN IF NOT EXISTS name_he text,
        ADD COLUMN IF NOT EXISTS legal_reference text,
        ADD COLUMN IF NOT EXISTS asset_class accounter_schema.depreciation_asset_class,
        ADD COLUMN IF NOT EXISTS notes text,
        ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT FALSE;
    `);

    await connection.query(sql.unsafe`
      CREATE UNIQUE INDEX IF NOT EXISTS depreciation_categories_key_uindex
        ON accounter_schema.depreciation_categories (key);
    `);

    await upsertOfficialDepreciationCategories(connection);
  },
} satisfies MigrationExecutor;
