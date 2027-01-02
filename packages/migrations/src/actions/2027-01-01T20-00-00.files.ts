import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

const isAtCloudinary = (column: 'file_url' | 'image_url' | 'receipt_file_url') =>
  sql.fragment`${sql.identifier([column])} ~* '^https?://res\\.cloudinary\\.com/[^/]+/(image|raw|video)/upload/'`;

const encrypted = (column: 'file_url' | 'image_url' | 'receipt_file_url') =>
  sql.fragment`regexp_replace(${sql.identifier([column])}, '^http:', 'https:', 'i')`;

/**
 * Where the original of a document is at Cloudinary; NULL when it is not there.
 *
 * `file_url` of a document that was issued through Green Invoice is its address at Green Invoice,
 * and `image_url` the picture that Cloudinary draws of the copy we keep. The copy is the PDF under
 * the same name. Documents from before `documents_issued` are told by the address.
 *
 * Any other address in `file_url` was typed in by somebody. The document goes on showing it, and the
 * picture is all that is known of our own file.
 */
const originalOfDocument = sql.fragment`
  CASE
    WHEN ${isAtCloudinary('file_url')} THEN ${encrypted('file_url')}
    WHEN NOT ${isAtCloudinary('image_url')} THEN NULL
    WHEN file_url ~* '^https?://([a-z0-9-]+\\.)*(greeninvoice\\.co\\.il|morning\\.co)/' OR EXISTS (
      SELECT 1 FROM accounter_schema.documents_issued issued WHERE issued.id = document.id
    ) THEN regexp_replace(${encrypted('image_url')}, '\\.jpg$', '.pdf', 'i')
    ELSE ${encrypted('image_url')}
  END`;

const originalOfReceipt = sql.fragment`
  CASE WHEN ${isAtCloudinary('receipt_file_url')} THEN ${encrypted('receipt_file_url')} END`;

/**
 * Newer uploads are in a folder that is named after their business. Somebody who types the address
 * of a file of another business into a document does not make it a file of their own.
 */
const isInFolderOfAnother = sql.fragment`
  lower(address) ~ '/upload/(v[0-9]+/)?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/'
    AND lower(address) !~ ('/upload/(v[0-9]+/)?' || owner_id || '/')`;

/**
 * Puts the files that documents and receipts name only by their address on the list, and has them
 * name the files by their id. What names a file already stays as it is. So this can run again, also
 * once files have moved to another storage.
 */
export async function listFiles(
  connection: Parameters<MigrationExecutor['run']>[0]['connection'],
): Promise<void> {
  await connection.query(sql.unsafe`
    INSERT INTO accounter_schema.files (owner_id, storage, storage_key, created_at)
    SELECT owner_id, 'CLOUDINARY', address, MIN(created_at)
    FROM (
      SELECT owner_id, created_at, ${originalOfDocument} AS address
      FROM accounter_schema.documents document
      WHERE file_id IS NULL
      UNION ALL
      SELECT owner_id, created_at, ${originalOfReceipt}
      FROM accounter_schema.employee_expenses
      WHERE receipt_file_id IS NULL
    ) known
    WHERE address IS NOT NULL AND NOT (${isInFolderOfAnother})
    GROUP BY owner_id, address
    ORDER BY MIN(created_at)
    ON CONFLICT ON CONSTRAINT files_storage_key_unique DO NOTHING
  `);
  await connection.query(sql.unsafe`
    UPDATE accounter_schema.documents document
    SET file_id = file.id
    FROM accounter_schema.files file
    WHERE document.file_id IS NULL
      AND file.owner_id = document.owner_id
      AND file.storage_key = ${originalOfDocument}
  `);
  // Without the trigger, which would say that every expense was changed just now.
  await connection.query(sql.unsafe`
    ALTER TABLE accounter_schema.employee_expenses DISABLE TRIGGER set_updated_at;
  `);
  await connection.query(sql.unsafe`
    UPDATE accounter_schema.employee_expenses expense
    SET receipt_file_id = file.id
    FROM accounter_schema.files file
    WHERE expense.receipt_file_id IS NULL
      AND file.owner_id = expense.owner_id
      AND file.storage_key = ${originalOfReceipt}
  `);
  await connection.query(sql.unsafe`
    ALTER TABLE accounter_schema.employee_expenses ENABLE TRIGGER set_updated_at;
  `);
}

/**
 * A list of the files that Accounter keeps: invoices, receipts and other documents.
 *
 * Until now a document held only the address of its file, at which anyone who had it could open the
 * file. A file now has an id, and the server opens it at `/files/<id>` for whoever may see it. Where
 * the file is kept is a matter between this table and the server, so it can move without a change to
 * any document.
 *
 * - `storage` and `storage_key`: where the file is. For `CLOUDINARY` the key is its full address.
 * - `content_type`, `size_bytes`, `sha256` and `name`: NULL where the server has not read the file
 *   itself. That is so for all files from before this table, since a migration cannot read them.
 * - A file stays when its document is deleted: books are kept for seven years. So no row can be
 *   deleted, not even by the business it belongs to.
 *
 * `documents.file_id` and `employee_expenses.receipt_file_id` name the file. The addresses beside
 * them stay, and are still written: the version before this one reads them. What that version adds
 * while this one is being released has an address and no file. So the next migration of this table
 * calls `listFiles` once more.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP FUNCTION accounter_schema.forget_former_receipt() CASCADE;`
 * `ALTER TABLE accounter_schema.documents DROP COLUMN file_id;`
 * `ALTER TABLE accounter_schema.employee_expenses DROP COLUMN receipt_file_id;`
 * `DROP TABLE accounter_schema.files;`
 */
