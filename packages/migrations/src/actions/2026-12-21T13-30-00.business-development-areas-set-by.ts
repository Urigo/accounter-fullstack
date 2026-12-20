import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Who set the development area of a business, and when, so the tax ruling appendix can show it
 * next to the note (`2026-12-21T13-00-00.tax-ruling-conditions`).
 *
 * - `set_by_user_id`: the user who last set the area; NULL for a row written without a user (an API
 *   key, a script).
 * - `set_by_email`: that user's email when the area was set, kept as written so the appendix stays
 *   readable after the user leaves.
 * - `set_at`: when the area was last set.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.business_development_areas DROP COLUMN IF EXISTS set_by_user_id,
 * DROP COLUMN IF EXISTS set_by_email, DROP COLUMN IF EXISTS set_at;`
 */
export default {
  name: '2026-12-21T13-30-00.business-development-areas-set-by.sql',
  run: ({ sql }) => sql`
alter table accounter_schema.business_development_areas
    add column if not exists set_by_user_id uuid,
    add column if not exists set_by_email   text,
    add column if not exists set_at         timestamptz default now() not null;

comment on column accounter_schema.business_development_areas.set_by_user_id is
    'The user who last set the development area; NULL when no user did (an API key, a script).';
comment on column accounter_schema.business_development_areas.set_by_email is
    'The email of that user when the area was set.';
comment on column accounter_schema.business_development_areas.set_at is
    'When the development area was last set.';
`,
} satisfies MigrationExecutor;
