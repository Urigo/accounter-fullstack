import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Regime facts annual form 973 needs and `tax_incentive_regimes` (2026-12-07T12-00-00) lacks.
 *
 * 1. `development_area` gains `DISTRIBUTED` (מפעל מבוזר): an enterprise with sites both in
 *    development area A and elsewhere. Form 973 Part A field 2 ticks both boxes for it, and
 *    `area_a_share` is the share (percent) of its income attributed to area A, which splits the
 *    area-based rate (7.5% area A / 12% other for a preferred technology enterprise) between the
 *    two. `area_a_share` is set exactly when the area is `DISTRIBUTED`.
 * 2. `approval_status`, `approval_authority` and `approval_date` are form 973 Part A field 3
 *    ("התקבל אישור בגין המפעל": כן / הוגשה בקשה / לא, and for כן which approval: רשות המסים /
 *    הרשות להשקעות / הרשות לחדשנות / אישור מנהלים). `approval_authority` and `approval_date` only
 *    describe a received approval, so they stay NULL unless `approval_status` is `RECEIVED`.
 *    `tax_ruling_reference` (the free-text reference) already exists and is left as is.
 *
 * Transactions: the migrator wraps each migration in one, and a value added by
 * `ALTER TYPE ... ADD VALUE` cannot be used until that transaction commits (PostgreSQL error
 * 55P04, "unsafe use of new value"). Nothing here uses the new value as an enum literal: the
 * constraint on `area_a_share` compares `development_area::text`, which names no enum value, so it
 * is valid in the same transaction. `IF NOT EXISTS` makes the statement idempotent. Existing rows
 * are untouched: the new columns are nullable and every existing row satisfies both constraints
 * (no `DISTRIBUTED` area, no share, no approval).
 *
 * The migrator runs forward only. To roll back by hand (the enum value cannot be dropped: rebuild
 * the type only if no row uses it, which is not worth it, so it stays):
 * `ALTER TABLE accounter_schema.tax_incentive_regimes
 *   DROP CONSTRAINT IF EXISTS tax_incentive_regimes_area_a_share_range_check,
 *   DROP CONSTRAINT IF EXISTS tax_incentive_regimes_area_a_share_distributed_check,
 *   DROP CONSTRAINT IF EXISTS tax_incentive_regimes_approval_details_check,
 *   DROP COLUMN IF EXISTS area_a_share, DROP COLUMN IF EXISTS approval_status,
 *   DROP COLUMN IF EXISTS approval_authority, DROP COLUMN IF EXISTS approval_date;
 * DROP TYPE IF EXISTS accounter_schema.tax_incentive_approval_status,
 *   accounter_schema.tax_incentive_approval_authority;`
 */
export default {
  name: '2026-12-13T10-00-00.tax-incentive-regimes-form-973.sql',
  run: ({ sql }) => sql`
ALTER TYPE accounter_schema.development_area ADD VALUE IF NOT EXISTS 'DISTRIBUTED';

DO $$
BEGIN
    CREATE TYPE accounter_schema.tax_incentive_approval_status AS ENUM (
        'RECEIVED',
        'REQUESTED',
        'NONE'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
    CREATE TYPE accounter_schema.tax_incentive_approval_authority AS ENUM (
        'TAX_AUTHORITY',
        'INVESTMENT_AUTHORITY',
        'INNOVATION_AUTHORITY',
        'MANAGERS_APPROVAL'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

alter table accounter_schema.tax_incentive_regimes
    add column if not exists area_a_share numeric(5, 2),
    add column if not exists approval_status accounter_schema.tax_incentive_approval_status,
    add column if not exists approval_authority accounter_schema.tax_incentive_approval_authority,
    add column if not exists approval_date date;

alter table accounter_schema.tax_incentive_regimes
    drop constraint if exists tax_incentive_regimes_area_a_share_range_check,
    drop constraint if exists tax_incentive_regimes_area_a_share_distributed_check,
    drop constraint if exists tax_incentive_regimes_approval_details_check;

alter table accounter_schema.tax_incentive_regimes
    add constraint tax_incentive_regimes_area_a_share_range_check
        check (area_a_share is null or area_a_share between 0 and 100),
    -- compared as text: a value added to the enum in this transaction cannot be used as a literal
    add constraint tax_incentive_regimes_area_a_share_distributed_check
        check ((coalesce(development_area::text = 'DISTRIBUTED', false)) = (area_a_share is not null)),
    add constraint tax_incentive_regimes_approval_details_check
        check (
            coalesce(approval_status = 'RECEIVED', false)
            or (approval_authority is null and approval_date is null)
        );

comment on column accounter_schema.tax_incentive_regimes.development_area is
    'Development area the enterprise is located in (AREA_A, OTHER, or DISTRIBUTED for an enterprise with sites in both); NULL when not set.';
comment on column accounter_schema.tax_incentive_regimes.area_a_share is
    'Percent (0-100) of a DISTRIBUTED enterprise''s income attributed to development area A; set exactly when development_area is DISTRIBUTED, NULL otherwise.';
comment on column accounter_schema.tax_incentive_regimes.approval_status is
    'Form 973 Part A field 3: whether an approval for the enterprise was RECEIVED, one was REQUESTED (הוגשה בקשה), or NONE; NULL when not recorded.';
comment on column accounter_schema.tax_incentive_regimes.approval_authority is
    'Form 973 Part A field 3: the authority that granted the approval (TAX_AUTHORITY, INVESTMENT_AUTHORITY, INNOVATION_AUTHORITY, or MANAGERS_APPROVAL for a managers'' approval, אישור מנהלים); only with approval_status RECEIVED.';
comment on column accounter_schema.tax_incentive_regimes.approval_date is
    'Date of the received approval; only with approval_status RECEIVED.';
`,
} satisfies MigrationExecutor;
