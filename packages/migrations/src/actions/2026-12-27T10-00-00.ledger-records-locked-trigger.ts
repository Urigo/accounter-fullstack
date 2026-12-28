import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The database's own half of the ledger lock (#5742, gap 6): a ledger record that carries the
 * `locked` flag cannot be changed or deleted, whatever wrote the statement. The server already
 * refuses these writes (`LedgerProvider`); this covers what does not go through it: plain SQL, a
 * script, a migration, a provider written later.
 *
 * `ledger_records_refuse_locked_write` runs before UPDATE and DELETE, and only for a row whose
 * stored `locked` is true (the `WHEN` clause), so writes to open records pay nothing:
 *
 * - DELETE of a flagged row is refused.
 * - UPDATE of a flagged row is refused when it changes any column, the flag included: nothing in
 *   the application clears the flag, and reopening a period moves the lock date only. An UPDATE
 *   that leaves the row as it was is let through, so a statement over many rows that happens to
 *   rewrite a flagged one with the values it already has does not fail. `updated_at` is left out of
 *   that comparison: the table's own trigger sets it after this one.
 * - Setting the flag (`locked` false to true, which is what locking a period does) never reaches
 *   the function: the stored row is not flagged yet.
 * - INSERT is not covered. Whether a new record may be dated in a locked period depends on the lock
 *   date, which the server reads under the admin-context row lock; a trigger reading it would add a
 *   second lock order.
 *
 * It reads no other table. `TRUNCATE` does not fire row triggers, so resetting a demo or test
 * database is unaffected. Where flagged rows do have to go (a throwaway copy, a test's cleanup),
 * a superuser can run the statement with `SET LOCAL session_replication_role = replica`, or the
 * table's owner can disable the trigger.
 *
 * The error carries SQLSTATE 23001 (restrict_violation).
 *
 * Can run twice (`OR REPLACE`, trigger dropped first). The migrator runs forward only. To roll back
 * by hand:
 * ```sql
 * DROP TRIGGER IF EXISTS ledger_records_refuse_locked_write ON accounter_schema.ledger_records;
 * DROP FUNCTION IF EXISTS accounter_schema.refuse_locked_ledger_record_write();
 * ```
 */
export default {
  name: '2026-12-27T10-00-00.ledger-records-locked-trigger.sql',
  run: ({ sql }) => sql`
    CREATE OR REPLACE FUNCTION accounter_schema.refuse_locked_ledger_record_write()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION USING
          ERRCODE = 'restrict_violation',
          MESSAGE = format('Ledger record %s is locked and cannot be deleted', OLD.id),
          HINT = 'A record locked by the ledger lock never changes. Post a correction in the open period instead.';
      END IF;

      IF (to_jsonb(NEW) - 'updated_at') = (to_jsonb(OLD) - 'updated_at') THEN
        RETURN NEW;
      END IF;

      RAISE EXCEPTION USING
        ERRCODE = 'restrict_violation',
        MESSAGE = format('Ledger record %s is locked and cannot be changed', OLD.id),
        HINT = 'A record locked by the ledger lock never changes. Post a correction in the open period instead.';
    END;
    $$;

    COMMENT ON FUNCTION accounter_schema.refuse_locked_ledger_record_write() IS
      'Refuses a change to, or the deletion of, a ledger record that carries the locked flag (#5742)';

    DROP TRIGGER IF EXISTS ledger_records_refuse_locked_write ON accounter_schema.ledger_records;

    CREATE TRIGGER ledger_records_refuse_locked_write
      BEFORE UPDATE OR DELETE ON accounter_schema.ledger_records
      FOR EACH ROW
      WHEN (OLD.locked IS TRUE)
      EXECUTE FUNCTION accounter_schema.refuse_locked_ledger_record_write();
  `,
} satisfies MigrationExecutor;
