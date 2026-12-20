import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { DynamicReportProvider } from '../../../reports/providers/dynamic-report.provider.js';
import { splitSortCodeGaps } from '../../helpers/sort-code-checks.helper.js';
import { AnnualAuditProvider } from '../annual-audit.provider.js';

let pool: Pool;

const OWNER_ID = '00000000-0000-0000-0000-00000000d500';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-00000000d5ff';
const SUPPLIER_NO_SORT = '00000000-0000-0000-0000-00000000d501';
const SUPPLIER_NO_IRS = '00000000-0000-0000-0000-00000000d502';
const SUPPLIER_DEFAULT_IRS = '00000000-0000-0000-0000-00000000d503';
const SUPPLIER_OWN_IRS = '00000000-0000-0000-0000-00000000d504';
const CATEGORY_NO_SORT = '00000000-0000-0000-0000-00000000d505';
const SUPPLIER_OTHER_YEAR = '00000000-0000-0000-0000-00000000d506';
const SUPPLIER_OTHER_OWNER = '00000000-0000-0000-0000-00000000d507';
const CHARGE_ID = '00000000-0000-0000-0000-00000000d510';
const OTHER_CHARGE_ID = '00000000-0000-0000-0000-00000000d511';
const SORT_WITH_DEFAULT = 9101;
const SORT_WITHOUT_DEFAULT = 9102;

// [id, name, type, sort code, own IRS code]
const ENTITIES = [
  [SUPPLIER_NO_SORT, 'Sort check supplier A', 'business', null, null],
  [SUPPLIER_NO_IRS, 'Sort check supplier B', 'business', SORT_WITHOUT_DEFAULT, null],
  [SUPPLIER_DEFAULT_IRS, 'Sort check supplier C', 'business', SORT_WITH_DEFAULT, null],
  [SUPPLIER_OWN_IRS, 'Sort check supplier D', 'business', SORT_WITHOUT_DEFAULT, 1000],
  [CATEGORY_NO_SORT, 'Sort check category', 'tax_category', null, null],
  [SUPPLIER_OTHER_YEAR, 'Sort check supplier E', 'business', null, null],
] as const;
const ENTITY_IDS = [...ENTITIES.map(([id]) => id), SUPPLIER_OTHER_OWNER];

function createProvider(): AnnualAuditProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER_ID },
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
  return new AnnualAuditProvider(
    {} as AdminContextProvider,
    {} as DynamicReportProvider,
    new TenantAwareDBClient(new DBProvider(pool), authContextProvider),
  );
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.ledger_records WHERE charge_id = ANY($1)', [
    [CHARGE_ID, OTHER_CHARGE_ID],
  ]);
  await pool.query('DELETE FROM accounter_schema.charges WHERE id = ANY($1)', [
    [CHARGE_ID, OTHER_CHARGE_ID],
  ]);
  await pool.query('DELETE FROM accounter_schema.tax_categories WHERE id = ANY($1)', [ENTITY_IDS]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = ANY($1)', [ENTITY_IDS]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)', [
    ENTITY_IDS,
  ]);
  await pool.query('DELETE FROM accounter_schema.sort_codes WHERE owner_id = ANY($1)', [
    [OWNER_ID, OTHER_OWNER_ID],
  ]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = ANY($1)', [
    [OWNER_ID, OTHER_OWNER_ID],
  ]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)', [
    [OWNER_ID, OTHER_OWNER_ID],
  ]);
}

