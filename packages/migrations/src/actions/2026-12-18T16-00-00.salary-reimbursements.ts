import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Expenses an employee paid for the business and was refunded with a salary (Hebrew: החזר
 * הוצאות). The refund is not pay: it is not taxed or insured and is not in the gross, it only
 * raises what the employee is transferred. The expense itself is booked on its own charge (its
 * invoices debit the expense and credit the employee); the salary charge pays the employee more
 * than the salary records say, and that extra closes what the expense charge left owed.
 *
 * `salary_reimbursements` links a salary charge to each expense charge it refunds, per employee:
 * - `salary_charge_id`: the salary charge whose transfer carried the refund
 * - `employee_id`: the employee refunded
 * - `reimbursed_charge_id`: the charge of the expense
 * - `amount`: the refund in the owner's local currency, positive. Usually what the expense charge
 *   left owed to the employee, but it may differ (a refund rounded on the payslip)
 *
 * The API keeps the two charges apart (the salary charge must be a salary charge, the other must
 * not), so the table has no CHECK for it.
 *
 * A tenant table: forced RLS by `owner_id`, like the payroll tables.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.salary_reimbursements;`
 */
export default {
  name: '2026-12-18T16-00-00.salary-reimbursements.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.salary_reimbursements
(
    id                   uuid        default uuidv7() not null
        constraint salary_reimbursements_pk primary key,
    owner_id             uuid                         not null
        constraint salary_reimbursements_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    salary_charge_id     uuid                         not null
        constraint salary_reimbursements_salary_charge_id_fk
            references accounter_schema.charges
            on delete cascade,
    employee_id          uuid                         not null
        constraint salary_reimbursements_employee_id_fk
            references accounter_schema.employees (business_id)
            on delete cascade,
    reimbursed_charge_id uuid                         not null
        constraint salary_reimbursements_reimbursed_charge_id_fk
            references accounter_schema.charges
            on delete cascade,
    amount               numeric                      not null,
    created_at           timestamptz default now()    not null,
    updated_at           timestamptz default now()    not null,
    constraint salary_reimbursements_amount_check check (amount > 0),
    constraint salary_reimbursements_unique
        unique (salary_charge_id, employee_id, reimbursed_charge_id)
);

create index if not exists salary_reimbursements_owner_id_idx
    on accounter_schema.salary_reimbursements (owner_id);
create index if not exists salary_reimbursements_reimbursed_charge_id_idx
    on accounter_schema.salary_reimbursements (reimbursed_charge_id);

drop trigger if exists set_updated_at on accounter_schema.salary_reimbursements;
create trigger set_updated_at
    before update on accounter_schema.salary_reimbursements
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.salary_reimbursements enable row level security;
alter table accounter_schema.salary_reimbursements force row level security;

drop policy if exists tenant_isolation on accounter_schema.salary_reimbursements;
create policy tenant_isolation on accounter_schema.salary_reimbursements
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.salary_reimbursements;
create policy tenant_isolation_delete on accounter_schema.salary_reimbursements
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.salary_reimbursements;
create policy tenant_isolation_update on accounter_schema.salary_reimbursements
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
