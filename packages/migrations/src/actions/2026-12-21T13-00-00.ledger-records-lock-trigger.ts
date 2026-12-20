import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Database-level half of the ledger lock (#5742, bug 5): even raw SQL, or a code path that missed
 * the application checks, cannot change a reported ledger record or a record dated in the locked
 * period.
 *
 * `enforce_ledger_records_lock` runs before each ledger_records write:
 *
 * - INSERT: refused when the record's invoice_date or value_date is on or before its owner's
 *   `businesses_admin.ledger_lock`.
 * - UPDATE: the lock's own `SET locked = TRUE` (a flag-only change on an unflagged row) is allowed.
 *   Any other change is refused when the stored row is flagged `locked`, or when the old or new
 *   dates fall on or before the owner's lock date (moving a record into or out of the locked period
 *   needs the ledger reopened).
 * - DELETE: refused when the row is flagged `locked` or dated on or before its owner's lock date.
 *
 * The check reads the current lock date, so moving the lock back (reopening a period) allows new
 * entries in it again, while records already flagged stay immutable. A record with no owner has no
 * lock and is left to the foreign key / RLS policies.
 *
 * Can run twice (`OR REPLACE`, trigger dropped first). The migrator runs forward only. To roll back
 * by hand:
 * ```sql
 * DROP TRIGGER IF EXISTS enforce_ledger_records_lock ON accounter_schema.ledger_records;
 * DROP FUNCTION IF EXISTS accounter_schema.enforce_ledger_records_lock();
 * ```
 */
export default {
  name: '2026-12-21T13-00-00.ledger-records-lock-trigger.sql',
  run: ({ sql }) => sql`
    CREATE OR REPLACE FUNCTION accounter_schema.enforce_ledger_records_lock()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    DECLARE
      old_lock_date DATE;
      new_lock_date DATE;
    BEGIN
      IF TG_OP = 'INSERT' THEN
        IF NEW.owner_id IS NOT NULL THEN
          SELECT ledger_lock INTO new_lock_date
          FROM accounter_schema.businesses_admin
          WHERE id = NEW.owner_id;
          IF new_lock_date IS NOT NULL
            AND (NEW.invoice_date <= new_lock_date OR NEW.value_date <= new_lock_date) THEN
            RAISE EXCEPTION USING
              ERRCODE = '23514',
              MESSAGE = format(
                'Cannot insert ledger record dated on or before the ledger lock date %s (owner %s)',
                new_lock_date, NEW.owner_id
              );
          END IF;
        END IF;
        RETURN NEW;
      END IF;

      IF TG_OP = 'UPDATE' THEN
        -- The locking operation itself flags each unflagged record of the period. Allow it only
        -- when locked is the sole changed column (updated_at is set later by its own trigger).
        IF OLD.locked IS NOT TRUE
          AND NEW.locked IS TRUE
          AND (to_jsonb(OLD) - 'locked' - 'updated_at') = (to_jsonb(NEW) - 'locked' - 'updated_at') THEN
          RETURN NEW;
        END IF;

        IF NEW.locked IS DISTINCT FROM OLD.locked THEN
          RAISE EXCEPTION USING
            ERRCODE = '23514',
            MESSAGE = format(
              'The locked flag of ledger record %s can only be set by locking the ledger',
              OLD.id
            );
        END IF;

        IF OLD.locked IS TRUE THEN
          RAISE EXCEPTION USING
            ERRCODE = '23514',
            MESSAGE = format(
              'Ledger record %s is flagged as locked and cannot be changed', OLD.id
            );
        END IF;

        IF OLD.owner_id IS NOT NULL THEN
          SELECT ledger_lock INTO old_lock_date
          FROM accounter_schema.businesses_admin
          WHERE id = OLD.owner_id;
          IF old_lock_date IS NOT NULL
            AND (OLD.invoice_date <= old_lock_date OR OLD.value_date <= old_lock_date) THEN
            RAISE EXCEPTION USING
              ERRCODE = '23514',
              MESSAGE = format(
                'Cannot change ledger record %s dated on or before the ledger lock date %s',
                OLD.id, old_lock_date
              );
          END IF;
        END IF;

        IF NEW.owner_id IS NOT NULL THEN
          SELECT ledger_lock INTO new_lock_date
          FROM accounter_schema.businesses_admin
          WHERE id = NEW.owner_id;
          IF new_lock_date IS NOT NULL
            AND (NEW.invoice_date <= new_lock_date OR NEW.value_date <= new_lock_date) THEN
            RAISE EXCEPTION USING
              ERRCODE = '23514',
              MESSAGE = format(
                'Cannot write ledger record %s dated on or before the ledger lock date %s',
                NEW.id, new_lock_date
              );
          END IF;
        END IF;

        RETURN NEW;
      END IF;

      IF TG_OP = 'DELETE' THEN
        IF OLD.locked IS TRUE THEN
          RAISE EXCEPTION USING
            ERRCODE = '23514',
            MESSAGE = format(
              'Ledger record %s is flagged as locked and cannot be deleted', OLD.id
            );
        END IF;

        IF OLD.owner_id IS NOT NULL THEN
          SELECT ledger_lock INTO old_lock_date
          FROM accounter_schema.businesses_admin
          WHERE id = OLD.owner_id;
          IF old_lock_date IS NOT NULL
            AND (OLD.invoice_date <= old_lock_date OR OLD.value_date <= old_lock_date) THEN
            RAISE EXCEPTION USING
              ERRCODE = '23514',
              MESSAGE = format(
                'Cannot delete ledger record %s dated on or before the ledger lock date %s',
                OLD.id, old_lock_date
              );
          END IF;
        END IF;
        RETURN OLD;
      END IF;

      RETURN NEW;
    END;
    $$;

    COMMENT ON FUNCTION accounter_schema.enforce_ledger_records_lock() IS
      'Guards ledger_records against writes to flagged records or records dated on or before their owner''s ledger lock date (#5742)';

    DROP TRIGGER IF EXISTS enforce_ledger_records_lock ON accounter_schema.ledger_records;

    CREATE TRIGGER enforce_ledger_records_lock
      BEFORE INSERT OR UPDATE OR DELETE ON accounter_schema.ledger_records
      FOR EACH ROW EXECUTE FUNCTION accounter_schema.enforce_ledger_records_lock();
  `,
} satisfies MigrationExecutor;
