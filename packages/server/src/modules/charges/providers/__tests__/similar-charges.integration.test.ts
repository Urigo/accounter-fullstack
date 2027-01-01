import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { ChargesAuthorizationProvider } from '../charges-authorization.provider.js';
import { ChargesProvider } from '../charges.provider.js';

/**
 * `ChargesProvider.getSimilarCharges` against a real database, for counterparties that
 * `getChargeBusinesses` resolves beyond a single `filtered_business_array` entry: an offsetting
 * security inside a multi-security charge, and a stock distribution's directly booked execution.
 */

let pool: Pool;

const OWNER = randomUUID();
const SECURITY_A = randomUUID();
const SECURITY_B = randomUUID();
const SECURITY_C = randomUUID();
const ACCOUNT = randomUUID();
const KEY_A = '11111111';
const KEY_B = '22222222';
const KEY_C = '33333333';
const ISIN_A = `SG${OWNER.slice(0, 8)}A`;

const chargeIds = {
  sourceOffsetting: randomUUID(),
  similarOffsetting: randomUUID(),
  otherSecurity: randomUUID(),
  regularSecurityA: randomUUID(),
  sourceDistribution: randomUUID(),
  distributionByKey: randomUUID(),
  distributionByIsin: randomUUID(),
};
const rawTransactionIds: string[] = [];
let executionOccurrence = 0;

function authContextProvider(): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

function createProvider(): ChargesProvider {
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider());
  return new ChargesProvider(db, {} as ChargesAuthorizationProvider);
}

