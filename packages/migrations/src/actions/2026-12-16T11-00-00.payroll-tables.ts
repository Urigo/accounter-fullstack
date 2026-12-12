import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Payroll (docs/payroll/design.md), step 2: the effective-dated facts of Israeli employees, the
 * month inputs, payroll runs with their payslips, and files generated for a run.
 *
 * Effective-dated tables (`employee_terms`, `employee_fund_accounts`, `employee_tax_profiles`) key
 * a version by `effective_from` (a YYYY-MM month). For a month, the version with the latest
 * `effective_from` not after it applies, so a past month can be recalculated exactly as it was.
 *
 * - `employee_terms`: pay basis, base salary (a monthly amount, or the hourly or daily rate), job
 *   percentage, global overtime, recurring allowances and benefits in kind (jsonb arrays of
 *   `{ code, label, amount, pensionable, taxable }` and `{ code, label, value }`).
 * - `employee_fund_accounts`: one history per worker and fund kind (pension, training fund):
 *   fund, policy, employee / employer / severance / disability rates and section 14. A version
 *   with `active = false` closes the account from its month.
 * - `employee_tax_profiles`: the Form 101 facts of a tax year, as typed columns, with children,
 *   degrees and tax coordination certificates as jsonb arrays; the credit points the Tax Authority
 *   granted, and the signed Form 101 document.
 * - `payroll_month_inputs`: one row per worker and month: days, one-off pay items, benefit values,
 *   other-employer salary and tax, reserve-duty pay. `DRAFT` -> `SUBMITTED` (by the employee) ->
 *   `APPROVED` (by the owner).
 * - `payroll_runs`: one per business and month: `DRAFT` -> `IN_REVIEW` -> `APPROVED` ->
 *   `FINALIZED`. A finalized run names the salary charge its numbers were written to.
 * - `payslips`: the calculated result of a run per worker, with the year-to-date state after it.
 *   Only payslips of finalized runs are history; a draft run's payslips are replaced on recalculation.
 * - `payroll_run_files`: files generated for a run (uniform pension file, Bituach Leumi report,
 *   MASAV), stored inline or as a document.
 *
 * Tenant RLS follows `2026-12-15T14-00-00.add-email-ingestion-log`. `id` defaults to `uuidv7()`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.payroll_run_files, accounter_schema.payslips,
 * accounter_schema.payroll_runs, accounter_schema.payroll_month_inputs,
 * accounter_schema.employee_tax_profiles, accounter_schema.employee_fund_accounts,
 * accounter_schema.employee_terms;`
 */
export default {
  name: '2026-12-16T11-00-00.payroll-tables.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.employee_terms
(
    id          uuid        default uuidv7() not null
        constraint employee_terms_pk primary key,
    owner_id    uuid                         not null
        constraint employee_terms_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    employee_id uuid                         not null
        constraint employee_terms_employee_id_fk
            references accounter_schema.employees (business_id)
            on delete cascade,
    effective_from              text                    not null,
    pay_basis                   text    default 'MONTHLY' not null,
    base_salary                 numeric(12, 2)          not null,
    currency                    accounter_schema.currency,
    job_percentage              numeric(5, 2) default 100 not null,
    work_days_per_week          smallint default 5      not null,
    global_overtime_amount      numeric(12, 2),
    global_overtime_pensionable boolean default false   not null,
    allowances                  jsonb   default '[]'    not null,
    benefits                    jsonb   default '[]'    not null,
    notes                       text,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint employee_terms_effective_from_check
        check (effective_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    constraint employee_terms_pay_basis_check
        check (pay_basis in ('MONTHLY', 'HOURLY', 'DAILY', 'PROJECT')),
    constraint employee_terms_job_percentage_check
        check (job_percentage > 0 and job_percentage <= 100),
    constraint employee_terms_work_days_check
        check (work_days_per_week between 1 and 7),
    constraint employee_terms_amounts_check
        check (base_salary >= 0 and coalesce(global_overtime_amount, 0) >= 0),
    constraint employee_terms_allowances_array_check check (jsonb_typeof(allowances) = 'array'),
    constraint employee_terms_benefits_array_check check (jsonb_typeof(benefits) = 'array'),
    constraint employee_terms_employee_month_unique unique (employee_id, effective_from)
);

create index if not exists employee_terms_owner_idx
    on accounter_schema.employee_terms (owner_id);

drop trigger if exists set_updated_at on accounter_schema.employee_terms;
create trigger set_updated_at
    before update on accounter_schema.employee_terms
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.employee_terms enable row level security;
alter table accounter_schema.employee_terms force row level security;

drop policy if exists tenant_isolation on accounter_schema.employee_terms;
create policy tenant_isolation on accounter_schema.employee_terms
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.employee_terms;
create policy tenant_isolation_delete on accounter_schema.employee_terms
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.employee_terms;
create policy tenant_isolation_update on accounter_schema.employee_terms
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create table if not exists accounter_schema.employee_fund_accounts
(
    id          uuid        default uuidv7() not null
        constraint employee_fund_accounts_pk primary key,
    owner_id    uuid                         not null
        constraint employee_fund_accounts_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    employee_id uuid                         not null
        constraint employee_fund_accounts_employee_id_fk
            references accounter_schema.employees (business_id)
            on delete cascade,
    fund_kind            text                  not null,
    fund_id              uuid
        constraint employee_fund_accounts_fund_id_fk
            references accounter_schema.pension_funds
            on delete restrict,
    effective_from       text                  not null,
    active               boolean default true  not null,
    policy_number        text,
    member_id            text,
    fund_start_date      date,
    employee_rate        numeric(5, 2) default 0 not null,
    employer_rate        numeric(5, 2) default 0 not null,
    severance_rate       numeric(5, 2) default 0 not null,
    disability_rate      numeric(5, 2) default 0 not null,
    section_14           boolean default false not null,
    section_14_coverage  numeric(5, 2),
    salary_cap           numeric(12, 2),
    notes                text,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint employee_fund_accounts_fund_kind_check
        check (fund_kind in ('PENSION', 'TRAINING_FUND')),
    constraint employee_fund_accounts_effective_from_check
        check (effective_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    constraint employee_fund_accounts_rates_check
        check (employee_rate between 0 and 100 and employer_rate between 0 and 100
            and severance_rate between 0 and 100 and disability_rate between 0 and 100
            and (section_14_coverage is null or section_14_coverage between 0 and 100)),
    constraint employee_fund_accounts_fund_required_check
        check (not active or fund_id is not null),
    constraint employee_fund_accounts_employee_kind_month_unique
        unique (employee_id, fund_kind, effective_from)
);

create index if not exists employee_fund_accounts_owner_idx
    on accounter_schema.employee_fund_accounts (owner_id);

create index if not exists employee_fund_accounts_fund_id_idx
    on accounter_schema.employee_fund_accounts (fund_id);

drop trigger if exists set_updated_at on accounter_schema.employee_fund_accounts;
create trigger set_updated_at
    before update on accounter_schema.employee_fund_accounts
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.employee_fund_accounts enable row level security;
alter table accounter_schema.employee_fund_accounts force row level security;

drop policy if exists tenant_isolation on accounter_schema.employee_fund_accounts;
create policy tenant_isolation on accounter_schema.employee_fund_accounts
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.employee_fund_accounts;
create policy tenant_isolation_delete on accounter_schema.employee_fund_accounts
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.employee_fund_accounts;
create policy tenant_isolation_update on accounter_schema.employee_fund_accounts
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create table if not exists accounter_schema.employee_tax_profiles
(
    id          uuid        default uuidv7() not null
        constraint employee_tax_profiles_pk primary key,
    owner_id    uuid                         not null
        constraint employee_tax_profiles_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    employee_id uuid                         not null
        constraint employee_tax_profiles_employee_id_fk
            references accounter_schema.employees (business_id)
            on delete cascade,
    tax_year                      smallint              not null,
    effective_from                text                  not null,
    marital_status                text,
    spouse_has_income             boolean,
    single_parent                 boolean default false not null,
    children                      jsonb   default '[]'  not null,
    disabled                      boolean default false not null,
    new_immigrant_since           date,
    returning_resident_since      date,
    discharged_soldier_release    date,
    military_service_months       smallint,
    degrees                       jsonb   default '[]'  not null,
    eligible_town                 text,
    eligible_town_since           date,
    pays_alimony                  boolean default false not null,
    main_employer                 boolean default true  not null,
    has_other_income              boolean default false not null,
    other_income_kind             text,
    coordination_certificates     jsonb   default '[]'  not null,
    authority_credit_points       numeric(5, 2),
    signed_document_id            uuid
        constraint employee_tax_profiles_signed_document_id_fk
            references accounter_schema.documents
            on delete set null,
    signed_at                     date,
    notes                         text,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint employee_tax_profiles_effective_from_check
        check (effective_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
            and left(effective_from, 4)::smallint = tax_year),
    constraint employee_tax_profiles_tax_year_check
        check (tax_year between 2000 and 2100),
    constraint employee_tax_profiles_marital_status_check
        check (marital_status is null
            or marital_status in ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED')),
    constraint employee_tax_profiles_other_income_kind_check
        check (other_income_kind is null
            or other_income_kind in ('OTHER_EMPLOYER', 'PARTIAL_JOB', 'ALLOWANCE', 'SCHOLARSHIP', 'PENSION', 'OTHER')),
    constraint employee_tax_profiles_children_array_check check (jsonb_typeof(children) = 'array'),
    constraint employee_tax_profiles_degrees_array_check check (jsonb_typeof(degrees) = 'array'),
    constraint employee_tax_profiles_certificates_array_check
        check (jsonb_typeof(coordination_certificates) = 'array'),
    constraint employee_tax_profiles_credit_points_check
        check (authority_credit_points is null or authority_credit_points between 0 and 50),
    constraint employee_tax_profiles_employee_month_unique unique (employee_id, effective_from)
);

create index if not exists employee_tax_profiles_owner_idx
    on accounter_schema.employee_tax_profiles (owner_id);

create index if not exists employee_tax_profiles_employee_year_idx
    on accounter_schema.employee_tax_profiles (employee_id, tax_year);

create index if not exists employee_tax_profiles_signed_document_id_idx
    on accounter_schema.employee_tax_profiles (signed_document_id)
    where signed_document_id is not null;

drop trigger if exists set_updated_at on accounter_schema.employee_tax_profiles;
create trigger set_updated_at
    before update on accounter_schema.employee_tax_profiles
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.employee_tax_profiles enable row level security;
alter table accounter_schema.employee_tax_profiles force row level security;

drop policy if exists tenant_isolation on accounter_schema.employee_tax_profiles;
create policy tenant_isolation on accounter_schema.employee_tax_profiles
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.employee_tax_profiles;
create policy tenant_isolation_delete on accounter_schema.employee_tax_profiles
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.employee_tax_profiles;
create policy tenant_isolation_update on accounter_schema.employee_tax_profiles
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create table if not exists accounter_schema.payroll_month_inputs
(
    id          uuid        default uuidv7() not null
        constraint payroll_month_inputs_pk primary key,
    owner_id    uuid                         not null
        constraint payroll_month_inputs_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    employee_id uuid                         not null
        constraint payroll_month_inputs_employee_id_fk
            references accounter_schema.employees (business_id)
            on delete cascade,
    month                  text                    not null,
    status                 text    default 'DRAFT' not null,
    work_days              numeric(5, 2),
    work_hours             numeric(7, 2),
    vacation_days          numeric(5, 2) default 0 not null,
    sick_days              numeric(5, 2) default 0 not null,
    reserve_days           numeric(5, 2) default 0 not null,
    pay_items              jsonb   default '[]'    not null,
    benefit_values         jsonb   default '[]'    not null,
    other_employer_salary  numeric(12, 2),
    other_employer_tax     numeric(12, 2),
    reserve_duty_pay       numeric(12, 2),
    employee_note          text,
    owner_note             text,
    submitted_by           uuid,
    submitted_at           timestamptz,
    approved_by            uuid,
    approved_at            timestamptz,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint payroll_month_inputs_month_check
        check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    constraint payroll_month_inputs_status_check
        check (status in ('DRAFT', 'SUBMITTED', 'APPROVED')),
    constraint payroll_month_inputs_days_check
        check (vacation_days >= 0 and sick_days >= 0 and reserve_days >= 0
            and coalesce(work_days, 0) >= 0 and coalesce(work_hours, 0) >= 0
            and vacation_days <= 31 and sick_days <= 31 and reserve_days <= 31),
    constraint payroll_month_inputs_pay_items_array_check check (jsonb_typeof(pay_items) = 'array'),
    constraint payroll_month_inputs_benefits_array_check check (jsonb_typeof(benefit_values) = 'array'),
    constraint payroll_month_inputs_employee_month_unique unique (employee_id, month)
);

create index if not exists payroll_month_inputs_owner_month_idx
    on accounter_schema.payroll_month_inputs (owner_id, month);

drop trigger if exists set_updated_at on accounter_schema.payroll_month_inputs;
create trigger set_updated_at
    before update on accounter_schema.payroll_month_inputs
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.payroll_month_inputs enable row level security;
alter table accounter_schema.payroll_month_inputs force row level security;

drop policy if exists tenant_isolation on accounter_schema.payroll_month_inputs;
create policy tenant_isolation on accounter_schema.payroll_month_inputs
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.payroll_month_inputs;
create policy tenant_isolation_delete on accounter_schema.payroll_month_inputs
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.payroll_month_inputs;
create policy tenant_isolation_update on accounter_schema.payroll_month_inputs
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create table if not exists accounter_schema.payroll_runs
(
    id          uuid        default uuidv7() not null
        constraint payroll_runs_pk primary key,
    owner_id    uuid                         not null
        constraint payroll_runs_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    month          text                    not null,
    status         text    default 'DRAFT' not null,
    comments       jsonb   default '[]'    not null,
    totals         jsonb   default '{}'    not null,
    rules_version  text,
    charge_id      uuid
        constraint payroll_runs_charge_id_fk
            references accounter_schema.charges
            on delete set null,
    approved_by    uuid,
    approved_at    timestamptz,
    finalized_by   uuid,
    finalized_at   timestamptz,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint payroll_runs_month_check
        check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    constraint payroll_runs_status_check
        check (status in ('DRAFT', 'IN_REVIEW', 'APPROVED', 'FINALIZED')),
    constraint payroll_runs_finalized_charge_check
        check (status <> 'FINALIZED' or charge_id is not null),
    constraint payroll_runs_comments_array_check check (jsonb_typeof(comments) = 'array'),
    constraint payroll_runs_owner_month_unique unique (owner_id, month)
);

create index if not exists payroll_runs_charge_id_idx
    on accounter_schema.payroll_runs (charge_id)
    where charge_id is not null;

drop trigger if exists set_updated_at on accounter_schema.payroll_runs;
create trigger set_updated_at
    before update on accounter_schema.payroll_runs
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.payroll_runs enable row level security;
alter table accounter_schema.payroll_runs force row level security;

drop policy if exists tenant_isolation on accounter_schema.payroll_runs;
create policy tenant_isolation on accounter_schema.payroll_runs
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.payroll_runs;
create policy tenant_isolation_delete on accounter_schema.payroll_runs
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.payroll_runs;
create policy tenant_isolation_update on accounter_schema.payroll_runs
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create table if not exists accounter_schema.payslips
(
    id          uuid        default uuidv7() not null
        constraint payslips_pk primary key,
    owner_id    uuid                         not null
        constraint payslips_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    run_id         uuid                 not null
        constraint payslips_run_id_fk
            references accounter_schema.payroll_runs
            on delete cascade,
    employee_id uuid                         not null
        constraint payslips_employee_id_fk
            references accounter_schema.employees (business_id)
            on delete cascade,
    month          text                 not null,
    gross          numeric(12, 2)       not null,
    net            numeric(12, 2)       not null,
    employer_cost  numeric(12, 2)       not null,
    result         jsonb                not null,
    ytd            jsonb                not null,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint payslips_month_check
        check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    constraint payslips_run_employee_unique unique (run_id, employee_id)
);

create index if not exists payslips_owner_idx
    on accounter_schema.payslips (owner_id);

create index if not exists payslips_employee_month_idx
    on accounter_schema.payslips (employee_id, month);

drop trigger if exists set_updated_at on accounter_schema.payslips;
create trigger set_updated_at
    before update on accounter_schema.payslips
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.payslips enable row level security;
alter table accounter_schema.payslips force row level security;

drop policy if exists tenant_isolation on accounter_schema.payslips;
create policy tenant_isolation on accounter_schema.payslips
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.payslips;
create policy tenant_isolation_delete on accounter_schema.payslips
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.payslips;
create policy tenant_isolation_update on accounter_schema.payslips
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create table if not exists accounter_schema.payroll_run_files
(
    id          uuid        default uuidv7() not null
        constraint payroll_run_files_pk primary key,
    owner_id    uuid                         not null
        constraint payroll_run_files_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    run_id       uuid                not null
        constraint payroll_run_files_run_id_fk
            references accounter_schema.payroll_runs
            on delete cascade,
    kind         text                not null,
    file_name    text                not null,
    mime_type    text                not null,
    content      bytea,
    document_id  uuid
        constraint payroll_run_files_document_id_fk
            references accounter_schema.documents
            on delete set null,
    fund_id      uuid
        constraint payroll_run_files_fund_id_fk
            references accounter_schema.pension_funds
            on delete set null,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint payroll_run_files_kind_check
        check (kind in ('PENSION_UNIFORM_FILE', 'BITUACH_LEUMI_REPORT', 'MASAV', 'FORM_102', 'OTHER')),
    constraint payroll_run_files_body_check
        check (content is not null or document_id is not null)
);

create index if not exists payroll_run_files_run_kind_idx
    on accounter_schema.payroll_run_files (run_id, kind, created_at desc);

create index if not exists payroll_run_files_owner_idx
    on accounter_schema.payroll_run_files (owner_id);

create index if not exists payroll_run_files_document_id_idx
    on accounter_schema.payroll_run_files (document_id)
    where document_id is not null;

drop trigger if exists set_updated_at on accounter_schema.payroll_run_files;
create trigger set_updated_at
    before update on accounter_schema.payroll_run_files
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.payroll_run_files enable row level security;
alter table accounter_schema.payroll_run_files force row level security;

drop policy if exists tenant_isolation on accounter_schema.payroll_run_files;
create policy tenant_isolation on accounter_schema.payroll_run_files
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.payroll_run_files;
create policy tenant_isolation_delete on accounter_schema.payroll_run_files
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.payroll_run_files;
create policy tenant_isolation_update on accounter_schema.payroll_run_files
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
