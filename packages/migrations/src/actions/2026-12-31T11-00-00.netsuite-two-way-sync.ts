import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

const TABLES = [
  'netsuite_settings',
  'netsuite_records',
  'netsuite_expense_mappings',
  'netsuite_group_companies',
  'netsuite_expense_documents',
  'netsuite_payment_batches',
  'netsuite_payment_batch_items',
  'netsuite_bank_feed_reads',
] as const;

/**
 * What Accounter needs to work with a NetSuite account in both directions.
 *
 * - `netsuite_settings`: how a business's NetSuite account is set up: whether approved expenses
 *   become expense reports or journal entries, on which accounts and tax codes, and when they are
 *   due. `pay_in` is the currency an employee is paid back in: the local one, or the one they spent.
 *   `rate_markup` is what the business adds to the representative exchange rate when it converts,
 *   in percent. The MASAV codes are those the business pays its suppliers with. Every customer sets
 *   NetSuite up differently, so none of it can be assumed.
 * - `netsuite_records`: a copy of NetSuite's own lists (accounts, expense categories, tax codes,
 *   subsidiaries, employees, the forms records are made with), refreshed on request, so that a
 *   screen shows an account's number and name without asking NetSuite each time.
 * - `netsuite_expense_mappings`: the expense category, account and tax codes that an employee
 *   expense type is booked with.
 * - `netsuite_group_companies`: another subsidiary of the same NetSuite account that trips can be
 *   charged to, with the two accounts that book what it owes for them: one in the books of this
 *   business, and one in its own.
 * - `netsuite_expense_documents`: an expense report or a journal entry that holds employee
 *   expenses, whether Accounter sent it or found it in NetSuite. One whose `purpose` is `EXCESS`
 *   moves the non-deductible part of a traveller's trip to an account of its own, and one whose
 *   `purpose` is `RECHARGE` moves what the trip cost to the books of `recharged_subsidiary_id`.
 *   Accounter sends a document under `external_id`, so sending it again updates it and never makes a
 *   second one. `netsuite_id` is empty until NetSuite accepted it. A journal entry that owes several
 *   employees, which only NetSuite makes, has a row for each of them. `receipts_sent` is how many
 *   receipts with VAT it was sent with, and `receipts_kept` how many NetSuite counts in the detailed
 *   VAT file: it loses the number when the form of the record has no field for it. `sending_since`
 *   is set while a document is on its way to NetSuite, so that nobody removes it here and then gets
 *   it there all the same.
 * - `netsuite_payment_batches` and `netsuite_payment_batch_items`: open bills and expenses taken
 *   out of NetSuite to be paid together, and then reported back to NetSuite as paid. Those of the
 *   method `MASAV` are paid with a bank file, made from the bank details as they were when the batch
 *   was created; the others are paid some other way, such as a wire transfer. `posting_since` is set
 *   while NetSuite is told about the payments, so that nobody cancels the batch meanwhile, and
 *   `unanswered_at` when it did not answer about one, since it may still take that payment later.
 * - `netsuite_bank_feed_reads`: since when the bank feed plug-in in a NetSuite account reads each
 *   bank account or card, and the first and last day it asked for. NetSuite goes back only about a
 *   week before its last import, so what reaches Accounter later than that has to be told apart from
 *   what NetSuite was never meant to have. The NetSuite account is the one that the plug-in says it
 *   runs in, which may be a sandbox, and not the one that Accounter itself is connected to.
 *
 * NetSuite's ids are text in every table, which is how its API gives them. `created_by` is a user
 * id with no foreign key, as `finalized_by` of `financial_statements`.
 */
