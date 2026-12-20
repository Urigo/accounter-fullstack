import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The conditions of a tax ruling, as setup data of the tax incentive regime they belong to, and the
 * development area a person sets on a subcontractor.
 *
 * Until now the corporate tax ruling compliance report hard-coded three conditions (R&D at least 7%
 * of income, local and foreign development subcontracting under 10% of R&D). Rulings differ between
 * companies and can change between years, so each condition is a row of
 * `tax_ruling_conditions`, a child of `tax_incentive_regimes`:
 *
 * - `kind`: what is measured (`RND_SHARE_OF_INCOME`, `LOCAL_SUBCONTRACTING_SHARE_OF_RND`,
 *   `FOREIGN_SUBCONTRACTING_SHARE_OF_RND`); a Postgres enum, extended when a ruling needs another.
 * - `direction`: `AT_LEAST` (the ratio must reach the threshold) or `UNDER` (it must stay below).
 * - `threshold_percent`: the threshold, in percent (7 is 7%).
 * - `from_year` / `to_year`: the tax years (inclusive) the condition applies to, within the years of
 *   its regime; NULL on either side means the regime's own bound.
 * - `exclude_area_a`: for the local subcontracting condition, whether subcontractors in development
 *   area A are left out of the base (the usual wording: "in Israel, outside development area A").
 *   Default true; ignored by the other kinds.
 *
 * The owner of a condition is the owner of its regime: the foreign key is on `(regime_id,
 * owner_id)`, against a unique constraint this migration adds to `tax_incentive_regimes`. Deleting
 * a regime deletes its conditions.
 *
 * `business_development_areas` holds the development area a person set on a business (`AREA_A` or
 * `OTHER`), with the note that justifies it, per owner. The report derives a subcontractor's area
 * from its city and the published list of development area A; this row overrides it where the city
 * cannot tell (an industrial zone, a high-technology enterprise in Jerusalem, a city missing from
 * the locality register). The address itself stays on `businesses` (`city`, `country`).
 *
 * Tenant RLS follows `2026-12-07T12-00-00.tax-incentive-regimes`. `id` defaults to `uuidv7()`, per
 * `uuidv7-id-defaults.test.ts`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.tax_ruling_conditions, accounter_schema.business_development_areas;
 * ALTER TABLE accounter_schema.tax_incentive_regimes DROP CONSTRAINT IF EXISTS tax_incentive_regimes_id_owner_id_key;
 * DROP TYPE IF EXISTS accounter_schema.tax_ruling_condition_kind, accounter_schema.tax_ruling_condition_direction;`
 */
export default {
  name: '2026-12-21T13-00-00.tax-ruling-conditions.sql',
  run: ({ sql }) => sql`
