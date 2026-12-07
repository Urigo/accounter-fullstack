import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Storage for the answers on the annual notice of a technological / preferred enterprise,
 * form 973, that the books cannot supply, per tenant and tax year.
 *
 * `report_973_profiles` follows `report_1214_profiles` (see
 * `2026-11-25T12-00-00.report-1214-profile-and-shareholders`): one row per (owner, year) with the
 * composite primary key `(owner_id, year)`, one JSONB column per section in camelCase, object
 * sections defaulting to `{}` and the array section to `[]`, so a row created by a partial upsert
 * is always readable without null checks. There is no surrogate `id`, as in 1214.
 *
 * The sections, and the form fields they feed:
 * - `group_figures`: `{ groupRevenueBillions, groupEmployees, groupSalaries }`. The group revenue
 *   in NIS billions (footnote 6, special preferred technological enterprise at 10 billion or more)
 *   and the group employees and employer-cost salaries of Part E, rows 32 and 34, for the tax
 *   year.
 * - `part_e_baseline`: `{ israelEmployees, groupEmployees, israelSalaries, groupSalaries }`. The
 *   two-year average baseline of Part E (the two years before the first benefit year), a fixed
 *   fact that is stored per year like the rest of the profile. `israelEmployees` and
 *   `israelSalaries` override the average computed from the books; `groupEmployees` and
 *   `groupSalaries` are always inputs, since the books know nothing of the group. A year without
 *   its own baseline inherits the latest earlier one (the server's `getLatestPartEBaseline`), and
 *   saving a baseline on a later year supersedes it from then on.
 * - `competitive_enterprise`: `{ indirect, directOverride }`. Field 5: `indirect` marks an
 *   indirect competitive enterprise (section 18A(c)(2)), `directOverride` replaces the "direct"
 *   answer derived from the export-sales tests of form 901a. The two are independent here; the
 *   field is a choice, so the report raises an issue when both are ticked.
 * - `regulation_10`: `{ applied }`. Field 7, the transitional provision of regulation 10, which
 *   applied only to tax years up to 2021.
 * - `declaration`: `{ signerName, signerRole, signedOn }`. The signer of the declaration;
 *   `signedOn` is an ISO date (YYYY-MM-DD).
 * - `part_f_inputs`: `{ productionAttribution, marketingAttribution }`. Amounts for the income
 *   attributed to production and to marketing intangibles in Part F rows 36 and 37, which come
 *   from a transfer-pricing study.
 * - `cell_overrides`: `[{ cellId, value }]`. Values typed over computed cells of the form; `value`
 *   is a number or a string. The server stores the ids as given and the domain layer validates
 *   them against the form layout. At most 200 entries.
 *
 * The year range starts at 2017, the first year of the technological-enterprise regime. The
 * server API narrows it further, up to the current tenant year.
 *
 * Tenant RLS is identical to `report_1214_profiles`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.report_973_profiles;`
 */
export default {
  name: '2026-12-08T11-00-00.report-973-profiles.sql',
  run: ({ sql }) => sql`
create table if not exists accounter_schema.report_973_profiles
(
    owner_id               uuid                          not null
        constraint report_973_profiles_businesses_id_fk
            references accounter_schema.businesses,
    year                   smallint                      not null,
    group_figures          jsonb       default '{}'::jsonb not null,
    part_e_baseline        jsonb       default '{}'::jsonb not null,
    competitive_enterprise jsonb       default '{}'::jsonb not null,
    regulation_10          jsonb       default '{}'::jsonb not null,
    declaration            jsonb       default '{}'::jsonb not null,
    part_f_inputs          jsonb       default '{}'::jsonb not null,
    cell_overrides         jsonb       default '[]'::jsonb not null,
    created_at             timestamptz default now()     not null,
    updated_at             timestamptz default now()     not null,
    constraint report_973_profiles_pk
        primary key (owner_id, year),
    constraint report_973_profiles_year_check
        check (year between 2017 and 2100),
    constraint report_973_profiles_objects_check
        check (
            jsonb_typeof(group_figures) = 'object'
            and jsonb_typeof(part_e_baseline) = 'object'
            and jsonb_typeof(competitive_enterprise) = 'object'
            and jsonb_typeof(regulation_10) = 'object'
            and jsonb_typeof(declaration) = 'object'
            and jsonb_typeof(part_f_inputs) = 'object'
        ),
    constraint report_973_profiles_arrays_check
        check (
            case
                when jsonb_typeof(cell_overrides) = 'array'
                    then jsonb_array_length(cell_overrides) <= 200
                else false
            end
        )
);

comment on table accounter_schema.report_973_profiles is
    'Form 973 (annual notice of a technological / preferred enterprise) user-entered data per owner and tax year. JSONB members are camelCase.';
comment on column accounter_schema.report_973_profiles.group_figures is
    '{ groupRevenueBillions, groupEmployees, groupSalaries }: group revenue in NIS billions (field 6) and the group employees and employer-cost salaries of Part E rows 32 and 34 for the tax year.';
comment on column accounter_schema.report_973_profiles.part_e_baseline is
    '{ israelEmployees, groupEmployees, israelSalaries, groupSalaries }: the Part E two-year-average baseline. The Israel members override book-computed values; the group members are always inputs. A year without a baseline inherits the latest earlier one.';
comment on column accounter_schema.report_973_profiles.competitive_enterprise is
    '{ indirect, directOverride }: field 5. indirect marks an indirect competitive enterprise (s.18A(c)(2)); directOverride replaces the derived "direct" answer. Independent members; the report flags both ticked.';
comment on column accounter_schema.report_973_profiles.regulation_10 is
    '{ applied }: field 7, the regulation 10 transitional provision (tax years up to 2021 only).';
comment on column accounter_schema.report_973_profiles.declaration is
    '{ signerName, signerRole, signedOn }: the declaration signer; signedOn is YYYY-MM-DD.';
comment on column accounter_schema.report_973_profiles.part_f_inputs is
    '{ productionAttribution, marketingAttribution }: amounts of income attributed to production and marketing intangibles (Part F rows 36 and 37).';
comment on column accounter_schema.report_973_profiles.cell_overrides is
    '[{ cellId, value }]: values typed over computed form cells; value is a number or a string; at most 200; cellId is validated by the domain layer against the form layout.';

drop trigger if exists update_report_973_profiles_updated_at
    on accounter_schema.report_973_profiles;

create trigger update_report_973_profiles_updated_at
    before update
    on accounter_schema.report_973_profiles
    for each row
execute procedure accounter_schema.update_general_updated_at();

alter table accounter_schema.report_973_profiles enable row level security;
alter table accounter_schema.report_973_profiles force row level security;

drop policy if exists tenant_isolation on accounter_schema.report_973_profiles;
create policy tenant_isolation on accounter_schema.report_973_profiles
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.report_973_profiles;
create policy tenant_isolation_delete on accounter_schema.report_973_profiles
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.report_973_profiles;
create policy tenant_isolation_update on accounter_schema.report_973_profiles
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
