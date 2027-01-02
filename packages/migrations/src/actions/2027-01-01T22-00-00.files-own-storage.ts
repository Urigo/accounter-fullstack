import { type MigrationExecutor } from '../pg-migrator.js';
import { listFiles } from './2027-01-01T20-00-00.files.js';

/**
 * Accounter can keep files itself: in a container of Azure Blob Storage or in a folder, whichever
 * the server is set to. `storage = 'OWN'` says that a file is there, and its `storage_key` is
 * `<business>/<file>`. The files that are at Cloudinary stay there until somebody moves them.
 *
 * It also lists the files that the version without the list has added while the version before this
 * one was being released.
 *
 * The migrator runs forward only. To roll back by hand, when no row says `OWN`:
 * `ALTER TABLE accounter_schema.files
 *   DROP CONSTRAINT files_storage_check,
 *   ADD CONSTRAINT files_storage_check CHECK (storage IN ('CLOUDINARY'));`
 */
export default {
  name: '2027-01-01T22-00-00.files-own-storage.sql',
  run: async ({ sql, connection }) => {
    await connection.query(sql`
      -- In production the migrator is subject to the row rules, and would find nothing to list.
      ALTER TABLE accounter_schema.documents NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.documents_issued NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.employee_expenses NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.files
        NO FORCE ROW LEVEL SECURITY,
        DROP CONSTRAINT files_storage_check,
        ADD CONSTRAINT files_storage_check CHECK (storage IN ('CLOUDINARY', 'OWN'));
    `);
    await listFiles(connection);
    await connection.query(sql`
      ALTER TABLE accounter_schema.documents FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.documents_issued FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.employee_expenses FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.files FORCE ROW LEVEL SECURITY;
    `);
  },
} satisfies MigrationExecutor;
