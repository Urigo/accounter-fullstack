import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Storage for the benefited intangible assets of a technological enterprise (נכס מוטב), per
 * tenant. Form 973 Part C names the asset (a patent, software, a plant breeders' right or other
 * know-how) the benefited income comes from, and Part D measures its research and development
 * (R&D) expenses and the nexus ratio from the asset's development start. Neither can be derived
 * from the books, so each asset is a row here.
 *
 * Columns:
 * - `kind`: which of the four boxes of Part C the asset ticks (`PATENT`, `SOFTWARE`,
 *   `PLANT_BREEDERS_RIGHT`, `OTHER_KNOWHOW`), a Postgres enum like `tax_incentive_regime`.
 * - `description`: the free text of the box (the asset, product or product group).
 * - `development_start_date`: where Part D's cumulative R&D starts.
 * - `from_year` / `to_year`: the tax years (inclusive) the asset is the enterprise's benefited
 *   asset; NULL `to_year` means still in force, as in `tax_incentive_regimes`. Assets may overlap
 *   in time: a company can have several, and Part C then warns that a per-asset annex is due.
 * - `product_group`: the label of the product group the enterprise elected to treat as one asset
 *   under regulation 5; NULL when it made no such election. Part C shows assets with the same
 *   label together. Part D pools every asset active in the tax year, whatever its label.
 * - `opening_qualifying_rd`, `opening_total_rd`, `opening_as_of_year`: the opening balance of
 *   Part D, for R&D spent before the books start. The balance covers R&D up to and including
 *   `opening_as_of_year`; Part D adds the books' R&D of the later years. Amounts are NIS and
 *   default to 0 (no opening balance). Qualifying R&D cannot exceed total R&D, and an amount above
 *   0 needs the year it is as of.
 *
 * Tenant RLS follows `2026-12-07T12-00-00.tax-incentive-regimes`. `id` defaults to `uuidv7()`, per
 * `uuidv7-id-defaults.test.ts`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.benefited_intangible_assets;
 * DROP TYPE IF EXISTS accounter_schema.benefited_intangible_asset_kind;`
 */
export default {
  name: '2026-12-18T13-00-00.benefited-intangible-assets.sql',
  run: ({ sql }) => sql`