async function insertEntity(id: string, type: 'business' | 'tax_category' = 'business') {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, $3, $4)`,
    [id, `similar-charges ${id.slice(0, 8)}`, type, id === OWNER ? null : OWNER],
  );
}

async function insertCharge(id: string, type: string) {
  await pool.query(
    `INSERT INTO accounter_schema.charges (id, owner_id, type)
     VALUES ($1, $2, $3)`,
    [id, OWNER, type],
  );
}

async function insertTransaction(chargeId: string, businessId: string, amount: number) {
  const originKey = randomUUID();
  const {
    rows: [raw],
  } = await pool.query<{ id: string }>(
    'INSERT INTO accounter_schema.transactions_raw_list (etherscan_id) VALUES ($1) RETURNING id',
    [originKey],
  );
  rawTransactionIds.push(raw!.id);
  await pool.query(
    `INSERT INTO accounter_schema.transactions (
       id, account_id, charge_id, source_id, source_reference, source_origin, origin_key,
       currency, event_date, debit_date, amount, current_balance, business_id, is_fee,
       currency_rate, owner_id
     )
     VALUES ($1, $2, $3, $4, $5, 'TEST', $6, 'ILS', '2024-05-01', '2024-05-02', $9, 0, $7,
             false, 1, $8)`,
    [
      randomUUID(),
      ACCOUNT,
      chargeId,
      raw!.id,
      `sc-${originKey.slice(0, 8)}`,
      originKey,
      businessId,
      OWNER,
      amount,
    ],
  );
}

async function insertBookedExecution(
  chargeId: string,
  security: string,
  isin: string | null = null,
) {
  const executionId = randomUUID();
  executionOccurrence += 1;
  await pool.query(
    `INSERT INTO accounter_schema.poalim_securities_transactions (
       id, owner_id, bank_number, branch_number, account_number, security, isin, trade_date,
       value_date, trade_type, transaction_type, occurrence
     )
     VALUES ($1, $2, 12, 600, 123456, $3, $4, '2024-05-01', '2024-05-03', 'BUY', 'TEST', $5)`,
    [executionId, OWNER, security, isin, executionOccurrence],
  );
  await pool.query(
    `INSERT INTO accounter_schema.charges_securities_executions (execution_id, charge_id, owner_id)
     VALUES ($1, $2, $3)`,
    [executionId, chargeId, OWNER],
  );
}

async function seed() {
  await insertEntity(OWNER);
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);

  for (const [id, isin] of [
    [SECURITY_A, ISIN_A],
    [SECURITY_B, `SG${OWNER.slice(0, 8)}B`],
    [SECURITY_C, `SG${OWNER.slice(0, 8)}C`],
  ] as const) {
    await insertEntity(id);
    await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)', [
      id,
      OWNER,
    ]);
    await pool.query(
      'INSERT INTO accounter_schema.businesses_securities (id, owner_id, isin) VALUES ($1, $2, $3)',
      [id, OWNER, isin],
    );
  }
  for (const [id, type, value] of [
    [SECURITY_A, 'POALIM_SECURITY_KEY', KEY_A],
    [SECURITY_A, 'ISIN', ISIN_A],
    [SECURITY_B, 'POALIM_SECURITY_KEY', KEY_B],
    [SECURITY_C, 'POALIM_SECURITY_KEY', KEY_C],
  ] as const) {
    await pool.query(
      `INSERT INTO accounter_schema.security_identifiers
         (owner_id, business_id, identifier_type, identifier_value)
       VALUES ($1, $2, $3, $4)`,
      [OWNER, id, type, value],
    );
  }
  await pool.query(
    `INSERT INTO accounter_schema.financial_accounts (id, account_number, type, owner_id)
     VALUES ($1, $2, 'BANK_ACCOUNT', $3)`,
    [ACCOUNT, `sc-${ACCOUNT.slice(0, 8)}`, OWNER],
  );

  // An offsetting security pair: B cancels out, leaving A as the counterparty.
  await insertCharge(chargeIds.sourceOffsetting, 'FOREIGN_SECURITIES');
  await insertTransaction(chargeIds.sourceOffsetting, SECURITY_A, -1000);
  await insertTransaction(chargeIds.sourceOffsetting, SECURITY_B, -500);
  await insertTransaction(chargeIds.sourceOffsetting, SECURITY_B, 500);

  // Same shape, with C cancelling out instead of B.
  await insertCharge(chargeIds.similarOffsetting, 'FOREIGN_SECURITIES');
  await insertTransaction(chargeIds.similarOffsetting, SECURITY_A, -2000);
  await insertTransaction(chargeIds.similarOffsetting, SECURITY_C, -300);
  await insertTransaction(chargeIds.similarOffsetting, SECURITY_C, 300);

  // Unrelated counterparty.
  await insertCharge(chargeIds.otherSecurity, 'FOREIGN_SECURITIES');
  await insertTransaction(chargeIds.otherSecurity, SECURITY_C, -700);

  // A plain single-counterparty charge.
  await insertCharge(chargeIds.regularSecurityA, 'COMMON');
  await insertTransaction(chargeIds.regularSecurityA, SECURITY_A, -900);

  // Stock distributions: an execution and nothing else.
  await insertCharge(chargeIds.sourceDistribution, 'FOREIGN_SECURITIES');
  await insertBookedExecution(chargeIds.sourceDistribution, KEY_A);
  await insertCharge(chargeIds.distributionByKey, 'FOREIGN_SECURITIES');
  await insertBookedExecution(chargeIds.distributionByKey, KEY_A);
  await insertCharge(chargeIds.distributionByIsin, 'FOREIGN_SECURITIES');
  await insertBookedExecution(chargeIds.distributionByIsin, 'UNKNOWN', ISIN_A);
}

async function cleanUp() {
  for (const table of [
    'charge_tags',
    'charges_securities_executions',
    'poalim_securities_transactions',
    'security_identifiers',
    'documents',
    'transactions',
    'misc_expenses',
    'ledger_records',
    'charges',
    'tags',
    'financial_accounts',
    'businesses_admin',
    'tax_categories',
    'businesses_securities',
  ]) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
  await pool.query(
    'DELETE FROM accounter_schema.transactions_raw_list WHERE id = ANY($1::UUID[])',
    [rawTransactionIds],
  );
  await pool.query('DELETE FROM accounter_schema.businesses WHERE owner_id = $1 AND id <> $1', [
    OWNER,
  ]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
}

async function similarIds(businessId: string, businessArray: string[]) {
  const rows = await createProvider().getSimilarCharges({
    ownerId: OWNER,
    businessId,
    businessArray,
  });
  return new Set(rows.map(row => row.id));
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seed();
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('ChargesProvider.getSimilarCharges — resolved counterparties', () => {
  it('finds a charge whose offsetting security resolves to the same security', async () => {
    const ids = await similarIds(SECURITY_A, [SECURITY_A, SECURITY_B]);

    expect(ids.has(chargeIds.similarOffsetting)).toBe(true);
    expect(ids.has(chargeIds.regularSecurityA)).toBe(true);
    expect(ids.has(chargeIds.otherSecurity)).toBe(false);
  });

  it('finds distribution charges whose booked execution belongs to the same security', async () => {
    const ids = await similarIds(SECURITY_A, [SECURITY_A]);

    expect(ids.has(chargeIds.distributionByKey)).toBe(true);
    expect(ids.has(chargeIds.distributionByIsin)).toBe(true);
    expect(ids.has(chargeIds.regularSecurityA)).toBe(true);
    expect(ids.has(chargeIds.similarOffsetting)).toBe(true);
    expect(ids.has(chargeIds.otherSecurity)).toBe(false);
  });
});
