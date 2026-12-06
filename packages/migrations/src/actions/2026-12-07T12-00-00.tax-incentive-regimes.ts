import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Storage for a business's tax-incentive regimes under the Law for the Encouragement of Capital
 * Investments, 1959 (חוק עידוד השקעות הון), per tenant and year range.
 *
 * Until now the information was scattered: three booleans/dates in the 1214 profile JSONB
 * (`report_1214_profiles.declarations`, codes 849-852), codes 018 and 102 typed in by hand as
 * amount overrides, and a reduced `tax_rate` in `corporate_tax_variables` that only implied a
 * regime. `tax_incentive_regimes` records the regime itself, so those can be derived from it.
 *
 * One row is one regime held over a range of tax years (`from_year` to `to_year`, both inclusive;
 * NULL `to_year` means still in force). `regime` follows the Law: approved and benefited
 * enterprise (the legacy regimes), preferred / special preferred enterprise (2011 amendment) and
 * preferred / special preferred technology enterprise (2017 amendment). `is_industrial` marks an
 * industrial enterprise, which is what makes annual form 901a mandatory for the preferred regimes.
 * `development_area` is the area the enterprise is located in (A or other), which sets the rate.
 *
 * Rows of different regimes may overlap in time (a preferred and a technology enterprise can hold
 * at once, form 1214 code 102 = 6). Rows of the same regime for the same owner may not: this is
 * enforced here, in the database, by an exclusion constraint over `(owner_id, regime, years)`.
 * It needs `btree_gist` (equality on uuid and enum inside a GiST index), a contrib extension that
 * is trusted since PostgreSQL 13, enabled here the way `pg_trgm` is in
 * `2026-03-23T12-00-00.index-search-strings`. A database-level constraint, rather than a check in
 * the provider, also holds against concurrent inserts and against writes that bypass the server.
 *
 * Tenant RLS follows `2026-11-25T12-00-00.report-1214-profile-and-shareholders`. `id` defaults to
 * `uuidv7()`, per `uuidv7-id-defaults.test.ts`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.tax_incentive_regimes;
 * DROP TYPE IF EXISTS accounter_schema.tax_incentive_regime, accounter_schema.development_area;`
 */
export default {
  name: '2026-12-07T12-00-00.tax-incentive-regimes.sql',
  run: ({ sql }) => sql`
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

DO $$
BEGIN
    CREATE TYPE accounter_schema.tax_incentive_regime AS ENUM (
        'APPROVED_ENTERPRISE',
        'BENEFITED_ENTERPRISE',
        'PREFERRED_ENTERPRISE',
        'SPECIAL_PREFERRED_ENTERPRISE',
        'PREFERRED_TECHNOLOGY_ENTERPRISE',
        'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
    CREATE TYPE accounter_schema.development_area AS ENUM ('AREA_A', 'OTHER');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

create table if not exists accounter_schema.tax_incentive_regimes
(
    id                    uuid        default uuidv7()  not null
        constraint tax_incentive_regimes_pk
            primary key,
    owner_id              uuid                          not null
        constraint tax_incentive_regimes_businesses_id_fk
            references accounter_schema.businesses,
    regime                accounter_schema.tax_incentive_regime not null,
    is_industrial         boolean     default false     not null,
    development_area      accounter_schema.development_area,
    from_year             integer                       not null,
    to_year               integer,
    election_year         integer,
    form_908_filed_on     date,
    notice_date           date,
    tax_ruling_reference  text,
    created_at            timestamptz default now()     not null,
    updated_at            timestamptz default now()     not null,
    constraint tax_incentive_regimes_from_year_check
        check (from_year between 1959 and 2100),
    constraint tax_incentive_regimes_to_year_check
        check (to_year is null or to_year between 1959 and 2100),
    constraint tax_incentive_regimes_year_order_check
        check (to_year is null or from_year <= to_year),
    constraint tax_incentive_regimes_election_year_check
        check (election_year is null or election_year between 1959 and 2100),
    -- same regime, same owner: the year ranges may not overlap (NULL to_year = unbounded)
    constraint tax_incentive_regimes_no_overlap
        exclude using gist (
            owner_id with =,
            regime with =,
            int4range(from_year, to_year + 1) with &&
        )
);

comment on table accounter_schema.tax_incentive_regimes is
    'Tax-incentive regimes (Law for the Encouragement of Capital Investments, 1959) a business holds, per year range. Rows of different regimes may overlap; rows of the same regime and owner may not.';
comment on column accounter_schema.tax_incentive_regimes.regime is
    'APPROVED/BENEFITED are the legacy regimes; PREFERRED/SPECIAL_PREFERRED are the 2011 amendment; the *_TECHNOLOGY_* ones are the 2017 amendment.';
comment on column accounter_schema.tax_incentive_regimes.is_industrial is
    'Industrial enterprise. A preferred or special preferred industrial enterprise files annual form 901a.';
comment on column accounter_schema.tax_incentive_regimes.development_area is
    'Development area the enterprise is located in (AREA_A or OTHER); NULL when not set.';
comment on column accounter_schema.tax_incentive_regimes.from_year is
    'First tax year (inclusive) the regime applies to.';
comment on column accounter_schema.tax_incentive_regimes.to_year is
    'Last tax year (inclusive) the regime applies to; NULL when still in force.';
comment on column accounter_schema.tax_incentive_regimes.election_year is
    'Tax year in which the enterprise elected to join the regime (שנת הבחירה), when relevant.';
comment on column accounter_schema.tax_incentive_regimes.form_908_filed_on is
    'Date form 908 (notice of the election of a preferred enterprise) was filed; NULL when not filed.';
comment on column accounter_schema.tax_incentive_regimes.notice_date is
    'Date of the notice to the Tax Authority about the enterprise (form 1214 fields 851-852).';
comment on column accounter_schema.tax_incentive_regimes.tax_ruling_reference is
    'Reference of the tax ruling or approval certificate, free text.';

create index if not exists tax_incentive_regimes_owner_id_idx
    on accounter_schema.tax_incentive_regimes (owner_id);

drop trigger if exists update_tax_incentive_regimes_updated_at
    on accounter_schema.tax_incentive_regimes;

create trigger update_tax_incentive_regimes_updated_at
    before update
    on accounter_schema.tax_incentive_regimes
    for each row
execute procedure accounter_schema.update_general_updated_at();

alter table accounter_schema.tax_incentive_regimes enable row level security;
alter table accounter_schema.tax_incentive_regimes force row level security;

drop policy if exists tenant_isolation on accounter_schema.tax_incentive_regimes;
create policy tenant_isolation on accounter_schema.tax_incentive_regimes
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.tax_incentive_regimes;
create policy tenant_isolation_delete on accounter_schema.tax_incentive_regimes
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.tax_incentive_regimes;
create policy tenant_isolation_update on accounter_schema.tax_incentive_regimes
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
