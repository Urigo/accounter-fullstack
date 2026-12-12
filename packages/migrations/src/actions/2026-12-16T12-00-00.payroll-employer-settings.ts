import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Payroll (docs/payroll/design.md), step 3: the employer's payroll identifiers, one row per
 * business. The forms and the run files need them and nothing else in Accounter holds them:
 *
 * - `deduction_file_number`: the withholding file (תיק ניכויים), 9 digits starting with 9. Every
 *   payroll form and report carries it.
 * - `national_insurance_file_number`: the Bituach Leumi file, when it differs from the above.
 * - `masav_institution_code` (8 digits) and `masav_sender_code` (5 digits): assigned by MASAV, for
 *   the salary transfer file.
 * - `contact_*`: the person the pension funds contact about the uniform deposit file.
 * - `bank_*`: the account the pension deposits are paid from (the uniform file names it).
 *
 * Tenant RLS follows `2026-12-16T11-00-00.payroll-tables`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.payroll_employer_settings;`
 */
export default {
  name: '2026-12-16T12-00-00.payroll-employer-settings.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.payroll_employer_settings
(
    owner_id    uuid                         not null
        constraint payroll_employer_settings_pk primary key
        constraint payroll_employer_settings_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    deduction_file_number          text,
    national_insurance_file_number text,
    masav_institution_code         text,
    masav_sender_code              text,
    contact_first_name             text,
    contact_last_name              text,
    contact_phone                  text,
    contact_mobile                 text,
    contact_email                  text,
    bank_number                    integer,
    branch_number                  integer,
    account_number                 text,
    updated_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint payroll_employer_settings_deduction_file_check
        check (deduction_file_number is null or deduction_file_number ~ '^9[0-9]{8}$'),
    constraint payroll_employer_settings_ni_file_check
        check (national_insurance_file_number is null
            or national_insurance_file_number ~ '^[0-9]{9}$'),
    constraint payroll_employer_settings_masav_check
        check ((masav_institution_code is null or masav_institution_code ~ '^[0-9]{8}$')
            and (masav_sender_code is null or masav_sender_code ~ '^[0-9]{5}$')),
    constraint payroll_employer_settings_account_check
        check (account_number is null or account_number ~ '^[0-9]{1,20}$')
);

drop trigger if exists set_updated_at on accounter_schema.payroll_employer_settings;
create trigger set_updated_at
    before update on accounter_schema.payroll_employer_settings
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.payroll_employer_settings enable row level security;
alter table accounter_schema.payroll_employer_settings force row level security;

drop policy if exists tenant_isolation on accounter_schema.payroll_employer_settings;
create policy tenant_isolation on accounter_schema.payroll_employer_settings
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.payroll_employer_settings;
create policy tenant_isolation_delete on accounter_schema.payroll_employer_settings
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.payroll_employer_settings;
create policy tenant_isolation_update on accounter_schema.payroll_employer_settings
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
