import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

// Ledger records are read by charge everywhere (the ledger loader, balance cancellation, the charges
// list and similar charges), but the only index that names charge_id is (id, charge_id), which a
// lookup by charge cannot use, so each of those reads scanned the whole table.
export default {
  name: '2026-12-05T18-00-00.ledger-records-charge-id-index.sql',
  noTransaction: true,
  run: async ({ connection }) => {
    await connection.query(
      sql.unsafe`CREATE INDEX CONCURRENTLY IF NOT EXISTS ledger_records_charge_id_index
        ON accounter_schema.ledger_records (charge_id)`,
    );
  },
} satisfies MigrationExecutor;