export default {
  name: '2027-01-01T20-00-00.files.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      -- In production the migrator is subject to the row rules. It could not check the new foreign
      -- keys, and would find nothing to fill.
      ALTER TABLE accounter_schema.documents NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.documents_issued NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.employee_expenses NO FORCE ROW LEVEL SECURITY;

      CREATE TABLE accounter_schema.files (
        id           UUID        NOT NULL DEFAULT uuidv7()
                                 CONSTRAINT files_pk PRIMARY KEY,
        owner_id     UUID        NOT NULL
                                 CONSTRAINT files_owner_id_fk
                                   REFERENCES accounter_schema.businesses (id),
        storage      TEXT        NOT NULL
                                 CONSTRAINT files_storage_check CHECK (storage IN ('CLOUDINARY')),
        storage_key  TEXT        NOT NULL,
        name         TEXT,
        content_type TEXT,
        size_bytes   INTEGER,
        sha256       TEXT,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT files_storage_key_unique UNIQUE (owner_id, storage, storage_key),
        CONSTRAINT files_owner_id_id_unique UNIQUE (owner_id, id)
      );

      COMMENT ON TABLE accounter_schema.files IS
        'The files that Accounter keeps, such as invoices and receipts. One is never deleted';
      COMMENT ON COLUMN accounter_schema.files.storage_key IS
        'Where the file is in its storage. Never for people to see: they open a file by its id';
      COMMENT ON COLUMN accounter_schema.files.name IS
        'What the file was called when it was uploaded, for whoever downloads it';
      COMMENT ON COLUMN accounter_schema.files.sha256 IS
        'The hash of the file as it was uploaded. NULL where the server has not read the file itself';

      -- A file of another business cannot be named, whatever the code does.
      ALTER TABLE accounter_schema.documents
        ADD COLUMN file_id UUID,
        ADD CONSTRAINT documents_file_id_fk
          FOREIGN KEY (owner_id, file_id) REFERENCES accounter_schema.files (owner_id, id);
      ALTER TABLE accounter_schema.employee_expenses
        ADD COLUMN receipt_file_id UUID,
        ADD CONSTRAINT employee_expenses_receipt_file_id_fk
          FOREIGN KEY (owner_id, receipt_file_id) REFERENCES accounter_schema.files (owner_id, id);

      COMMENT ON COLUMN accounter_schema.documents.file_id IS
        'The file of the document. NULL when it has none, or one that Accounter does not keep: see file_url';
      COMMENT ON COLUMN accounter_schema.employee_expenses.receipt_file_id IS
        'The receipt of the expense';

      -- The version before this one replaces a receipt by its address, and knows nothing of the file.
      -- The expense would go on naming the former receipt, and be booked with it.
      CREATE FUNCTION accounter_schema.forget_former_receipt() RETURNS TRIGGER
      LANGUAGE plpgsql AS $$
      BEGIN
        NEW.receipt_file_id := NULL;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER forget_former_receipt
        BEFORE UPDATE OF receipt_file_url ON accounter_schema.employee_expenses
        FOR EACH ROW
        WHEN (
          NEW.receipt_file_url IS DISTINCT FROM OLD.receipt_file_url
          AND NEW.receipt_file_id IS NOT DISTINCT FROM OLD.receipt_file_id
        )
        EXECUTE FUNCTION accounter_schema.forget_former_receipt();
    `);

    await listFiles(connection);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.documents FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.documents_issued FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.employee_expenses FORCE ROW LEVEL SECURITY;

      CREATE INDEX documents_file_id_idx
        ON accounter_schema.documents (file_id) WHERE file_id IS NOT NULL;
      CREATE INDEX employee_expenses_receipt_file_id_idx
        ON accounter_schema.employee_expenses (receipt_file_id) WHERE receipt_file_id IS NOT NULL;

      ALTER TABLE accounter_schema.files ENABLE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.files FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON accounter_schema.files
        FOR ALL
        USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
        WITH CHECK (owner_id = accounter_schema.get_current_business_id());
      CREATE POLICY tenant_isolation_update ON accounter_schema.files
        AS RESTRICTIVE
        FOR UPDATE
        USING (owner_id = accounter_schema.get_current_business_id());
      CREATE POLICY never_deleted ON accounter_schema.files
        AS RESTRICTIVE
        FOR DELETE
        USING (FALSE);
    `);
  },
} satisfies MigrationExecutor;