DO $$
BEGIN
    CREATE TYPE accounter_schema.benefited_intangible_asset_kind AS ENUM (
        'PATENT',
        'SOFTWARE',
        'PLANT_BREEDERS_RIGHT',
        'OTHER_KNOWHOW'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

create table if not exists accounter_schema.benefited_intangible_assets
(
    id                      uuid        default uuidv7() not null
        constraint benefited_intangible_assets_pk
            primary key,
    owner_id                uuid                         not null
        constraint benefited_intangible_assets_businesses_id_fk
            references accounter_schema.businesses,
    kind                    accounter_schema.benefited_intangible_asset_kind not null,
    description             text                         not null,
    development_start_date  date                         not null,
    from_year               integer                      not null,
    to_year                 integer,
    product_group           text,
    opening_qualifying_rd   numeric(15, 2) default 0     not null,
    opening_total_rd        numeric(15, 2) default 0     not null,
    opening_as_of_year      integer,
    created_at              timestamptz default now()    not null,
    updated_at              timestamptz default now()    not null,
    constraint benefited_intangible_assets_description_check
        check (btrim(description) <> '' and char_length(description) <= 1000),
    constraint benefited_intangible_assets_product_group_check
        check (product_group is null or (btrim(product_group) <> '' and char_length(product_group) <= 200)),
    constraint benefited_intangible_assets_from_year_check
        check (from_year between 1959 and 2100),
    constraint benefited_intangible_assets_to_year_check
        check (to_year is null or to_year between 1959 and 2100),
    constraint benefited_intangible_assets_year_order_check
        check (to_year is null or from_year <= to_year),
    constraint benefited_intangible_assets_opening_amounts_check
        check (opening_qualifying_rd >= 0 and opening_total_rd >= 0),
    constraint benefited_intangible_assets_opening_qualifying_check
        check (opening_qualifying_rd <= opening_total_rd),
    constraint benefited_intangible_assets_opening_as_of_year_check
        check (opening_as_of_year is null or opening_as_of_year between 1959 and 2100),
    constraint benefited_intangible_assets_opening_needs_year_check
        check (opening_as_of_year is not null or opening_total_rd = 0)
);

comment on table accounter_schema.benefited_intangible_assets is
    'Benefited intangible assets of a technological enterprise (form 973 Parts C and D), per tenant. Assets may overlap in time.';
comment on column accounter_schema.benefited_intangible_assets.kind is
    'Which box of form 973 Part C the asset ticks: PATENT, SOFTWARE, PLANT_BREEDERS_RIGHT or OTHER_KNOWHOW.';
comment on column accounter_schema.benefited_intangible_assets.description is
    'The free text of the Part C box: the asset, product or product group.';
comment on column accounter_schema.benefited_intangible_assets.development_start_date is
    'When development of the asset started: Part D adds up the R&D expenses from this date.';
comment on column accounter_schema.benefited_intangible_assets.from_year is
    'First tax year (inclusive) the asset is the enterprise benefited asset.';
comment on column accounter_schema.benefited_intangible_assets.to_year is
    'Last tax year (inclusive) the asset is the enterprise benefited asset; NULL when still in force.';
comment on column accounter_schema.benefited_intangible_assets.product_group is
    'Label of the product group elected under regulation 5 to be treated as one asset; NULL when no such election was made. Part C shows assets with the same label together; Part D pools every active asset whatever its label.';
comment on column accounter_schema.benefited_intangible_assets.opening_qualifying_rd is
    'Opening balance of Part D (NIS), per asset: the qualifying R&D spent on this asset alone before the books start, up to and including opening_as_of_year. When several assets share the same pre-books R&D, enter it on one asset only. Part D sums the openings of all the assets active in the tax year.';
comment on column accounter_schema.benefited_intangible_assets.opening_total_rd is
    'Opening balance of Part D (NIS), per asset: the total R&D spent on this asset alone before the books start, up to and including opening_as_of_year. Not below the qualifying amount. When several assets share the same pre-books R&D, enter it on one asset only.';
comment on column accounter_schema.benefited_intangible_assets.opening_as_of_year is
    'The opening balance covers R&D up to and including this tax year (not before the year development started); Part D adds the books company-wide R&D of the later years, from the year after the latest opening_as_of_year of a pool. NULL when there is no opening balance.';

create index if not exists benefited_intangible_assets_owner_id_idx
    on accounter_schema.benefited_intangible_assets (owner_id);

drop trigger if exists update_benefited_intangible_assets_updated_at
    on accounter_schema.benefited_intangible_assets;

create trigger update_benefited_intangible_assets_updated_at
    before update
    on accounter_schema.benefited_intangible_assets
    for each row
execute procedure accounter_schema.update_general_updated_at();

alter table accounter_schema.benefited_intangible_assets enable row level security;
alter table accounter_schema.benefited_intangible_assets force row level security;

drop policy if exists tenant_isolation on accounter_schema.benefited_intangible_assets;
create policy tenant_isolation on accounter_schema.benefited_intangible_assets
    for all
    using (owner_id = any (accounter_schema.get_current_business_scope()))
    with check (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_delete on accounter_schema.benefited_intangible_assets;
create policy tenant_isolation_delete on accounter_schema.benefited_intangible_assets
    as restrictive
    for delete
    using (owner_id = accounter_schema.get_current_business_id());

drop policy if exists tenant_isolation_update on accounter_schema.benefited_intangible_assets;
create policy tenant_isolation_update on accounter_schema.benefited_intangible_assets
    as restrictive
    for update
    using (owner_id = accounter_schema.get_current_business_id());
`,
} satisfies MigrationExecutor;
