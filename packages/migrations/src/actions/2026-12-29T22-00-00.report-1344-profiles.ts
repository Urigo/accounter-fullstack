import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Storage for what a person types on the statement of losses carried forward, form 1344, per tenant
 * and tax year.
 *
 * `report_1344_profiles` follows `report_973_profiles` (see
 * `2026-12-18T11-00-00.report-973-profiles`): one row per (owner, year), the composite primary key
 * `(owner_id, year)`, and no surrogate `id`.
 *
 * - `amounts`: `{ "<COLUMN>.<ROW>": amount }`, whole shekels, never negative. A column is one of the
 *   form's seven kinds of loss, a row is `OPENING` (losses of earlier years), `CURRENT_YEAR` or
 *   `UTILIZED`; the totals (rows 3 and 5 of the form) are always computed and never stored. The keys
 *   are flat so that a save changes only the cells it names, in one statement. A cell that is not
 *   stored shows what the books say.
 * - `other_loss_details`: what the "other loss with a restricted offset" column holds, which the
 *   form asks to specify.
 *
 * Tenant RLS is identical to `report_973_profiles`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.report_1344_profiles;`
 */
export default {
  name: '2026-12-29T22-00-00.report-1344-profiles.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.report_1344_profiles
(
    owner_id           uuid                          not null
        constraint report_1344_profiles_businesses_id_fk
            references accounter_schema.businesses,
    year               smallint                      not null,
    amounts            jsonb       default '{}'::jsonb not null,
    other_loss_details text,
    created_at         timestamptz default now()     not null,
    updated_at         timestamptz default now()     not null,
    constraint report_1344_profiles_pk
        primary key (owner_id, year),
    constraint report_1344_profiles_year_check
        check (year between 2000 and 2100),
    constraint report_1344_profiles_amounts_check
        check (jsonb_typeof(amounts) = 'object'),
    constraint report_1344_profiles_other_loss_details_check
        check (char_length(other_loss_details) between 1 and 200)
);

comment on table accounter_schema.report_1344_profiles is
    'Form 1344 (statement of losses carried forward) user-entered data per owner and tax year.';
comment on column accounter_schema.report_1344_profiles.amounts is
    '{ "<COLUMN>.<ROW>": amount }: cells typed over the computed form, whole shekels, not negative. ROW is OPENING, CURRENT_YEAR or UTILIZED; totals are never stored.';
comment on column accounter_schema.report_1344_profiles.other_loss_details is
    'The specification the form asks for in the column of other losses with a restricted offset (1214 field 065).';

drop trigger if exists update_report_1344_profiles_updated_at
    on accounter_schema.report_1344_profiles;

create trigger update_report_1344_profiles_updated_at
    before update
    on accounter_schema.report_1344_profiles
    for each row
execute procedure accounter_schema.update_general_updated_at();

alter table accounter_schema.report_1344_profiles enable row level security;
alter table accounter_schema.report_1344_profiles force row level security;

drop policy if exists tenant_isolation on accounter_schema.report_1344_profiles;
create policy tenant_isolation on accounter_schema.report_1344_profiles
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.report_1344_profiles;
create policy tenant_isolation_delete on accounter_schema.report_1344_profiles
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.report_1344_profiles;
create policy tenant_isolation_update on accounter_schema.report_1344_profiles
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