async function insertLedgerRecord(
  ownerId: string,
  chargeId: string,
  invoiceDate: string,
  debit: string,
  credit: string,
  credit2: string | null = null,
) {
  await pool.query(
    `INSERT INTO accounter_schema.ledger_records (
       owner_id, charge_id, currency, invoice_date, value_date,
       debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1,
       credit_entity2, credit_local_amount2
     )
     VALUES ($1, $2, 'ILS', $3, $3, $4, 100, $5, 100, $6, CASE WHEN $6::UUID IS NULL THEN NULL ELSE 0 END)`,
    [ownerId, chargeId, invoiceDate, debit, credit, credit2],
  );
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await cleanUp();

  for (const ownerId of [OWNER_ID, OTHER_OWNER_ID]) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id, sort_code)
       VALUES ($1, 'Sort check owner', 'business', NULL, NULL)`,
      [ownerId],
    );
    await pool.query(
      `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
      [ownerId],
    );
  }
  await pool.query(
    `INSERT INTO accounter_schema.sort_codes (key, name, default_irs_code, owner_id)
     VALUES ($1, 'With default', 1000, $3), ($2, 'Without default', NULL, $3)`,
    [SORT_WITH_DEFAULT, SORT_WITHOUT_DEFAULT, OWNER_ID],
  );
  for (const [id, name, type, sortCode, irsCode] of ENTITIES) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id, sort_code, irs_code)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, name, type, OWNER_ID, sortCode, irsCode],
    );
    if (type === 'tax_category') {
      await pool.query(
        'INSERT INTO accounter_schema.tax_categories (id, owner_id) VALUES ($1, $2)',
        [id, OWNER_ID],
      );
    } else {
      await pool.query(
        `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $2, 'ISR')`,
        [id, OWNER_ID],
      );
    }
  }
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'Sort check other owner supplier', 'business', $2)`,
    [SUPPLIER_OTHER_OWNER, OTHER_OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $2, 'ISR')`,
    [SUPPLIER_OTHER_OWNER, OTHER_OWNER_ID],
  );

  await pool.query(
    'INSERT INTO accounter_schema.charges (id, owner_id, user_description) VALUES ($1, $2, $3), ($4, $5, $3)',
    [CHARGE_ID, OWNER_ID, 'sort-code-check-test-charge', OTHER_CHARGE_ID, OTHER_OWNER_ID],
  );
  // 2025: every supplier and the category, as either side; 2024: supplier E only
  await insertLedgerRecord(OWNER_ID, CHARGE_ID, '2025-01-01', SUPPLIER_NO_SORT, CATEGORY_NO_SORT);
  await insertLedgerRecord(
    OWNER_ID,
    CHARGE_ID,
    '2025-12-31',
    CATEGORY_NO_SORT,
    SUPPLIER_NO_IRS,
    SUPPLIER_DEFAULT_IRS,
  );
  await insertLedgerRecord(OWNER_ID, CHARGE_ID, '2025-06-30', SUPPLIER_OWN_IRS, CATEGORY_NO_SORT);
  await insertLedgerRecord(OWNER_ID, CHARGE_ID, '2024-12-31', SUPPLIER_OTHER_YEAR, CATEGORY_NO_SORT);
  // another owner's ledger in 2025 must not show up
  await insertLedgerRecord(
    OTHER_OWNER_ID,
    OTHER_CHARGE_ID,
    '2025-03-01',
    SUPPLIER_OTHER_OWNER,
    OTHER_OWNER_ID,
  );
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('AnnualAuditProvider.getSortCodeGaps', () => {
  it('lists the accounts of the year ledger without a sort code, and those without an IRS code', async () => {
    const checks = splitSortCodeGaps(await createProvider().getSortCodeGaps(OWNER_ID, 2025));
    expect(checks.missingSortCode).toEqual([
      { id: CATEGORY_NO_SORT, name: 'Sort check category', kind: 'TAX_CATEGORY', sortCode: null },
      { id: SUPPLIER_NO_SORT, name: 'Sort check supplier A', kind: 'BUSINESS', sortCode: null },
    ]);
    // supplier C has the default IRS code of its sort code, supplier D one of its own
    expect(checks.missingIrsCode).toEqual([
      {
        id: SUPPLIER_NO_IRS,
        name: 'Sort check supplier B',
        kind: 'BUSINESS',
        sortCode: SORT_WITHOUT_DEFAULT,
      },
    ]);
  });

  it('goes by the calendar year of the invoice date', async () => {
    const checks = splitSortCodeGaps(await createProvider().getSortCodeGaps(OWNER_ID, 2024));
    expect(checks.missingSortCode.map(entity => entity.id)).toEqual([
      CATEGORY_NO_SORT,
      SUPPLIER_OTHER_YEAR,
    ]);
  });

  it('returns nothing for a year without ledger records', async () => {
    expect(await createProvider().getSortCodeGaps(OWNER_ID, 2026)).toEqual([]);
  });
});
