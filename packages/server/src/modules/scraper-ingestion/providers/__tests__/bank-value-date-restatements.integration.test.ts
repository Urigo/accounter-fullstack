import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import {
  BankValueDateRestatementsProvider,
  isInLockedPeriod,
  valueDateChange,
} from '../bank-value-date-restatements.provider.js';
import { ScrapedRowChargesProvider } from '../scraped-row-charges.provider.js';
import { createTestBusiness, removeAccountsOf, setUpAccount } from './financial-accounts.fixtures.js';

let pool: Pool;
let ownerId: string;
let accountId: string;
const created = { chargeIds: [] as string[], rawListIds: [] as string[] };
const LEDGER_LOCK = '2026-06-30';

function authFor(businessId: string): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'scraper',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

/** A fresh provider, as each GraphQL operation gets one. */
function newProvider(): BankValueDateRestatementsProvider {
  const db = new TenantAwareDBClient(new DBProvider(pool), authFor(ownerId));
  const adminContext = {
    getVerifiedAdminContext: () => Promise.resolve({ ownerId, ledgerLock: LEDGER_LOCK }),
  } as unknown as AdminContextProvider;
  const ledger = {
    getLedgerRecordsByChargesIdLoader: {
      load: async (chargeId: string) =>
        (
          await pool.query('SELECT id FROM accounter_schema.ledger_records WHERE charge_id = $1', [
            chargeId,
          ])
        ).rows,
    },
  } as unknown as LedgerProvider;
  return new BankValueDateRestatementsProvider(
    db,
    adminContext,
    ledger,
    new ScrapedRowChargesProvider(db),
  );
}

/** A scraped row in a charge, optionally with a ledger built for the charge. */
async function scrapedRow(withLedger: boolean): Promise<{ rowId: string; chargeId: string }> {
  const rowId = randomUUID();
  const {
    rows: [{ id: chargeId }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.charges (owner_id) VALUES ($1) RETURNING id`,
    [ownerId],
  );
  const {
    rows: [{ id: rawListId }],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.transactions_raw_list (bank_discount_id) VALUES ($1) RETURNING id`,
    [rowId],
  );
  created.chargeIds.push(chargeId);
  created.rawListIds.push(rawListId);
  await pool.query(
    `INSERT INTO accounter_schema.transactions
       (account_id, charge_id, source_id, currency, event_date, amount, current_balance,
        source_reference, source_origin, origin_key, owner_id)
     VALUES ($1, $2, $3, 'ILS', '2026-11-10', 100, 0, 'ref', 'DISCOUNT', $4, $5)`,
    [accountId, chargeId, rawListId, rowId, ownerId],
  );
  if (withLedger) await buildLedger(chargeId);
  return { rowId, chargeId };
}

async function buildLedger(chargeId: string) {
  await pool.query(
    `INSERT INTO accounter_schema.ledger_records (owner_id, charge_id, currency, invoice_date, value_date)
     VALUES ($1, $2, 'ILS', '2026-11-10', '2026-11-10')`,
    [ownerId, chargeId],
  );
}

const restated = (id: string, oldValue: string, newValue: string) => ({
  id,
  changedFields: [
    { field: 'trade_price', oldValue: '1', newValue: '2' },
    { field: 'value_date', oldValue, newValue },
  ],
});

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  ownerId = await createTestBusiness(pool, `value-date-restatements-${randomUUID()}`);
  accountId = await setUpAccount(pool, {
    accountNumber: `vdr${Date.now()}`,
    type: 'BANK_ACCOUNT',
    ownerId,
  });
});

