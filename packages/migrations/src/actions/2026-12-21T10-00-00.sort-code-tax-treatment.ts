import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * What a sort code means for the tax computation, stored on the tenant's own sort code instead of
 * hard-coded by number in the server (#5137).
 *
 * `sort_codes.tax_treatment` (nullable; NULL = no special treatment):
 * - `RESERVES`: reserves (vacation, recuperation). Added back to taxable income (6111 line 150) and,
 *   from tax year 2025, kept out of R&D for tax and its section 20A spread. Its tax-excluded
 *   categories get neither.
 * - `NONTAXABLE_LINKAGE`: financing; its tax-excluded categories are added back as non-taxable
 *   linkage differences.
 * - `REGULAR_RATE_INCOME`: income taxed at the regular rate, never at a preferred rate (e.g.
 *   capital gains on fixed assets).
 * - `BUSINESS_TRIPS`: business trips; its tax-excluded categories are added back with the
 *   business trips' excess expenses.
 * - `NON_DEDUCTIBLE_RND`: R&D whose tax-excluded categories are added back with R&D for tax.
 *
 * Every existing tenant gets the treatment the server applied by number until now (931, 990, 991,
 * 945, 922), so nothing changes. A row that already has a treatment keeps it.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.sort_codes DROP COLUMN IF EXISTS tax_treatment;
 * DROP TYPE IF EXISTS accounter_schema.sort_code_tax_treatment;`
 */
export default {
  name: '2026-12-21T10-00-00.sort-code-tax-treatment.sql',
  run: ({ sql }) => sql`
DO $$
BEGIN
    CREATE TYPE accounter_schema.sort_code_tax_treatment AS ENUM (
        'RESERVES',
        'NONTAXABLE_LINKAGE',
        'REGULAR_RATE_INCOME',
        'BUSINESS_TRIPS',
        'NON_DEDUCTIBLE_RND'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

alter table accounter_schema.sort_codes
    add column if not exists tax_treatment accounter_schema.sort_code_tax_treatment;

comment on column accounter_schema.sort_codes.tax_treatment is
    'What the sort code means for the tax computation: RESERVES, NONTAXABLE_LINKAGE, REGULAR_RATE_INCOME, BUSINESS_TRIPS or NON_DEDUCTIBLE_RND. NULL = no special treatment.';

-- The backfill runs with no tenant session, so FORCE RLS would hide every row from it.
alter table accounter_schema.sort_codes no force row level security;

update accounter_schema.sort_codes
set tax_treatment = (
    case key
        when 931 then 'RESERVES'
        when 990 then 'NONTAXABLE_LINKAGE'
        when 991 then 'REGULAR_RATE_INCOME'
        when 945 then 'BUSINESS_TRIPS'
        when 922 then 'NON_DEDUCTIBLE_RND'
    end
)::accounter_schema.sort_code_tax_treatment
where tax_treatment is null
  and key in (931, 990, 991, 945, 922);

alter table accounter_schema.sort_codes force row level security;
`,
} satisfies MigrationExecutor;