export default {
  name: '2026-12-31T11-00-00.netsuite-two-way-sync.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_settings (
        owner_id                    UUID        NOT NULL
                                    CONSTRAINT netsuite_settings_pk PRIMARY KEY
                                    CONSTRAINT netsuite_settings_owner_id_fk
                                      REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        expense_target              TEXT        NOT NULL DEFAULT 'EXPENSE_REPORT'
                                    CONSTRAINT netsuite_settings_expense_target_check
                                      CHECK (expense_target IN ('EXPENSE_REPORT', 'JOURNAL_ENTRY')),
        subsidiary_id               TEXT,
        employee_payable_account_id TEXT,
        expense_report_form_id      TEXT,
        journal_form_id             TEXT,
        payment_form_id             TEXT,
        trip_tax_code_id            TEXT,
        local_tax_code_id           TEXT,
        approve_on_send             BOOLEAN     NOT NULL DEFAULT FALSE,
        due_rule                    TEXT        NOT NULL DEFAULT 'SAME_DAY'
                                    CONSTRAINT netsuite_settings_due_rule_check
                                      CHECK (due_rule IN ('SAME_DAY', 'NET_DAYS', 'NEXT_MONTH_DAY')),
        due_value                   INTEGER
                                    CONSTRAINT netsuite_settings_due_value_check
                                      CHECK (due_value BETWEEN 0 AND 365),
        pay_in                      TEXT        NOT NULL DEFAULT 'LOCAL'
                                    CONSTRAINT netsuite_settings_pay_in_check
                                      CHECK (pay_in IN ('LOCAL', 'SPENT')),
        rate_markup                 NUMERIC     NOT NULL DEFAULT 0
                                    CONSTRAINT netsuite_settings_rate_markup_check
                                      CHECK (rate_markup BETWEEN -10 AND 10),
        excess_account_id           TEXT,
        payment_account_id          TEXT,
        vendor_payable_account_id   TEXT,
        masav_institution_code      TEXT,
        masav_sender_code           TEXT,
        masav_text_encoding         TEXT        NOT NULL DEFAULT 'MASAV_7BIT'
                                    CONSTRAINT netsuite_settings_masav_text_encoding_check
                                      CHECK (masav_text_encoding IN (
                                        'MASAV_7BIT', 'CP862', 'WINDOWS_1255', 'UTF_8'
                                      )),
        lists_refreshed_at          TIMESTAMPTZ,
        created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT netsuite_settings_due_check CHECK (due_rule = 'SAME_DAY' OR due_value IS NOT NULL)
      );

      COMMENT ON TABLE accounter_schema.netsuite_settings IS
        'How a business wants its approved employee expenses and payments booked in its NetSuite account';

      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_records (
        owner_id            UUID        NOT NULL
                            CONSTRAINT netsuite_records_owner_id_fk
                              REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        netsuite_account_id TEXT        NOT NULL,
        kind                TEXT        NOT NULL
                            CONSTRAINT netsuite_records_kind_check
                              CHECK (kind IN (
                                'SUBSIDIARY', 'ACCOUNT', 'EXPENSE_CATEGORY', 'TAX_CODE', 'EMPLOYEE',
                                'FORM'
                              )),
        netsuite_id         TEXT        NOT NULL,
        number              TEXT,
        name                TEXT        NOT NULL,
        details             JSONB       NOT NULL DEFAULT '{}'::JSONB,
        is_inactive         BOOLEAN     NOT NULL DEFAULT FALSE,
        refreshed_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT netsuite_records_pk
          PRIMARY KEY (owner_id, netsuite_account_id, kind, netsuite_id)
      );

      COMMENT ON TABLE accounter_schema.netsuite_records IS
        'A copy of the lists of a NetSuite account that screens show and mappings choose from';

      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_expense_mappings (
        type_id             UUID NOT NULL
                            CONSTRAINT netsuite_expense_mappings_type_id_fk
                              REFERENCES accounter_schema.employee_expense_types (id) ON DELETE CASCADE,
        netsuite_account_id TEXT NOT NULL,
        owner_id            UUID NOT NULL
                            CONSTRAINT netsuite_expense_mappings_owner_id_fk
                              REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        category_id         TEXT,
        account_id          TEXT,
        trip_tax_code_id    TEXT,
        local_tax_code_id   TEXT,
        CONSTRAINT netsuite_expense_mappings_pk PRIMARY KEY (type_id, netsuite_account_id)
      );

      COMMENT ON TABLE accounter_schema.netsuite_expense_mappings IS
        'The NetSuite expense category, account and tax codes an employee expense type is booked with';

      CREATE INDEX IF NOT EXISTS netsuite_expense_mappings_owner_id_idx
        ON accounter_schema.netsuite_expense_mappings (owner_id);

      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_group_companies (
        owner_id              UUID NOT NULL
                              CONSTRAINT netsuite_group_companies_owner_id_fk
                                REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        netsuite_account_id   TEXT NOT NULL,
        subsidiary_id         TEXT NOT NULL,
        receivable_account_id TEXT,
        payable_account_id    TEXT,
        CONSTRAINT netsuite_group_companies_pk
          PRIMARY KEY (owner_id, netsuite_account_id, subsidiary_id)
      );

      COMMENT ON TABLE accounter_schema.netsuite_group_companies IS
        'The accounts that book what another company of the group owes for the trips it is charged for';

      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_expense_documents (
        id                  UUID        NOT NULL DEFAULT uuidv7()
                            CONSTRAINT netsuite_expense_documents_pk PRIMARY KEY,
        owner_id            UUID        NOT NULL
                            CONSTRAINT netsuite_expense_documents_owner_id_fk
                              REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        netsuite_account_id TEXT        NOT NULL,
        record_type         TEXT        NOT NULL
                            CONSTRAINT netsuite_expense_documents_record_type_check
                              CHECK (record_type IN (
                                'EXPENSE_REPORT', 'JOURNAL_ENTRY', 'INTERCOMPANY_ENTRY'
                              )),
        purpose             TEXT        NOT NULL DEFAULT 'EXPENSES'
                            CONSTRAINT netsuite_expense_documents_purpose_check
                              CHECK (purpose IN ('EXPENSES', 'EXCESS', 'RECHARGE')),
        source              TEXT        NOT NULL DEFAULT 'ACCOUNTER'
                            CONSTRAINT netsuite_expense_documents_source_check
                              CHECK (source IN ('ACCOUNTER', 'NETSUITE')),
        employee_id         UUID        NOT NULL
                            CONSTRAINT netsuite_expense_documents_employee_id_fk
                              REFERENCES accounter_schema.businesses (id),
        business_trip_id    UUID
                            CONSTRAINT netsuite_expense_documents_business_trip_id_fk
                              REFERENCES accounter_schema.business_trips (id) ON DELETE SET NULL,
        recharged_subsidiary_id TEXT,
        external_id         TEXT        NOT NULL,
        netsuite_id         TEXT,
        number              TEXT,
        memo                TEXT,
        date                DATE        NOT NULL,
        due_date            DATE,
        currency            accounter_schema.currency NOT NULL,
        sync_state          TEXT        NOT NULL DEFAULT 'PENDING'
                            CONSTRAINT netsuite_expense_documents_sync_state_check
                              CHECK (sync_state IN ('PENDING', 'SYNCED', 'FAILED')),
        last_error          TEXT,
        netsuite_status     TEXT,
        total_amount        NUMERIC,
        open_amount         NUMERIC,
        receipts_sent       INTEGER,
        receipts_kept       INTEGER,
        paid_at             DATE,
        sending_since       TIMESTAMPTZ,
        synced_at           TIMESTAMPTZ,
        created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT netsuite_expense_documents_external_id_unique
          UNIQUE (owner_id, netsuite_account_id, external_id),
        CONSTRAINT netsuite_expense_documents_synced_check
          CHECK (sync_state <> 'SYNCED' OR netsuite_id IS NOT NULL),
        CONSTRAINT netsuite_expense_documents_recharge_check
          CHECK ((purpose = 'RECHARGE') = (recharged_subsidiary_id IS NOT NULL))
      );

      COMMENT ON TABLE accounter_schema.netsuite_expense_documents IS
        'The NetSuite expense reports and journal entries that hold employee expenses, with how far each one got';

      CREATE UNIQUE INDEX IF NOT EXISTS netsuite_expense_documents_netsuite_id_uindex
        ON accounter_schema.netsuite_expense_documents
          (owner_id, netsuite_account_id, record_type, netsuite_id, employee_id)
        WHERE netsuite_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS netsuite_expense_documents_employee_id_idx
        ON accounter_schema.netsuite_expense_documents (employee_id);
      CREATE INDEX IF NOT EXISTS netsuite_expense_documents_business_trip_id_idx
        ON accounter_schema.netsuite_expense_documents (business_trip_id)
        WHERE business_trip_id IS NOT NULL;

      ALTER TABLE accounter_schema.employee_expenses
        ADD COLUMN IF NOT EXISTS netsuite_document_id UUID
          CONSTRAINT employee_expenses_netsuite_document_id_fk
            REFERENCES accounter_schema.netsuite_expense_documents (id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS employee_expenses_netsuite_document_id_idx
        ON accounter_schema.employee_expenses (netsuite_document_id)
        WHERE netsuite_document_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_payment_batches (
        id                  UUID        NOT NULL DEFAULT uuidv7()
                            CONSTRAINT netsuite_payment_batches_pk PRIMARY KEY,
        owner_id            UUID        NOT NULL
                            CONSTRAINT netsuite_payment_batches_owner_id_fk
                              REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        netsuite_account_id TEXT        NOT NULL,
        name                TEXT        NOT NULL,
        payment_date        DATE        NOT NULL,
        payment_account_id  TEXT        NOT NULL,
        method              TEXT        NOT NULL DEFAULT 'MASAV'
                            CONSTRAINT netsuite_payment_batches_method_check
                              CHECK (method IN ('MASAV', 'OTHER')),
        status              TEXT        NOT NULL DEFAULT 'DRAFT'
                            CONSTRAINT netsuite_payment_batches_status_check
                              CHECK (status IN ('DRAFT', 'FILE_CREATED', 'POSTED', 'CANCELLED')),
        created_by          UUID,
        file_created_at     TIMESTAMPTZ,
        posting_since       TIMESTAMPTZ,
        posted_at           TIMESTAMPTZ,
        created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT netsuite_payment_batches_name_unique UNIQUE (owner_id, netsuite_account_id, name)
      );

      COMMENT ON TABLE accounter_schema.netsuite_payment_batches IS
        'Open NetSuite bills and expenses that are paid together, with a bank file or another way';

      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_payment_batch_items (
        id                 UUID        NOT NULL DEFAULT uuidv7()
                           CONSTRAINT netsuite_payment_batch_items_pk PRIMARY KEY,
        batch_id           UUID        NOT NULL
                           CONSTRAINT netsuite_payment_batch_items_batch_id_fk
                             REFERENCES accounter_schema.netsuite_payment_batches (id) ON DELETE CASCADE,
        owner_id           UUID        NOT NULL
                           CONSTRAINT netsuite_payment_batch_items_owner_id_fk
                             REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        transaction_type   TEXT        NOT NULL
                           CONSTRAINT netsuite_payment_batch_items_type_check
                             CHECK (transaction_type IN ('BILL', 'EXPENSE_REPORT', 'JOURNAL_ENTRY')),
        transaction_id     TEXT        NOT NULL,
        transaction_line   INTEGER,
        transaction_number TEXT,
        entity_id          TEXT        NOT NULL,
        entity_name        TEXT        NOT NULL,
        legal_name         TEXT,
        tax_id             TEXT,
        bank_code          TEXT,
        branch_number      TEXT,
        account_number     TEXT,
        payable_account_id TEXT        NOT NULL,
        subsidiary_id      TEXT,
        currency           TEXT        NOT NULL,
        due_date           DATE,
        open_amount        NUMERIC     NOT NULL,
        withholding_rate   NUMERIC     NOT NULL DEFAULT 0
                           CONSTRAINT netsuite_payment_batch_items_withholding_rate_check
                             CHECK (withholding_rate BETWEEN 0 AND 100),
        withholding_amount NUMERIC     NOT NULL DEFAULT 0
                           CONSTRAINT netsuite_payment_batch_items_withholding_amount_check
                             CHECK (withholding_amount >= 0),
        amount             NUMERIC     NOT NULL
                           CONSTRAINT netsuite_payment_batch_items_amount_check CHECK (amount > 0),
        memo               TEXT,
        netsuite_payment_id TEXT,
        last_error         TEXT,
        unanswered_at      TIMESTAMPTZ,
        CONSTRAINT netsuite_payment_batch_items_total_check
          CHECK (amount + withholding_amount <= open_amount + 0.005)
      );

      COMMENT ON TABLE accounter_schema.netsuite_payment_batch_items IS
        'One open NetSuite bill or expense paid in a payment batch, with the bank details it is paid to';

      CREATE UNIQUE INDEX IF NOT EXISTS netsuite_payment_batch_items_transaction_uindex
        ON accounter_schema.netsuite_payment_batch_items
          (batch_id, transaction_type, transaction_id, COALESCE(transaction_line, -1));
      CREATE INDEX IF NOT EXISTS netsuite_payment_batch_items_owner_id_idx
        ON accounter_schema.netsuite_payment_batch_items (owner_id);

      CREATE TABLE IF NOT EXISTS accounter_schema.netsuite_bank_feed_reads (
        owner_id            UUID        NOT NULL
                            CONSTRAINT netsuite_bank_feed_reads_owner_id_fk
                              REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
        netsuite_account_id TEXT        NOT NULL,
        account_mapping_key TEXT        NOT NULL,
        from_date           DATE        NOT NULL,
        to_date             DATE        NOT NULL,
        first_read_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_read_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT netsuite_bank_feed_reads_pk
          PRIMARY KEY (owner_id, netsuite_account_id, account_mapping_key)
      );

      COMMENT ON TABLE accounter_schema.netsuite_bank_feed_reads IS
        'Since when the bank feed plug-in in a NetSuite account reads each bank account or card, and for which days';
    `);

    for (const table of [
      'netsuite_settings',
      'netsuite_expense_documents',
      'netsuite_payment_batches',
    ]) {
      const name = sql.identifier([table]);
      await connection.query(
        sql.unsafe`DROP TRIGGER IF EXISTS set_updated_at ON accounter_schema.${name}`,
      );
      await connection.query(sql.unsafe`
        CREATE TRIGGER set_updated_at
          BEFORE UPDATE
          ON accounter_schema.${name}
          FOR EACH ROW
        EXECUTE PROCEDURE accounter_schema.update_general_updated_at()
      `);
    }

    for (const table of TABLES) {
      const name = sql.identifier([table]);
      await connection.query(
        sql.unsafe`ALTER TABLE accounter_schema.${name} ENABLE ROW LEVEL SECURITY`,
      );
      await connection.query(
        sql.unsafe`ALTER TABLE accounter_schema.${name} FORCE ROW LEVEL SECURITY`,
      );

      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.${name}`,
      );
      await connection.query(sql.unsafe`
        CREATE POLICY tenant_isolation ON accounter_schema.${name}
          FOR ALL
          USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
          WITH CHECK (owner_id = accounter_schema.get_current_business_id())
      `);

      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.${name}`,
      );
      await connection.query(sql.unsafe`
        CREATE POLICY tenant_isolation_delete ON accounter_schema.${name}
          AS RESTRICTIVE
          FOR DELETE
          USING (owner_id = accounter_schema.get_current_business_id())
      `);

      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.${name}`,
      );
      await connection.query(sql.unsafe`
        CREATE POLICY tenant_isolation_update ON accounter_schema.${name}
          AS RESTRICTIVE
          FOR UPDATE
          USING (owner_id = accounter_schema.get_current_business_id())
      `);
    }
  },
} satisfies MigrationExecutor;