afterAll(async () => {
  if (created.chargeIds.length > 0) {
    await pool.query(`DELETE FROM accounter_schema.ledger_records WHERE charge_id = ANY($1)`, [
      created.chargeIds,
    ]);
    await pool.query(
      `DELETE FROM accounter_schema.bank_value_date_restatements WHERE charge_id = ANY($1)`,
      [created.chargeIds],
    );
  }
  if (created.rawListIds.length > 0) {
    await pool.query(`DELETE FROM accounter_schema.transactions WHERE source_id = ANY($1)`, [
      created.rawListIds,
    ]);
    await pool.query(`DELETE FROM accounter_schema.transactions_raw_list WHERE id = ANY($1)`, [
      created.rawListIds,
    ]);
  }
  if (created.chargeIds.length > 0) {
    await pool.query(`DELETE FROM accounter_schema.charges WHERE id = ANY($1)`, [
      created.chargeIds,
    ]);
  }
  await removeAccountsOf(pool, ownerId);
  await pool.query('UPDATE accounter_schema.financial_entities SET owner_id = NULL WHERE id = $1', [
    ownerId,
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [ownerId]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [ownerId]);
});

describe('value date helpers', () => {
  it('finds a value-date change and ignores the other fields', () => {
    expect(valueDateChange(restated('x', '2026-11-10', '2026-11-12'))).toEqual({
      oldValueDate: '2026-11-10',
      newValueDate: '2026-11-12',
    });
    expect(valueDateChange({ changedFields: [{ field: 'trade_price', newValue: '2' }] })).toBe(
      null,
    );
  });

  it('places a date on the lock day in the locked period, and none without a lock', () => {
    expect(isInLockedPeriod(['2026-06-30', null], '2026-06-30')).toBe(true);
    expect(isInLockedPeriod(['2026-07-01'], '2026-06-30')).toBe(false);
    expect(isInLockedPeriod(['2020-01-01'], undefined)).toBe(false);
  });
});

describe('BankValueDateRestatementsProvider', () => {
  it('says whether the restated row reaches a built ledger or the locked period', async () => {
    const built = await scrapedRow(true);
    const notBuilt = await scrapedRow(false);
    const provider = newProvider();

    expect(await provider.assess(restated(built.rowId, '2026-11-10', '2026-11-12'))).toEqual({
      oldValueDate: '2026-11-10',
      newValueDate: '2026-11-12',
      ledgerBuilt: true,
      inLockedPeriod: false,
    });
    expect(await provider.assess(restated(notBuilt.rowId, '2026-06-30', '2026-07-01'))).toEqual({
      oldValueDate: '2026-06-30',
      newValueDate: '2026-07-01',
      ledgerBuilt: false,
      inLockedPeriod: true,
    });
    // A row in no charge has nothing to warn about.
    expect(await provider.assess(restated(randomUUID(), '2026-11-10', '2026-11-12'))).toBe(null);
  });

  it('keeps a restatement on its charge, once, until the ledger is rebuilt', async () => {
    const { rowId, chargeId } = await scrapedRow(true);
    const quiet = await scrapedRow(false);
    const change = restated(rowId, '2026-11-10', '2026-11-12');

    await newProvider().record([change, restated(quiet.rowId, '2026-11-10', '2026-11-12')]);
    await newProvider().record([change]);

    const open = await newProvider().getOpenByChargeIdLoader.load(chargeId);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      source_row_id: rowId,
      old_value_date: '2026-11-10',
      new_value_date: '2026-11-12',
      ledger_built: true,
      in_locked_period: false,
    });
    // Neither a built ledger nor a lock: nothing kept.
    expect(await newProvider().getOpenByChargeIdLoader.load(quiet.chargeId)).toEqual([]);

    await pool.query(
      `UPDATE accounter_schema.bank_value_date_restatements
       SET detected_at = now() - interval '1 hour' WHERE charge_id = $1`,
      [chargeId],
    );
    await buildLedger(chargeId);
    expect(await newProvider().getOpenByChargeIdLoader.load(chargeId)).toEqual([]);
  });

  it('hides a dismissed restatement', async () => {
    const { rowId, chargeId } = await scrapedRow(true);
    await newProvider().record([restated(rowId, '2026-11-10', '2026-11-12')]);
    const [open] = await newProvider().getOpenByChargeIdLoader.load(chargeId);

    expect(await newProvider().dismiss(open.id)).toBe(true);
    expect(await newProvider().dismiss(open.id)).toBe(false);
    expect(await newProvider().getOpenByChargeIdLoader.load(chargeId)).toEqual([]);
  });
});
