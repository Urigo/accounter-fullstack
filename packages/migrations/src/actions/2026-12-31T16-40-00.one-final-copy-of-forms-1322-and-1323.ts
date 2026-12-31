import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * One final copy of forms 1322 (with 1325) and 1323 per business and year. The server already
 * refuses to finalize them again; this makes the database refuse it too.
 *
 * Forms could be finalized more than once before that. Where a year has two copies this stops, says
 * so and changes nothing: which copy was filed is for a person to say, and none is deleted here. The
 * index itself finds them, because a query would see only the rows that row-level security allows.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.report_1322_finals DROP CONSTRAINT IF EXISTS report_1322_finals_owner_year_key;`
 * `ALTER TABLE accounter_schema.report_1323_finals DROP CONSTRAINT IF EXISTS report_1323_finals_owner_year_key;`
 */
export default {
  name: '2026-12-31T16-40-00.one-final-copy-of-forms-1322-and-1323.sql',
  run: ({ sql }) => sql`
    DO $$
    DECLARE
      finals TEXT;
    BEGIN
      FOREACH finals IN ARRAY ARRAY['report_1322_finals', 'report_1323_finals'] LOOP
        BEGIN
          EXECUTE format(
            'ALTER TABLE accounter_schema.%I DROP CONSTRAINT IF EXISTS %I',
            finals, finals || '_owner_year_key'
          );
          EXECUTE format(
            'ALTER TABLE accounter_schema.%I ADD CONSTRAINT %I UNIQUE (owner_id, year)',
            finals, finals || '_owner_year_key'
          );
        EXCEPTION
          WHEN unique_violation THEN
            RAISE EXCEPTION '% has more than one final copy for the same business and year', finals
              USING ERRCODE = 'unique_violation',
                HINT = 'Decide which copy was filed and remove the others by hand, then run the migrations again. Nothing was changed.';
        END;
      END LOOP;
    END;
    $$;
  `,
} satisfies MigrationExecutor;
