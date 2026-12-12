import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Payroll (docs/payroll/design.md), step 1: `employees` becomes the list of every worker the
 * business pays, in four kinds.
 *
 * - `employment_type`: `ISRAELI_EMPLOYEE` (paid through a payroll run), `FOREIGN_EMPLOYEE_PROVIDER`
 *   (employed through Deel or another employer of record), `FOREIGN_CONTRACTOR` and `CONSULTANT`.
 *   Every existing row is an Israeli employee: the salary spreadsheet import only knew those.
 * - `controlling_shareholder`: Hebrew בעל שליטה. Changes Bituach Leumi and severance rules.
 * - `provider` / `deel_contract_id`: how a non-Israeli worker is paid. A Deel worker links to its
 *   `deel_workers` contract, so its costs keep coming from the Deel sync.
 * - `currency`: the currency the worker is paid in. Null means the business's local currency.
 * - `user_id`: the worker's own login in this business, for self-service (role `employee`). One
 *   worker per user per business. `invitation_id` is the pending invitation that will become that
 *   login: the payroll module sets `user_id` from it once the invitation is accepted.
 * - `payslip_consent_at` / `payslip_consent_method`: the worker's consent to receive payslips
 *   digitally (Wage Protection regulations, 2017). Set together or not at all. `SELF_SERVICE` is
 *   consent the employee gave in the app; the others are recorded by the owner.
 *
 * `start_work_date` stays NOT NULL: the vacation and recovery reserves read it for every worker,
 * and a contract always has a start date.
 *
 * Adding a foreign key checks the existing rows with a query that joins the two tables, and
 * `employees` and `deel_workers` FORCE row level security, so the policies apply to their owner
 * too. The migrator has no tenant session, and `get_current_business_id()` raises without one. So
 * both tables run with NO FORCE for the length of this migration and FORCE again at its end. The
 * migrator runs it in one transaction, so no other session sees them without FORCE.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.employees DROP COLUMN employment_type, DROP COLUMN
 * controlling_shareholder, DROP COLUMN provider, DROP COLUMN deel_contract_id, DROP COLUMN currency,
 * DROP COLUMN notes, DROP COLUMN user_id, DROP COLUMN invitation_id, DROP COLUMN
 * payslip_consent_at, DROP COLUMN payslip_consent_method;`
 */
export default {
  name: '2026-12-17T10-00-00.employees-worker-kinds.sql',
  run: ({ sql }) => sql`
alter table accounter_schema.employees no force row level security;
alter table accounter_schema.deel_workers no force row level security;

alter table accounter_schema.employees
    add column if not exists employment_type        text    default 'ISRAELI_EMPLOYEE' not null,
    add column if not exists controlling_shareholder boolean default false              not null,
    add column if not exists provider                text    default 'NONE'             not null,
    add column if not exists deel_contract_id        varchar(10),
    add column if not exists currency                accounter_schema.currency,
    add column if not exists notes                   text,
    add column if not exists user_id                 uuid,
    add column if not exists invitation_id           uuid,
    add column if not exists payslip_consent_at      timestamptz,
    add column if not exists payslip_consent_method  text;

alter table accounter_schema.employees
    drop constraint if exists employees_payslip_consent_check;
alter table accounter_schema.employees
    add constraint employees_payslip_consent_check
        check ((payslip_consent_at is null) = (payslip_consent_method is null)
            and (payslip_consent_method is null
                or payslip_consent_method in ('SELF_SERVICE', 'SIGNED_FORM', 'EMAIL', 'OTHER')));

alter table accounter_schema.employees
    drop constraint if exists employees_employment_type_check;
alter table accounter_schema.employees
    add constraint employees_employment_type_check
        check (employment_type in
               ('ISRAELI_EMPLOYEE', 'FOREIGN_EMPLOYEE_PROVIDER', 'FOREIGN_CONTRACTOR', 'CONSULTANT'));

alter table accounter_schema.employees
    drop constraint if exists employees_provider_check;
alter table accounter_schema.employees
    add constraint employees_provider_check
        check (provider in ('DEEL', 'OTHER', 'NONE'));

alter table accounter_schema.employees
    drop constraint if exists employees_deel_contract_id_fk;
alter table accounter_schema.employees
    add constraint employees_deel_contract_id_fk
        foreign key (deel_contract_id) references accounter_schema.deel_workers (contract_id)
            on delete set null;

alter table accounter_schema.employees
    drop constraint if exists employees_user_fk;
alter table accounter_schema.employees
    add constraint employees_user_fk
        foreign key (user_id, owner_id) references accounter_schema.business_users (user_id, business_id)
            on delete set null (user_id);

alter table accounter_schema.employees
    drop constraint if exists employees_invitation_id_fk;
alter table accounter_schema.employees
    add constraint employees_invitation_id_fk
        foreign key (invitation_id) references accounter_schema.invitations (id)
            on delete set null;

create unique index if not exists employees_owner_user_unique
    on accounter_schema.employees (owner_id, user_id)
    where user_id is not null;

create index if not exists employees_invitation_id_idx
    on accounter_schema.employees (invitation_id)
    where invitation_id is not null;

create index if not exists employees_deel_contract_id_idx
    on accounter_schema.employees (deel_contract_id)
    where deel_contract_id is not null;

alter table accounter_schema.employees force row level security;
alter table accounter_schema.deel_workers force row level security;
`,
} satisfies MigrationExecutor;
