import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * A corrected event date for a securities execution, entered by hand with a note.
 *
 * The ledger and the capital gain price every securities execution at the representative rate of
 * the date it happened on, read from the bank's row (`security-event-date.helper.ts`). When that
 * date is wrong, the accountant enters the right one here. It is kept apart from the scraped row,
 * so a re-scrape, which may rewrite the row, does not overwrite it.
 *
 * One override per execution, hence `execution_id` as the key. Deleting the execution drops it.
 *
 * RLS follows `2026-10-21T14-00-00.charges-securities-executions`: reads follow the request's
 * business scope, writes are pinned to the write target, and the restrictive per-command policies
 * keep DELETE and UPDATE from reaching another in-scope business's rows.
 */
export default {
  name: '2026-12-22T15-00-00.security-execution-event-date-overrides.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.security_execution_event_date_overrides (
      execution_id UUID        NOT NULL
                               CONSTRAINT security_execution_event_date_overrides_pk PRIMARY KEY
                               CONSTRAINT security_execution_event_date_overrides_execution_id_fk
                                 REFERENCES accounter_schema.poalim_securities_transactions (id)
                                 ON DELETE CASCADE,
      owner_id     UUID        NOT NULL
                               CONSTRAINT security_execution_event_date_overrides_owner_id_fk
                                 REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      event_date   DATE        NOT NULL,
      note         TEXT        NOT NULL
                               CONSTRAINT security_execution_event_date_overrides_note_check
                                 CHECK (btrim(note) <> ''),
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    COMMENT ON TABLE accounter_schema.security_execution_event_date_overrides IS
      'A corrected event date for a securities execution, entered by hand with a note; the ledger and the capital gain price the execution at it instead of the date read from the scraped row';

    CREATE INDEX IF NOT EXISTS security_execution_event_date_overrides_owner_id_idx
      ON accounter_schema.security_execution_event_date_overrides (owner_id);

    ALTER TABLE accounter_schema.security_execution_event_date_overrides ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.security_execution_event_date_overrides FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.security_execution_event_date_overrides;
    CREATE POLICY tenant_isolation ON accounter_schema.security_execution_event_date_overrides
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.security_execution_event_date_overrides;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.security_execution_event_date_overrides
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.security_execution_event_date_overrides;
    CREATE POLICY tenant_isolation_update ON accounter_schema.security_execution_event_date_overrides
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
