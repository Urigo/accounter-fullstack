import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Two indexes on `documents` for finding possible duplicates of a document among its owner's
 * documents (`DocumentsProvider.getPossibleDuplicatesByDocumentIdLoader` on the server):
 *
 * - `(owner_id, file_hash)`: documents stored from the same file. It also serves the lookups by
 *   hash that had no index: email ingestion's skip of an attachment it already stored, and
 *   `getDocumentByHash`.
 * - `(owner_id, <serial key>)`: documents with the same serial number, compared by its Latin
 *   letters and digits, upper-cased and without the zeros it starts with, so "INV-0042" meets
 *   "inv 0042" and "0042" meets "42".
 *   The key is NULL when nothing is left, so documents without a usable number never meet here.
 *   The expression must stay the one the server's query joins on, and the one `serialNumberKey`
 *   (`possible-duplicates.helper.ts`) computes: if they drift the query still answers, by scanning.
 *
 * The third way two documents meet, the same date, currency and total, is served by
 * `idx_documents_owner_date`.
 *
 * CREATE INDEX CONCURRENTLY cannot run inside a transaction block, so this migration opts out of
 * the wrapping transaction and `documents` keeps taking writes while the indexes build.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP INDEX CONCURRENTLY IF EXISTS accounter_schema.idx_documents_owner_file_hash;` and the same
 * for `idx_documents_owner_serial_key`.
 */
const INDEXES = [
  {
    index: 'idx_documents_owner_file_hash',
    columns: sql.fragment`(owner_id, file_hash)`,
  },
  {
    index: 'idx_documents_owner_serial_key',
    columns: sql.fragment`(
      owner_id,
      (NULLIF(LTRIM(UPPER(REGEXP_REPLACE(serial_number, '[^A-Za-z0-9]', '', 'g')), '0'), ''))
    )`,
  },
] as const;

export default {
  name: '2026-12-25T10-00-00.index-documents-duplicate-keys.sql',
  noTransaction: true,
  run: async ({ connection }) => {
    for (const { index, columns } of INDEXES) {
      // A CONCURRENTLY build that fails part-way leaves the index behind with indisvalid = false,
      // and IF NOT EXISTS would then keep it. Drop an invalid leftover first; a valid one is kept.
      const hasInvalidIndex = await connection.maybeOneFirst(sql.unsafe`
        SELECT true
        FROM pg_index i
        JOIN pg_class c ON c.oid = i.indexrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'accounter_schema'
          AND c.relname = ${index}
          AND NOT i.indisvalid
      `);

      if (hasInvalidIndex === true) {
        await connection.query(sql.unsafe`
          DROP INDEX CONCURRENTLY IF EXISTS accounter_schema.${sql.identifier([index])}
        `);
      }

      await connection.query(sql.unsafe`
        CREATE INDEX CONCURRENTLY IF NOT EXISTS ${sql.identifier([index])}
          ON accounter_schema.documents ${columns}
      `);
    }
  },
} satisfies MigrationExecutor;
