import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `payroll_leave_days`: the days an employee logs one at a time on their payroll page (vacation,
 * sick or reserve duty, a whole or a half day), instead of typing a month's totals at its end.
 *
 * A month's totals in `payroll_month_inputs` are added up from its logged days each time one is
 * added or removed, and go to the owner for approval as before. One entry per employee and date.
 *
 * Tenant RLS as `2026-12-17T11-00-00.payroll-tables`. `id` defaults to `uuidv7()`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.payroll_leave_days;`
 */
export default {
  name: '2026-12-22T14-00-00.payroll-leave-days.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.payroll_leave_days
(
    id          uuid        default uuidv7() not null
        constraint payroll_leave_days_pk primary key,
    owner_id    uuid                         not null
        constraint payroll_leave_days_owner_id_fk
            references accounter_schema.businesses
            on delete cascade,
    employee_id uuid                         not null
        constraint payroll_leave_days_employee_id_fk
            references accounter_schema.employees (business_id)
            on delete cascade,
    date        date                         not null,
    kind        text                         not null,
    portion     numeric(3, 2) default 1      not null,
    note        text,
    created_by  uuid,
    created_at  timestamptz default now()    not null,
    updated_at  timestamptz default now()    not null,
    constraint payroll_leave_days_kind_check
        check (kind in ('VACATION', 'SICK', 'RESERVE')),
    constraint payroll_leave_days_portion_check
        check (portion in (0.5, 1)),
    constraint payroll_leave_days_note_length_check
        check (note is null or length(note) <= 500),
    constraint payroll_leave_days_employee_date_unique unique (employee_id, date)
);

create index if not exists payroll_leave_days_owner_date_idx
    on accounter_schema.payroll_leave_days (owner_id, date);

drop trigger if exists set_updated_at on accounter_schema.payroll_leave_days;
create trigger set_updated_at
    before update on accounter_schema.payroll_leave_days
    for each row
    execute function accounter_schema.update_general_updated_at();

alter table accounter_schema.payroll_leave_days enable row level security;
alter table accounter_schema.payroll_leave_days force row level security;

drop policy if exists tenant_isolation on accounter_schema.payroll_leave_days;
create policy tenant_isolation on accounter_schema.payroll_leave_days
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.payroll_leave_days;
create policy tenant_isolation_delete on accounter_schema.payroll_leave_days
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.payroll_leave_days;
create policy tenant_isolation_update on accounter_schema.payroll_leave_days
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