DO $$
BEGIN
    CREATE TYPE accounter_schema.tax_ruling_condition_kind AS ENUM (
        'RND_SHARE_OF_INCOME',
        'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
        'FOREIGN_SUBCONTRACTING_SHARE_OF_RND'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
    CREATE TYPE accounter_schema.tax_ruling_condition_direction AS ENUM ('AT_LEAST', 'UNDER');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
    ALTER TABLE accounter_schema.tax_incentive_regimes
        ADD CONSTRAINT tax_incentive_regimes_id_owner_id_key UNIQUE (id, owner_id);
EXCEPTION
    WHEN duplicate_table OR duplicate_object THEN NULL;
END
$$;

create table if not exists accounter_schema.tax_ruling_conditions
(
    id                 uuid        default uuidv7() not null
        constraint tax_ruling_conditions_pk
            primary key,
    owner_id           uuid                         not null,
    regime_id          uuid                         not null,
    kind               accounter_schema.tax_ruling_condition_kind not null,
    direction          accounter_schema.tax_ruling_condition_direction not null,
    threshold_percent  numeric(7, 4)                not null,
    from_year          integer,
    to_year            integer,
    exclude_area_a     boolean     default true     not null,
    created_at         timestamptz default now()    not null,
    updated_at         timestamptz default now()    not null,
    constraint tax_ruling_conditions_regime_fk
        foreign key (regime_id, owner_id)
            references accounter_schema.tax_incentive_regimes (id, owner_id)
            on delete cascade,
    constraint tax_ruling_conditions_threshold_check
        check (threshold_percent >= 0 and threshold_percent <= 100),
    constraint tax_ruling_conditions_from_year_check
        check (from_year is null or from_year between 1959 and 2100),
    constraint tax_ruling_conditions_to_year_check
        check (to_year is null or to_year between 1959 and 2100),
    constraint tax_ruling_conditions_year_order_check
        check (from_year is null or to_year is null or from_year <= to_year)
);

comment on table accounter_schema.tax_ruling_conditions is
    'Conditions of the tax ruling of a tax incentive regime (thresholds the corporate tax ruling compliance report checks), per tenant.';
comment on column accounter_schema.tax_ruling_conditions.kind is
    'What is measured: RND_SHARE_OF_INCOME, LOCAL_SUBCONTRACTING_SHARE_OF_RND or FOREIGN_SUBCONTRACTING_SHARE_OF_RND.';
comment on column accounter_schema.tax_ruling_conditions.direction is
    'AT_LEAST: the ratio must reach the threshold; UNDER: it must stay below it.';
comment on column accounter_schema.tax_ruling_conditions.threshold_percent is
    'The threshold in percent (7 is 7%).';
comment on column accounter_schema.tax_ruling_conditions.from_year is
    'First tax year (inclusive) the condition applies to; NULL = from the first year of the regime.';
comment on column accounter_schema.tax_ruling_conditions.to_year is
    'Last tax year (inclusive) the condition applies to; NULL = to the last year of the regime.';
comment on column accounter_schema.tax_ruling_conditions.exclude_area_a is
    'Local subcontracting only: subcontractors in development area A are left out of the base. Ignored by the other kinds.';

create index if not exists tax_ruling_conditions_regime_id_idx
    on accounter_schema.tax_ruling_conditions (regime_id);
create index if not exists tax_ruling_conditions_owner_id_idx
    on accounter_schema.tax_ruling_conditions (owner_id);

drop trigger if exists update_tax_ruling_conditions_updated_at
    on accounter_schema.tax_ruling_conditions;

create trigger update_tax_ruling_conditions_updated_at
    before update
    on accounter_schema.tax_ruling_conditions
    for each row
execute procedure accounter_schema.update_general_updated_at();

alter table accounter_schema.tax_ruling_conditions enable row level security;
alter table accounter_schema.tax_ruling_conditions force row level security;

drop policy if exists tenant_isolation on accounter_schema.tax_ruling_conditions;
create policy tenant_isolation on accounter_schema.tax_ruling_conditions
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.tax_ruling_conditions;
create policy tenant_isolation_delete on accounter_schema.tax_ruling_conditions
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.tax_ruling_conditions;
create policy tenant_isolation_update on accounter_schema.tax_ruling_conditions
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());

create table if not exists accounter_schema.business_development_areas
(
    id                uuid        default uuidv7() not null
        constraint business_development_areas_pk
            primary key,
    owner_id          uuid                         not null
        constraint business_development_areas_owner_fk
            references accounter_schema.businesses,
    business_id       uuid                         not null
        constraint business_development_areas_business_fk
            references accounter_schema.businesses
            on delete cascade,
    development_area  accounter_schema.development_area not null,
    note              text                         not null,
    created_at        timestamptz default now()    not null,
    updated_at        timestamptz default now()    not null,
    constraint business_development_areas_owner_business_key
        unique (owner_id, business_id),
    constraint business_development_areas_area_check
        check (development_area in ('AREA_A', 'OTHER')),
    constraint business_development_areas_note_check
        check (btrim(note) <> '' and char_length(note) <= 1000)
);

comment on table accounter_schema.business_development_areas is
    'Development area (AREA_A or OTHER) a person set on a business, overriding the one derived from its city and the published development area A list, with the note that justifies it. Per tenant.';

drop trigger if exists update_business_development_areas_updated_at
    on accounter_schema.business_development_areas;

create trigger update_business_development_areas_updated_at
    before update
    on accounter_schema.business_development_areas
    for each row
execute procedure accounter_schema.update_general_updated_at();

alter table accounter_schema.business_development_areas enable row level security;
alter table accounter_schema.business_development_areas force row level security;

drop policy if exists tenant_isolation on accounter_schema.business_development_areas;
create policy tenant_isolation on accounter_schema.business_development_areas
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.business_development_areas;
create policy tenant_isolation_delete on accounter_schema.business_development_areas
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.business_development_areas;
create policy tenant_isolation_update on accounter_schema.business_development_areas
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
