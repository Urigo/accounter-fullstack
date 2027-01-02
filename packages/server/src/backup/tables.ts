import { escapeIdentifier, type PoolClient } from 'pg';

/**
 * Which tables are in the backup of a business, and which of their rows.
 *
 * A table with an `owner_id` is in it with the rows of that owner, and so is one that is added later.
 * The lists below are all the exceptions. `src/__tests__/backup.integration.test.ts` fails for a
 * table that has no owner and is in none of them, so whoever adds one decides.
 */

const SCHEMA = 'accounter_schema';

/** The business that the transaction is limited to. As a subquery Postgres asks for it only once. */
const THE_BUSINESS = `(SELECT ${SCHEMA}.get_current_business_id())`;

/** What of `transactions_raw_list` the transactions of the business were made from. */
const behindTransactions = (rawListColumn: string) => `(
    SELECT raw.${rawListColumn}
    FROM ${SCHEMA}.transactions t
    JOIN ${SCHEMA}.transactions_raw_list raw ON raw.id = t.source_id
    WHERE t.owner_id = ${THE_BUSINESS}
  )`;

/** Tables with a condition of their own. */
export const FOUND_BY: Readonly<Record<string, string>> = {
  // The business is an entity of its own books too, and that row may have no owner.
  financial_entities: `(owner_id = ${THE_BUSINESS} OR id = ${THE_BUSINESS})`,
  // The same for everyone. Assets refer to a category by its id alone.
  depreciation_categories: 'TRUE',
  transactions_raw_list: `id IN ${behindTransactions('id')}`,
};

/**
 * Lines as a bank or a card company sent them, which do not say whose they are. The transactions
 * that were made from them do, through a column of `transactions_raw_list` that points at the key.
 */
export const BANK_LINES: Readonly<Record<string, { rawListColumn: string; key: string }>> = {
  amex_creditcard_transactions: { rawListColumn: 'amex_id', key: 'id' },
  bank_discount_transactions: { rawListColumn: 'bank_discount_id', key: 'id' },
  cal_creditcard_transactions: { rawListColumn: 'cal_id', key: 'id' },
  etana_account_transactions: { rawListColumn: 'etana_id', key: 'transaction_id' },
  etherscan_transactions: { rawListColumn: 'etherscan_id', key: 'id' },
  isracard_creditcard_transactions: { rawListColumn: 'creditcard_id', key: 'id' },
  kraken_ledger_records: { rawListColumn: 'kraken_id', key: 'ledger_id' },
  max_creditcard_transactions: { rawListColumn: 'max_creditcard_id', key: 'id' },
  poalim_foreign_account_transactions: { rawListColumn: 'poalim_foreign_id', key: 'id' },
  poalim_ils_account_transactions: { rawListColumn: 'poalim_ils_id', key: 'id' },
  poalim_swift_account_transactions: { rawListColumn: 'poalim_swift_id', key: 'id' },
};

/** Tables that are in no backup, by the reason. */
export const LEFT_OUT: Readonly<Record<string, readonly string[]>> = {
  'Who may come in, and what opens other services': [
    'api_key_permission_overrides',
    'api_keys',
    'auth_flows',
    'auth_rate_limits',
    'business_users',
    'invitations',
    'oauth_records',
    'oauth_signing_keys',
    'permissions',
    'personal_access_tokens',
    'provider_credentials',
    'role_permissions',
    'roles',
    'super_admins',
    'user_accounts',
    'user_authenticator_apps',
    'user_identities',
    'user_passkeys',
    'user_permission_overrides',
    'user_recovery_codes',
    'user_sessions',
    'users',
    'workspace_requests',
  ],
  'How the server works, which is no part of the books': [
    'agent_feedback',
    'audit_logs',
    'email_ingestion_alias_routing',
    'email_ingestion_dedup_fingerprints',
    'email_ingestion_grants',
    'email_ingestion_idempotency_keys',
    'email_ingestion_log',
    'email_ingestion_quarantine',
    'email_ingestion_replay_nonces',
    'email_ingestion_sender_tag_rules',
    'migration',
  ],
  'Public lists and figures, the same for everyone': [
    'business_trips_tax_variables',
    'countries',
    'exchange_rates',
    'price_index_bases',
    'price_index_values',
    'recovery',
    'vat_value',
  ],
  'Prices that are kept once for everyone who holds the same': [
    'crypto_currencies',
    'crypto_exchange_rates',
    'security_eod_fetched_ranges',
    'security_eod_listings',
    'security_eod_prices',
  ],
  'Lines of a bank that no transaction was made from': [
    'kraken_trades',
    'poalim_cad_account_transactions',
    'poalim_deposits_account_transactions',
    'poalim_eur_account_transactions',
    'poalim_gbp_account_transactions',
    'poalim_usd_account_transactions',
  ],
};

