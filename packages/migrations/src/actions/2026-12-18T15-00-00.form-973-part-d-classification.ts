import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * What form 973 Part D (R&D expenses and the nexus ratio) needs to classify the R&D lines of the
 * books, which the ledger cannot say by itself.
 *
 * On `businesses` (a tenant table, forced RLS by `owner_id`; two nullable columns change no policy):
 * - `related_party_relation`: how the business is related to the owner, for the subcontractor rows
 *   of Part D (related, row 22, or unrelated, row 23) and for deciding whether R&D abroad is
 *   qualifying. NULL means unrelated. Values: `PARENT`, `SUBSIDIARY`, `SISTER_COMPANY`,
 *   `CONTROLLING_SHAREHOLDER`, `RELATIVE`, `OTHER` (any other related party).
 * - `rnd_role`: the row of Part D the business's R&D lines go to. NULL means the default: R&D under
 *   sort code 924 is subcontractor work, anything else is direct. Values: `DIRECT` (row 20),
 *   `KNOWLEDGE_ACQUISITION` (row 21), `SUBCONTRACTOR` (row 22 or 23, by the relation) and
 *   `LOANED_EMPLOYER` (row 24).
 *
 * On `report_973_profiles` (per owner and tax year):
 * - `part_d_inputs`: `{ unrelatedAbroadQualifying, knowledgeAcquisitions: [{ description, amount,
 *   year, location, qualifying }] }`. `unrelatedAbroadQualifying` decides whether R&D by an unrelated
 *   party abroad is qualifying (absent = true); `knowledgeAcquisitions` are acquisitions that were
 *   capitalised and so are not in the R&D ledger (row 21): the amount, the year, whether the
 *   seller is in Israel (`ISRAEL`) or abroad (`ABROAD`), and whether regulation 4 or 7 makes it
 *   qualifying. Both blocks are read cumulatively over the years up to the report year: the
 *   overrides of every year, the latest winning per key, and the inputs block of the latest year
 *   that has one.
 * - `rnd_classification_overrides`: `[{ chargeId, taxCategoryId, row, location, qualifying }]`
 *   keyed by `(chargeId, taxCategoryId)`; each of `row` (20 to 24), `location` and `qualifying` is
 *   optional, and an absent member keeps the computed value. At most 500 entries.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.report_973_profiles DROP COLUMN IF EXISTS part_d_inputs,
 * DROP COLUMN IF EXISTS rnd_classification_overrides;
 * ALTER TABLE accounter_schema.businesses DROP COLUMN IF EXISTS related_party_relation,
 * DROP COLUMN IF EXISTS rnd_role;
 * DROP TYPE IF EXISTS accounter_schema.related_party_relation;
 * DROP TYPE IF EXISTS accounter_schema.rnd_role;`
 */
export default {
  name: '2026-12-18T15-00-00.form-973-part-d-classification.sql',
  run: ({ sql }) => sql`
DO $$
BEGIN
    CREATE TYPE accounter_schema.related_party_relation AS ENUM (
        'PARENT',
        'SUBSIDIARY',
        'SISTER_COMPANY',
        'CONTROLLING_SHAREHOLDER',
        'RELATIVE',
        'OTHER'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
    CREATE TYPE accounter_schema.rnd_role AS ENUM (
        'DIRECT',
        'KNOWLEDGE_ACQUISITION',
        'SUBCONTRACTOR',
        'LOANED_EMPLOYER'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

alter table accounter_schema.businesses
    add column if not exists related_party_relation accounter_schema.related_party_relation,
    add column if not exists rnd_role accounter_schema.rnd_role;

comment on column accounter_schema.businesses.related_party_relation is
    'How the business is related to the owner (form 973 Part D: related or unrelated R&D subcontractor, R&D abroad by a related party). NULL = unrelated.';
comment on column accounter_schema.businesses.rnd_role is
    'The row of form 973 Part D the R&D lines of this business go to: DIRECT, KNOWLEDGE_ACQUISITION, SUBCONTRACTOR or LOANED_EMPLOYER. NULL = default (sort code 924 is subcontractor work, anything else is direct).';

alter table accounter_schema.report_973_profiles
    add column if not exists part_d_inputs jsonb default '{}'::jsonb not null,
    add column if not exists rnd_classification_overrides jsonb default '[]'::jsonb not null;

alter table accounter_schema.report_973_profiles
    drop constraint if exists report_973_profiles_part_d_check;
alter table accounter_schema.report_973_profiles
    add constraint report_973_profiles_part_d_check
        check (
            jsonb_typeof(part_d_inputs) = 'object'
            and case
                when jsonb_typeof(rnd_classification_overrides) = 'array'
                    then jsonb_array_length(rnd_classification_overrides) <= 500
                else false
            end
        );

comment on column accounter_schema.report_973_profiles.part_d_inputs is
    '{ unrelatedAbroadQualifying, knowledgeAcquisitions: [{ description, amount, year, location, qualifying }] }: Part D settings and the capitalised knowledge acquisitions of row 21 (location is ISRAEL or ABROAD).';
comment on column accounter_schema.report_973_profiles.rnd_classification_overrides is
    '[{ chargeId, taxCategoryId, row, location, qualifying }]: overrides of the Part D classification of the R&D lines of a charge under a tax category; row is 20 to 24, location ISRAEL or ABROAD; absent members keep the computed value; at most 500.';
`,
} satisfies MigrationExecutor;
