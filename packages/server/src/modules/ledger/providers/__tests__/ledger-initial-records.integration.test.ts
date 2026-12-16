import { randomUUID } from 'node:crypto';
import type { Injector } from 'graphql-modules';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { Currency } from '../../../../shared/enums.js';
import type { LedgerProto } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import {
  convertToStorageInputRecord,
  storeInitialGeneratedRecords,
} from '../../helpers/ledgrer-storage.helper.js';
import { LedgerProvider } from '../ledger.provider.js';

/**
 * Storing a charge's first ledger records against a real database.
 *
 * A charge without a stored ledger has its generated records stored the first time anything
 * generates its ledger (validating it, regenerating it). Two such generations that run at once
 * must store the records once, not once each.
 */

let pool: Pool;

const OWNER = randomUUID();
const DEBIT_ACCOUNT = randomUUID();
const CREDIT_ACCOUNT = randomUUID();

/** One provider per request: each has its own database client, so its own connection. */
function createProvider(): LedgerProvider {
  const authContextProvider = {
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
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new LedgerProvider(db, adminContextProvider);
}

const adminContextProvider = {
  getVerifiedAdminContext: () =>
    Promise.resolve({ ownerId: OWNER, defaultLocalCurrency: Currency.Ils }),
} as unknown as AdminContextProvider;

/** The two providers `storeInitialGeneratedRecords` reads from the request's injector. */
function injectorOf(provider: LedgerProvider): Injector {
  return {
    get: (token: unknown) => {
      if (token === LedgerProvider) return provider;
      if (token === AdminContextProvider) return adminContextProvider;
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
}

function generatedRecord(chargeId: string): LedgerProto {
  return {
    id: randomUUID(),
    chargeId,
    ownerId: OWNER,
    invoiceDate: '2026-01-15',
    valueDate: '2026-01-15',
    currency: Currency.Ils,
    debitAccountID1: DEBIT_ACCOUNT,
    localCurrencyDebitAmount1: 100,
    creditAccountID1: CREDIT_ACCOUNT,
    localCurrencyCreditAmount1: 100,
    description: 'fees paid from prepaid credits',
    isCreditorCounterparty: false,
  };
}

async function seedTaxCategory(id: string, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'tax_category', $3)`,
    [id, name, OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)', [
    id,
    OWNER,
  ]);
}

async function seedCharge(): Promise<string> {
  const chargeId = randomUUID();
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    chargeId,
    OWNER,
  ]);
  return chargeId;
}

async function storedRecordsCount(chargeId: string): Promise<number> {
  const { rows } = await pool.query<{ count: string }>(
    'SELECT count(*) FROM accounter_schema.ledger_records WHERE charge_id = $1',
    [chargeId],
  );
  return Number(rows[0].count);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [OWNER, `ledger-initial-records owner ${OWNER.slice(0, 8)}`],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await seedTaxCategory(DEBIT_ACCOUNT, 'ledger-initial-records debit');
  await seedTaxCategory(CREDIT_ACCOUNT, 'ledger-initial-records credit');
});

afterAll(async () => {
  for (const table of ['ledger_records', 'charges', 'tax_categories']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('storing the first ledger of a charge', () => {
  it('stores the records once when one request generates the ledger twice at once', async () => {
    const chargeId = await seedCharge();
    const injector = injectorOf(createProvider());

    await Promise.all([
      storeInitialGeneratedRecords(chargeId, [generatedRecord(chargeId)], injector),
      storeInitialGeneratedRecords(chargeId, [generatedRecord(chargeId)], injector),
    ]);

    expect(await storedRecordsCount(chargeId)).toBe(1);
  });

  it('stores the records once when two requests generate the ledger at once', async () => {
    const chargeId = await seedCharge();

    await Promise.all([
      storeInitialGeneratedRecords(
        chargeId,
        [generatedRecord(chargeId)],
        injectorOf(createProvider()),
      ),
      storeInitialGeneratedRecords(
        chargeId,
        [generatedRecord(chargeId)],
        injectorOf(createProvider()),
      ),
    ]);

    expect(await storedRecordsCount(chargeId)).toBe(1);
  });

  it('stores nothing over a charge that already has records', async () => {
    const chargeId = await seedCharge();
    const provider = createProvider();
    await storeInitialGeneratedRecords(chargeId, [generatedRecord(chargeId)], injectorOf(provider));

    const inserted = await provider.insertInitialLedgerRecords(chargeId, [
      convertToStorageInputRecord(generatedRecord(chargeId), OWNER),
    ]);

    expect(inserted).toEqual([]);
    expect(await storedRecordsCount(chargeId)).toBe(1);
  });
});
