import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Converges databases that applied the first version of `2026-12-07T12-00-00.tax-incentive-regimes`
 * onto the current one.
 *
 * That first version kept rows of the same regime and owner from overlapping with an exclusion
 * constraint, `tax_incentive_regimes_no_overlap`, which needs the `btree_gist` extension. Azure
 * Database for PostgreSQL (staging and production) refuses `btree_gist`, so the migration was
 * rewritten to enforce the same rule with a trigger instead, and never applied there in its first
 * form. Local and test databases may have applied it, and this migration replaces the constraint
 * with the trigger on them.
 *
 * On a database that ran the current version it changes nothing: the constraint is not there, and
 * the function and trigger are recreated as they are. The `btree_gist` extension is left where it
 * was installed: nothing depends on it once the constraint is gone, and dropping it could fail for
 * lack of privileges.
 */
export default {
  name: '2026-12-07T18-00-00.tax-incentive-regimes-overlap-trigger.sql',
  run: ({ sql }) => sql`
alter table accounter_schema.tax_incentive_regimes
    drop constraint if exists tax_incentive_regimes_no_overlap;

-- same regime, same owner: the year ranges may not overlap (NULL to_year = unbounded)
create or replace function accounter_schema.tax_incentive_regimes_check_no_overlap()
    returns trigger
    language plpgsql
as
$$
BEGIN
    PERFORM pg_advisory_xact_lock(
        hashtextextended('tax_incentive_regimes:' || NEW.owner_id::text || ':' || NEW.regime::text, 0)
    );

    IF EXISTS (
        SELECT 1
        FROM accounter_schema.tax_incentive_regimes r
        WHERE r.owner_id = NEW.owner_id
          AND r.regime = NEW.regime
          AND r.id <> NEW.id
          AND int4range(r.from_year, r.to_year + 1) && int4range(NEW.from_year, NEW.to_year + 1)
    ) THEN
        RAISE EXCEPTION 'tax incentive regime % of owner % overlaps another row of the same regime',
            NEW.regime, NEW.owner_id
            USING ERRCODE = 'exclusion_violation',
                  CONSTRAINT = 'tax_incentive_regimes_no_overlap',
                  TABLE = 'tax_incentive_regimes',
                  SCHEMA = 'accounter_schema';
    END IF;

    RETURN NEW;
END;
$$;

drop trigger if exists tax_incentive_regimes_no_overlap
    on accounter_schema.tax_incentive_regimes;

create trigger tax_incentive_regimes_no_overlap
    before insert or update of owner_id, regime, from_year, to_year
    on accounter_schema.tax_incentive_regimes
    for each row
execute procedure accounter_schema.tax_incentive_regimes_check_no_overlap();
`,
} satisfies MigrationExecutor;