/** Columns that hold a whole file. It is in the backup as a file, and not in its table. */
export const FILE_COLUMNS: Readonly<Record<string, { content: string; name: string }>> = {
  authority_snapshot_files: { content: 'content', name: 'file_name' },
  payroll_run_files: { content: 'content', name: 'file_name' },
};

export type BackupTable = {
  name: string;
  columns: string[];
  /** Those of the columns that hold texts, which can begin with anything. */
  texts: string[];
  /** Which of its rows belong to the business, as a condition. */
  rows: string;
  key: string[];
  file: { content: string; name: string } | null;
};

/** Every table of the database that a backup holds, in the order of their names. */
export async function listBackupTables(client: Pick<PoolClient, 'query'>): Promise<BackupTable[]> {
  const { rows } = await client.query<
    Pick<BackupTable, 'name' | 'columns' | 'texts'> & { key: string[] | null }
  >(`
    SELECT t.relname AS name,
      (
        SELECT array_agg(c.attname::text ORDER BY c.attnum)
        FROM pg_attribute c
        WHERE c.attrelid = t.oid AND c.attnum > 0 AND NOT c.attisdropped
      ) AS columns,
      ARRAY (
        SELECT c.attname::text
        FROM pg_attribute c
        JOIN pg_type y ON y.oid = c.atttypid
        WHERE c.attrelid = t.oid AND c.attnum > 0 AND NOT c.attisdropped AND y.typcategory = 'S'
      ) AS texts,
      (
        SELECT array_agg(c.attname::text ORDER BY k.position)
        FROM pg_index i
        CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k (attnum, position)
        JOIN pg_attribute c ON c.attrelid = t.oid AND c.attnum = k.attnum
        WHERE i.indrelid = t.oid AND i.indisprimary
      ) AS key
    FROM pg_class t
    WHERE t.relnamespace = '${SCHEMA}'::regnamespace
      AND t.relkind IN ('r', 'p')
      AND NOT t.relispartition
    ORDER BY t.relname COLLATE "C"`);

  const leftOut = new Set(Object.values(LEFT_OUT).flat());
  const tables: BackupTable[] = [];
  for (const { name, columns, texts, key } of rows) {
    const condition = conditionFor(name, columns);
    if (!condition || leftOut.has(name)) {
      continue;
    }
    const file = FILE_COLUMNS[name] ?? null;
    tables.push({
      name,
      columns: columns.filter(column => column !== file?.content),
      texts,
      rows: condition,
      key: key ?? [],
      file,
    });
  }
  return tables;
}

function conditionFor(name: string, columns: string[]): string | null {
  const line = BANK_LINES[name];
  if (line) {
    return `${line.key} IN ${behindTransactions(line.rawListColumn)}`;
  }
  return FOUND_BY[name] ?? (columns.includes('owner_id') ? `owner_id = ${THE_BUSINESS}` : null);
}

/** The rows of a table that belong to the business, always in the same order. */
export function rowsQuery({ name, columns, rows, key }: BackupTable): string {
  const order = key.length > 0 ? ` ORDER BY ${key.map(escapeIdentifier).join(', ')}` : '';
  return `SELECT ${columns.map(escapeIdentifier).join(', ')} FROM ${SCHEMA}.${escapeIdentifier(name)} WHERE ${rows}${order}`;
}
