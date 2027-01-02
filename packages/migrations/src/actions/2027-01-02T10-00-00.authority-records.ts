import { sql as slonikSql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * What the government authorities hold about a business, kept as dated snapshots, so that it can
 * be held against the books.
 *
 * - `authority_accounts`: a file the business has at an authority (VAT, income tax, withholding,
 *   National Insurance, the Companies Registrar record). One of each kind per business.
 * - `authority_snapshots`: one capture of one view (a screen or report of the authority's system)
 *   on one date. A snapshot is a DRAFT until a person confirms it; a confirmed snapshot of a view
 *   that shows a state replaces the one before it (REPLACED), which is kept. Nothing is ever
 *   overwritten.
 * - `authority_snapshot_files`: the exported file a snapshot was read from, kept as it was
 *   received. The files are tax records of the business, so they are stored here and served only
 *   to its owner and accountant, and not at the document storage, whose addresses open without
 *   signing in.
 * - `authority_balance_lines`, `authority_events`, `authority_filings`, `authority_notices`,
 *   `authority_facts`: the rows of a snapshot. Amounts are signed from the side of the business:
 *   positive is what it owes the authority. `fingerprint` and `filing_key` are what a row is
 *   known by across snapshots, so that exports that overlap count a movement once.
 * - `authority_difference_resolutions`: what a person decided about a difference between the
 *   authority and the books. It is tied to a subject (a balance line, a period, a movement, a
 *   detail) and not to a row, and records the difference it was written for: when the amounts
 *   move, the difference opens again.
 * - `captured_by`, `confirmed_by`, `created_by` and `resolved_by` are user ids with no foreign
 *   key, as in `report_1323_finals`: a user who leaves the business keeps what they did.
 * - All tables are new and empty, so their foreign keys have no rows to validate (FORCE
 *   row-level security hides them from the table's owner).
 *
 * Row-level security is the tenant one of `2026-12-20T10-02-00.rls-discussion-tables`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.authority_difference_resolutions,
 * accounter_schema.authority_facts, accounter_schema.authority_notices,
 * accounter_schema.authority_filings, accounter_schema.authority_events,
 * accounter_schema.authority_balance_lines, accounter_schema.authority_snapshot_files,
 * accounter_schema.authority_snapshots, accounter_schema.authority_accounts;`
 */

const TABLES = [
  'authority_accounts',
  'authority_snapshots',
  'authority_snapshot_files',
  'authority_balance_lines',
  'authority_events',
  'authority_filings',
  'authority_notices',
  'authority_facts',
  'authority_difference_resolutions',
] as const;

/** The tables whose rows change after they were written. */
const TABLES_WITH_UPDATED_AT = [
  'authority_accounts',
  'authority_snapshots',
  'authority_difference_resolutions',
] as const;

export default {
  name: '2027-01-02T10-00-00.authority-records.sql',
  run: async ({ sql, connection }) => {
    await connection.query(sql`
      CREATE TABLE IF NOT EXISTS accounter_schema.authority_accounts (
        id                  UUID        NOT NULL DEFAULT uuidv7()
                            CONSTRAINT authority_accounts_pk PRIMARY KEY,
        owner_id            UUID        NOT NULL
                            CONSTRAINT authority_accounts_owner_id_fk
                              REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        kind                TEXT        NOT NULL
                            CONSTRAINT authority_accounts_kind_check
                              CHECK (kind IN ('VAT', 'INCOME_TAX', 'WITHHOLDING', 'NATIONAL_INSURANCE', 'COMPANY_RECORD')),
        file_number         TEXT,
        reporting_frequency TEXT
                            CONSTRAINT authority_accounts_reporting_frequency_check
                              CHECK (reporting_frequency IN ('MONTHLY', 'BI_MONTHLY')),
        note                TEXT,
        created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT authority_accounts_owner_kind_key UNIQUE (owner_id, kind)
      );

      COMMENT ON TABLE accounter_schema.authority_accounts IS
        'A file a business has at a government authority: VAT, income tax, withholding, National Insurance or its Companies Registrar record';
      COMMENT ON COLUMN accounter_schema.authority_accounts.file_number IS
        'The number of the file at the authority';
      COMMENT ON COLUMN accounter_schema.authority_accounts.reporting_frequency IS
        'How often the business reports on this file; decides which periods a year is expected to have';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_snapshots (
        id             UUID        NOT NULL DEFAULT uuidv7()
                       CONSTRAINT authority_snapshots_pk PRIMARY KEY,
        owner_id       UUID        NOT NULL
                       CONSTRAINT authority_snapshots_owner_id_fk
                         REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        account_id     UUID        NOT NULL
                       CONSTRAINT authority_snapshots_account_id_fk
                         REFERENCES accounter_schema.authority_accounts (id) ON DELETE CASCADE,
        view_key       TEXT        NOT NULL,
        as_of_date     DATE        NOT NULL,
        period_from    DATE,
        period_to      DATE,
        capture_method TEXT        NOT NULL
                       CONSTRAINT authority_snapshots_capture_method_check
                         CHECK (capture_method IN ('TYPED', 'DOCUMENT_READING', 'FILE_IMPORT', 'API')),
        status         TEXT        NOT NULL DEFAULT 'DRAFT'
                       CONSTRAINT authority_snapshots_status_check
                         CHECK (status IN ('DRAFT', 'CONFIRMED', 'REPLACED')),
        printed_totals JSONB
                       CONSTRAINT authority_snapshots_printed_totals_check
                         CHECK (printed_totals IS NULL OR jsonb_typeof(printed_totals) = 'object'),
        note           TEXT,
        captured_by    UUID,
        confirmed_by   UUID,
        confirmed_at   TIMESTAMPTZ,
        replaced_by    UUID
                       CONSTRAINT authority_snapshots_replaced_by_fk
                         REFERENCES accounter_schema.authority_snapshots (id) ON DELETE SET NULL,
        created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS authority_snapshots_account_view_idx
        ON accounter_schema.authority_snapshots (owner_id, account_id, view_key, status, as_of_date DESC);

      COMMENT ON TABLE accounter_schema.authority_snapshots IS
        'One capture of one view of an authority system on one date; a draft until a person confirms it, and never overwritten';
      COMMENT ON COLUMN accounter_schema.authority_snapshots.view_key IS
        'Which screen or report was captured; the list is in the server (views.helper.ts)';
      COMMENT ON COLUMN accounter_schema.authority_snapshots.as_of_date IS
        'The date the authority showed this on';
      COMMENT ON COLUMN accounter_schema.authority_snapshots.printed_totals IS
        'The totals printed on the exported page; the rows are checked against them before the snapshot can be confirmed';
      COMMENT ON COLUMN accounter_schema.authority_snapshots.replaced_by IS
        'The later snapshot of the same view that replaced this one';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_snapshot_files (
        id          UUID        NOT NULL DEFAULT uuidv7()
                    CONSTRAINT authority_snapshot_files_pk PRIMARY KEY,
        owner_id    UUID        NOT NULL
                    CONSTRAINT authority_snapshot_files_owner_id_fk
                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        snapshot_id UUID        NOT NULL
                    CONSTRAINT authority_snapshot_files_snapshot_id_fk
                      REFERENCES accounter_schema.authority_snapshots (id) ON DELETE CASCADE,
        file_name   TEXT        NOT NULL,
        mime_type   TEXT        NOT NULL,
        content     BYTEA       NOT NULL,
        created_by  UUID,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS authority_snapshot_files_snapshot_idx
        ON accounter_schema.authority_snapshot_files (owner_id, snapshot_id);

      COMMENT ON TABLE accounter_schema.authority_snapshot_files IS
        'The exported file a snapshot was read from, kept as it was received';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_balance_lines (
        id                   UUID           NOT NULL DEFAULT uuidv7()
                             CONSTRAINT authority_balance_lines_pk PRIMARY KEY,
        owner_id             UUID           NOT NULL
                             CONSTRAINT authority_balance_lines_owner_id_fk
                               REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        snapshot_id          UUID           NOT NULL
                             CONSTRAINT authority_balance_lines_snapshot_id_fk
                               REFERENCES accounter_schema.authority_snapshots (id) ON DELETE CASCADE,
        position             INT            NOT NULL,
        tax_year             INT,
        topic_code           TEXT,
        topic_label          TEXT,
        charge               NUMERIC(14, 2),
        interest_and_linkage NUMERIC(14, 2),
        fines                NUMERIC(14, 2),
        reliefs              NUMERIC(14, 2),
        payments             NUMERIC(14, 2),
        balance              NUMERIC(14, 2) NOT NULL
      );

      CREATE INDEX IF NOT EXISTS authority_balance_lines_snapshot_idx
        ON accounter_schema.authority_balance_lines (owner_id, snapshot_id);

      COMMENT ON TABLE accounter_schema.authority_balance_lines IS
        'A line of a balance summary an authority shows: what the business owes for a year or a topic';
      COMMENT ON COLUMN accounter_schema.authority_balance_lines.balance IS
        'Positive is what the business owes the authority, negative is in its favour';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_events (
        id                UUID           NOT NULL DEFAULT uuidv7()
                          CONSTRAINT authority_events_pk PRIMARY KEY,
        owner_id          UUID           NOT NULL
                          CONSTRAINT authority_events_owner_id_fk
                            REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        snapshot_id       UUID           NOT NULL
                          CONSTRAINT authority_events_snapshot_id_fk
                            REFERENCES accounter_schema.authority_snapshots (id) ON DELETE CASCADE,
        position          INT            NOT NULL,
        registration_date DATE,
        value_date        DATE,
        period            TEXT,
        tax_year          INT,
        topic_code        TEXT,
        topic_label       TEXT,
        event_code        TEXT,
        event_label       TEXT,
        meaning           TEXT           NOT NULL
                          CONSTRAINT authority_events_meaning_check
                            CHECK (meaning IN ('CHARGE', 'CREDIT', 'PAYMENT', 'REFUND', 'OFFSET', 'FINE', 'INTEREST', 'ADJUSTMENT', 'OTHER')),
        amount            NUMERIC(14, 2) NOT NULL,
        reference         TEXT,
        details           JSONB,
        fingerprint       TEXT           NOT NULL
      );

      CREATE INDEX IF NOT EXISTS authority_events_snapshot_idx
        ON accounter_schema.authority_events (owner_id, snapshot_id);

      COMMENT ON TABLE accounter_schema.authority_events IS
        'A movement on a file at an authority: a charge, a payment, a refund, an offset, a fine';
      COMMENT ON COLUMN accounter_schema.authority_events.event_code IS
        'The code of the movement as the authority gives it';
      COMMENT ON COLUMN accounter_schema.authority_events.meaning IS
        'What the movement is, whatever its code; the comparison with the books works on this';
      COMMENT ON COLUMN accounter_schema.authority_events.amount IS
        'Positive is what the business owes the authority, negative is in its favour';
      COMMENT ON COLUMN accounter_schema.authority_events.fingerprint IS
        'What the movement is known by across snapshots, so that exports that overlap count it once';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_filings (
        id              UUID           NOT NULL DEFAULT uuidv7()
                        CONSTRAINT authority_filings_pk PRIMARY KEY,
        owner_id        UUID           NOT NULL
                        CONSTRAINT authority_filings_owner_id_fk
                          REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        snapshot_id     UUID           NOT NULL
                        CONSTRAINT authority_filings_snapshot_id_fk
                          REFERENCES accounter_schema.authority_snapshots (id) ON DELETE CASCADE,
        position        INT            NOT NULL,
        form            TEXT           NOT NULL,
        period_from     DATE,
        period_to       DATE,
        tax_year        INT,
        required        BOOLEAN,
        filed           BOOLEAN,
        transmitted_at  DATE,
        filed_at        DATE,
        version         TEXT           NOT NULL DEFAULT 'ORIGINAL'
                        CONSTRAINT authority_filings_version_check
                          CHECK (version IN ('ORIGINAL', 'AMENDED', 'SET_BY_AUTHORITY')),
        assessment_type TEXT,
        days_late       INT,
        figures         JSONB          NOT NULL DEFAULT '{}'::jsonb
                        CONSTRAINT authority_filings_figures_check
                          CHECK (jsonb_typeof(figures) = 'object'),
        amount_due      NUMERIC(14, 2),
        reference       TEXT,
        filing_key      TEXT           NOT NULL
      );

      CREATE INDEX IF NOT EXISTS authority_filings_snapshot_idx
        ON accounter_schema.authority_filings (owner_id, snapshot_id);

      COMMENT ON TABLE accounter_schema.authority_filings IS
        'A report as an authority holds it: a periodic VAT or withholding report, an annual report, an assessment';
      COMMENT ON COLUMN accounter_schema.authority_filings.version IS
        'Whether this is the report as first filed, an amended one, or figures the authority set itself';
      COMMENT ON COLUMN accounter_schema.authority_filings.figures IS
        'The figures of the report, as an object by field name';
      COMMENT ON COLUMN accounter_schema.authority_filings.filing_key IS
        'The form and period the row is the report of; versions of one report share it';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_notices (
        id          UUID           NOT NULL DEFAULT uuidv7()
                    CONSTRAINT authority_notices_pk PRIMARY KEY,
        owner_id    UUID           NOT NULL
                    CONSTRAINT authority_notices_owner_id_fk
                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        snapshot_id UUID           NOT NULL
                    CONSTRAINT authority_notices_snapshot_id_fk
                      REFERENCES accounter_schema.authority_snapshots (id) ON DELETE CASCADE,
        position    INT            NOT NULL,
        notice_type TEXT           NOT NULL,
        period      TEXT,
        tax_year    INT,
        amount      NUMERIC(14, 2),
        state       TEXT,
        issued_at   DATE,
        due_at      DATE,
        reference   TEXT,
        details     JSONB,
        fingerprint TEXT           NOT NULL
      );

      CREATE INDEX IF NOT EXISTS authority_notices_snapshot_idx
        ON accounter_schema.authority_notices (owner_id, snapshot_id);

      COMMENT ON TABLE accounter_schema.authority_notices IS
        'A letter, demand or certificate an authority issued for the business';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_facts (
        id          UUID NOT NULL DEFAULT uuidv7()
                    CONSTRAINT authority_facts_pk PRIMARY KEY,
        owner_id    UUID NOT NULL
                    CONSTRAINT authority_facts_owner_id_fk
                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        snapshot_id UUID NOT NULL
                    CONSTRAINT authority_facts_snapshot_id_fk
                      REFERENCES accounter_schema.authority_snapshots (id) ON DELETE CASCADE,
        position    INT  NOT NULL,
        key         TEXT NOT NULL,
        value       TEXT NOT NULL,
        valid_from  DATE
      );

      CREATE INDEX IF NOT EXISTS authority_facts_snapshot_idx
        ON accounter_schema.authority_facts (owner_id, snapshot_id);

      COMMENT ON TABLE accounter_schema.authority_facts IS
        'A detail an authority has on record about the business: its address, its reporting frequency, its advance rate';

      CREATE TABLE IF NOT EXISTS accounter_schema.authority_difference_resolutions (
        id              UUID           NOT NULL DEFAULT uuidv7()
                        CONSTRAINT authority_difference_resolutions_pk PRIMARY KEY,
        owner_id        UUID           NOT NULL
                        CONSTRAINT authority_difference_resolutions_owner_id_fk
                          REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        account_id      UUID           NOT NULL
                        CONSTRAINT authority_difference_resolutions_account_id_fk
                          REFERENCES accounter_schema.authority_accounts (id) ON DELETE CASCADE,
        subject_key     TEXT           NOT NULL,
        kind            TEXT           NOT NULL
                        CONSTRAINT authority_difference_resolutions_kind_check
                          CHECK (kind IN ('EXPLAINED', 'BOOKED', 'RAISED_WITH_AUTHORITY')),
        note            TEXT           NOT NULL,
        authority_value TEXT,
        books_value     TEXT,
        difference      NUMERIC(14, 2),
        charge_id       UUID
                        CONSTRAINT authority_difference_resolutions_charge_id_fk
                          REFERENCES accounter_schema.charges (id) ON DELETE SET NULL,
        resolved_by     UUID,
        resolved_at     TIMESTAMPTZ    NOT NULL DEFAULT now(),
        created_at      TIMESTAMPTZ    NOT NULL DEFAULT now(),
        updated_at      TIMESTAMPTZ    NOT NULL DEFAULT now(),
        CONSTRAINT authority_difference_resolutions_subject_key UNIQUE (account_id, subject_key)
      );

      CREATE INDEX IF NOT EXISTS authority_difference_resolutions_owner_idx
        ON accounter_schema.authority_difference_resolutions (owner_id, account_id);

      COMMENT ON TABLE accounter_schema.authority_difference_resolutions IS
        'What a person decided about a difference between an authority and the books; it holds for the difference it was written for';
      COMMENT ON COLUMN accounter_schema.authority_difference_resolutions.subject_key IS
        'What the difference is about: a balance line, a period, a movement or a detail, by a key that outlives the snapshot it was seen in';
      COMMENT ON COLUMN accounter_schema.authority_difference_resolutions.difference IS
        'The difference in shekels when the decision was made; when it is no longer this, the difference is open again';
      COMMENT ON COLUMN accounter_schema.authority_difference_resolutions.authority_value IS
        'What the authority showed when the decision was made';
      COMMENT ON COLUMN accounter_schema.authority_difference_resolutions.books_value IS
        'What the books showed when the decision was made';
      COMMENT ON COLUMN accounter_schema.authority_difference_resolutions.charge_id IS
        'The charge that booked the difference, when it was booked';
    `);

    for (const table of TABLES_WITH_UPDATED_AT) {
      const trigger = slonikSql.identifier([`update_${table}_updated_at`]);
      await connection.query(
        sql`DROP TRIGGER IF EXISTS ${trigger} ON accounter_schema.${slonikSql.identifier([table])}`,
      );
      await connection.query(sql`
        CREATE TRIGGER ${trigger}
          BEFORE UPDATE
          ON accounter_schema.${slonikSql.identifier([table])}
          FOR EACH ROW
        EXECUTE PROCEDURE accounter_schema.update_general_updated_at()
      `);
    }

    for (const table of TABLES) {
      const name = slonikSql.identifier([table]);
      await connection.query(sql`ALTER TABLE accounter_schema.${name} ENABLE ROW LEVEL SECURITY`);
      await connection.query(sql`ALTER TABLE accounter_schema.${name} FORCE ROW LEVEL SECURITY`);

      // Reads (USING): any business in the request's scope.
      // Writes (WITH CHECK): only the one business the request writes to.
      await connection.query(
        sql`DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.${name}`,
      );
      await connection.query(sql`
        CREATE POLICY tenant_isolation ON accounter_schema.${name}
          FOR ALL
          USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
          WITH CHECK (owner_id = accounter_schema.get_current_business_id())
      `);

      await connection.query(
        sql`DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.${name}`,
      );
      await connection.query(sql`
        CREATE POLICY tenant_isolation_delete ON accounter_schema.${name}
          AS RESTRICTIVE
          FOR DELETE
          USING (owner_id = accounter_schema.get_current_business_id())
      `);

      await connection.query(
        sql`DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.${name}`,
      );
      await connection.query(sql`
        CREATE POLICY tenant_isolation_update ON accounter_schema.${name}
          AS RESTRICTIVE
          FOR UPDATE
          USING (owner_id = accounter_schema.get_current_business_id())
      `);
    }
  },
} satisfies MigrationExecutor;
