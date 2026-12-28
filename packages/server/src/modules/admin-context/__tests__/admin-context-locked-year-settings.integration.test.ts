import { randomUUID } from 'node:crypto';
import type { Injector } from 'graphql-modules';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { LockedPeriodUseProvider } from '../../financial-entities/providers/locked-period-use.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { LedgerRecordsLockProvider } from '../../ledger/providers/ledger-records-lock.provider.js';
import { LedgerYearEndBalancesProvider } from '../../ledger/providers/ledger-year-end-balances.provider.js';
import { SortCodesProvider } from '../../sort-codes/providers/sort-codes.provider.js';
import { AdminContextProvider } from '../providers/admin-context.provider.js';
import { adminContextResolvers } from '../resolvers/admin-context.resolvers.js';

/**
 * `updateAdminContext` and `updateSecuritiesContext` against a real database with a ledger lock.
 *
 * The business locked its ledger at the end of 2024. In 2024 it booked a fine on "Parking fines"
 * (the fines setting) and a sale on "Securities gains" (a securities setting); "Late fees" has a
 * record in 2025 only, and "Fines and penalties" has none. The tax report of 2024 adds back what
 * posts to the category the fines setting names now, so pointing it elsewhere would recompute a
 * reported year. All names and amounts are made up.
 */

let pool: Pool;

const OWNER = randomUUID();
const GENERAL = randomUUID();
const BANK = randomUUID();
const PARKING_FINES = randomUUID();
const FINES_AND_PENALTIES = randomUUID();
const LATE_FEES = randomUUID();
const SECURITIES_GAINS = randomUUID();
const NEW_SECURITIES_GAINS = randomUUID();
const DEPRECIATION = randomUUID();
const RND_DEPRECIATION = randomUUID();
const NEW_RND_DEPRECIATION = randomUUID();
const OFFICE_DEPRECIATION = randomUUID();
const LEDGER_LOCK = '2024-12-31';

const NAMES: Record<string, string> = {
  [GENERAL]: 'General',
  [BANK]: 'Bank',
  [PARKING_FINES]: 'Parking fines',
  [FINES_AND_PENALTIES]: 'Fines and penalties',
  [LATE_FEES]: 'Late fees',
  [SECURITIES_GAINS]: 'Securities gains',
  [NEW_SECURITIES_GAINS]: 'Realized securities gains',
  [DEPRECIATION]: 'Accumulated depreciation',
  [RND_DEPRECIATION]: 'Lab equipment depreciation',
  [NEW_RND_DEPRECIATION]: 'Development depreciation',
  [OFFICE_DEPRECIATION]: 'Office depreciation',
};

/** The providers of one request, as the resolvers reach them */
function createContext(options: { failingAudit?: boolean } = {}): { injector: Injector } {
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
          roleId: 'business_owner',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  const auditLogsProvider = new AuditLogsProvider(db);
  const adminContextProvider = new AdminContextProvider(
    authContextProvider,
    db,
    auditLogsProvider,
    new LedgerRecordsLockProvider(db),
    new LedgerYearEndBalancesProvider(db),
  );
  const owned = { load: async (id: string) => ({ id, owner_id: OWNER, name: NAMES[id] }) };
  const providers = new Map<unknown, unknown>([
    [TenantAwareDBClient, db],
    [AuthContextProvider, authContextProvider],
    [
      AuditLogsProvider,
      options.failingAudit
        ? {
            log: async () => {
              throw new Error('audit log unavailable');
            },
          }
        : auditLogsProvider,
    ],
    [AdminContextProvider, adminContextProvider],
    [LockedPeriodUseProvider, new LockedPeriodUseProvider(adminContextProvider)],
    [FinancialEntitiesProvider, { getFinancialEntityByIdLoader: owned }],
    [TaxCategoriesProvider, { taxCategoryByIdLoader: owned }],
    [BusinessesProvider, { getBusinessByIdLoader: owned }],
    [SortCodesProvider, { getSortCodesByIdLoader: { load: async () => undefined } }],
  ]);
  return { injector: { get: (token: unknown) => providers.get(token) } as unknown as Injector };
}

type Resolver<Args> = (parent: unknown, args: Args, context: { injector: Injector }) => unknown;

const updateAdminContext = (
  context: Record<string, unknown>,
  options?: { failingAudit?: boolean },
) =>
  (
    adminContextResolvers.Mutation!.updateAdminContext as unknown as Resolver<{
      context: Record<string, unknown>;
    }>
  )({}, { context: { ownerId: OWNER, ...context } }, createContext(options));

const setSaleGain = (taxCategoryId: string | null) =>
  (
    adminContextResolvers.Mutation!.updateSecuritiesContext as unknown as Resolver<{
      input: Record<string, unknown>;
    }>
  )(
    {},
    { input: { taxCategories: [{ key: 'FOREIGN_SECURITIES_SALE_GAIN', taxCategoryId }] } },
    createContext(),
  );

async function stored(): Promise<Record<string, unknown>> {
  const { rows } = await pool.query(
    'SELECT * FROM accounter_schema.businesses_admin WHERE id = $1',
    [OWNER],
  );
  return rows[0];
}

async function auditEntries(): Promise<{ action: string; details: Record<string, unknown> }[]> {
  const { rows } = await pool.query(
    `SELECT action, details FROM accounter_schema.audit_logs
     WHERE business_id = $1 ORDER BY created_at`,
    [OWNER],
  );
  return rows;
}

async function seedRecord(invoiceDate: string, debit: string, credit: string, amount: number) {
  const chargeId = randomUUID();
  await pool.query('INSERT INTO accounter_schema.charges (id, owner_id) VALUES ($1, $2)', [
    chargeId,
    OWNER,
  ]);
  await pool.query(
    `INSERT INTO accounter_schema.ledger_records
       (owner_id, charge_id, currency, invoice_date, value_date,
        debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
     VALUES ($1, $2, 'ILS', $3, $3, $4, $6, $5, $6)`,
    [OWNER, chargeId, invoiceDate, debit, credit, amount],
  );
}

/** The settings every test starts from */
async function resetSettings() {
  await pool.query(
    `UPDATE accounter_schema.businesses_admin
     SET fine_tax_category_id = $2,
       donations_tax_category_id = NULL,
       accumulated_depreciation_tax_category_id = NULL,
       rnd_depreciation_expenses_tax_category_id = $5,
       gnm_depreciation_expenses_tax_category_id = NULL,
       marketing_depreciation_expenses_tax_category_id = NULL,
       ledger_lock = $3,
       securities_context = $4
     WHERE id = $1`,
    [
      OWNER,
      PARKING_FINES,
      LEDGER_LOCK,
      JSON.stringify({ taxCategories: { foreignSecuritiesSaleGain: SECURITIES_GAINS } }),
      RND_DEPRECIATION,
    ],
  );
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE business_id = $1', [OWNER]);
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE business_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [OWNER]);
  for (const table of ['ledger_records', 'charges', 'tax_categories']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [OWNER]);
  }
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  // `financial_entities.owner_id` references `businesses`, so the owner is created self-owned
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'locked-year-settings owner', 'business', NULL)`,
    [OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  for (const [id, name] of Object.entries(NAMES)) {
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
  // an admin context: every setting a context requires, on placeholder accounts
  await pool.query(
    `INSERT INTO accounter_schema.businesses_admin (
       id, owner_id, locality,
       vat_business_id, tax_business_id, social_security_business_id,
       default_tax_category_id, input_vat_tax_category_id, output_vat_tax_category_id,
       tax_expenses_tax_category_id, exchange_rate_tax_category_id,
       income_exchange_rate_tax_category_id, exchange_rate_revaluation_tax_category_id,
       fee_tax_category_id, general_fee_tax_category_id, fine_tax_category_id,
       untaxable_gifts_tax_category_id, balance_cancellation_tax_category_id,
       development_foreign_tax_category_id, development_local_tax_category_id,
       expenses_to_pay_tax_category_id, expenses_in_advance_tax_category_id,
       income_to_collect_tax_category_id, salary_excess_expenses_tax_category_id
     )
     VALUES ($1, $1, 'ISR', $1, $1, $1,
       $2, $2, $2, $2, $2, $2, $2, $2, $2, $3, $2, $2, $2, $2, $2, $2, $2, $2)
     ON CONFLICT (id) DO UPDATE SET
       locality = EXCLUDED.locality,
       vat_business_id = EXCLUDED.vat_business_id,
       tax_business_id = EXCLUDED.tax_business_id,
       social_security_business_id = EXCLUDED.social_security_business_id,
       default_tax_category_id = EXCLUDED.default_tax_category_id,
       input_vat_tax_category_id = EXCLUDED.input_vat_tax_category_id,
       output_vat_tax_category_id = EXCLUDED.output_vat_tax_category_id,
       tax_expenses_tax_category_id = EXCLUDED.tax_expenses_tax_category_id,
       exchange_rate_tax_category_id = EXCLUDED.exchange_rate_tax_category_id,
       income_exchange_rate_tax_category_id = EXCLUDED.income_exchange_rate_tax_category_id,
       exchange_rate_revaluation_tax_category_id = EXCLUDED.exchange_rate_revaluation_tax_category_id,
       fee_tax_category_id = EXCLUDED.fee_tax_category_id,
       general_fee_tax_category_id = EXCLUDED.general_fee_tax_category_id,
       fine_tax_category_id = EXCLUDED.fine_tax_category_id,
       untaxable_gifts_tax_category_id = EXCLUDED.untaxable_gifts_tax_category_id,
       balance_cancellation_tax_category_id = EXCLUDED.balance_cancellation_tax_category_id,
       development_foreign_tax_category_id = EXCLUDED.development_foreign_tax_category_id,
       development_local_tax_category_id = EXCLUDED.development_local_tax_category_id,
       expenses_to_pay_tax_category_id = EXCLUDED.expenses_to_pay_tax_category_id,
       expenses_in_advance_tax_category_id = EXCLUDED.expenses_in_advance_tax_category_id,
       income_to_collect_tax_category_id = EXCLUDED.income_to_collect_tax_category_id,
       salary_excess_expenses_tax_category_id = EXCLUDED.salary_excess_expenses_tax_category_id`,
    [OWNER, GENERAL, PARKING_FINES],
  );

  // the locked year
  await seedRecord('2024-03-10', PARKING_FINES, BANK, 250);
  await seedRecord('2024-09-02', BANK, SECURITIES_GAINS, 1800);
  await seedRecord('2024-12-31', RND_DEPRECIATION, DEPRECIATION, 600);
  // the open year
  await seedRecord('2025-02-14', LATE_FEES, BANK, 90);
});

beforeEach(resetSettings);

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('a settings change against the locked years', () => {
  it('refuses to point the fines setting away from a category the locked year booked on', async () => {
    await expect(updateAdminContext({ fineTaxCategoryId: FINES_AND_PENALTIES })).rejects.toThrow(
      `The fines tax category setting cannot be changed: tax category "Parking fines" has ledger records in the locked period (the ledger is locked until ${LEDGER_LOCK}).`,
    );
    expect((await stored()).fine_tax_category_id).toBe(PARKING_FINES);
    expect(await auditEntries()).toEqual([]);
  });

  it('refuses to set the donations setting, for the first time, on a category the locked year booked on', async () => {
    await expect(updateAdminContext({ donationsTaxCategoryId: PARKING_FINES })).rejects.toThrow(
      /^The donations tax category setting cannot be changed: tax category "Parking fines"/,
    );
    expect((await stored()).donations_tax_category_id).toBeNull();
  });

  it('refuses a locked-year category sent in uppercase', async () => {
    await expect(
      updateAdminContext({ donationsTaxCategoryId: PARKING_FINES.toUpperCase() }),
    ).rejects.toThrow(/^The donations tax category setting cannot be changed/);
    expect((await stored()).donations_tax_category_id).toBeNull();
  });

  it('takes the stored category sent in uppercase for no change', async () => {
    await updateAdminContext({ fineTaxCategoryId: PARKING_FINES.toUpperCase() });
    expect((await stored()).fine_tax_category_id).toBe(PARKING_FINES);
    expect(await auditEntries()).toEqual([]);
  });

  it('stores a securities category in lowercase, as the ledger records name it', async () => {
    await setSaleGain(SECURITIES_GAINS.toUpperCase());
    expect((await stored()).securities_context).toEqual({
      taxCategories: { foreignSecuritiesSaleGain: SECURITIES_GAINS },
    });
    await expect(setSaleGain(NEW_SECURITIES_GAINS.toUpperCase())).rejects.toThrow(
      /cannot be changed/,
    );
  });

  it('keeps the settings as they were when the audit entry cannot be written', async () => {
    await expect(
      updateAdminContext({ donationsTaxCategoryId: LATE_FEES }, { failingAudit: true }),
    ).rejects.toThrow();
    expect((await stored()).donations_tax_category_id).toBeNull();
  });

  it('writes nothing of a request it refuses', async () => {
    await expect(
      updateAdminContext({
        accumulatedDepreciationTaxCategoryId: DEPRECIATION,
        fineTaxCategoryId: FINES_AND_PENALTIES,
      }),
    ).rejects.toThrow(/cannot be changed/);
    expect((await stored()).accumulated_depreciation_tax_category_id).toBeNull();
    expect(await auditEntries()).toEqual([]);
  });

  it('sets a setting on a category with records in the open year only, and logs it', async () => {
    await updateAdminContext({ donationsTaxCategoryId: LATE_FEES });
    expect((await stored()).donations_tax_category_id).toBe(LATE_FEES);
    expect(await auditEntries()).toEqual([
      {
        action: 'ADMIN_CONTEXT_UPDATED',
        details: {
          mutation: 'updateAdminContext',
          changes: { donations_tax_category_id: { from: null, to: LATE_FEES } },
          actor: 'api-key:test',
          authType: 'apiKey',
        },
      },
    ]);
  });

  it('changes the fines setting once the ledger is not locked', async () => {
    await pool.query(
      'UPDATE accounter_schema.businesses_admin SET ledger_lock = NULL WHERE id = $1',
      [OWNER],
    );
    await updateAdminContext({ fineTaxCategoryId: FINES_AND_PENALTIES });
    expect((await stored()).fine_tax_category_id).toBe(FINES_AND_PENALTIES);
    expect((await auditEntries()).map(entry => entry.details.changes)).toEqual([
      { fine_tax_category_id: { from: PARKING_FINES, to: FINES_AND_PENALTIES } },
    ]);
  });

  it('logs a change of a setting that is not guarded, and nothing for a request that changes nothing', async () => {
    await updateAdminContext({ accumulatedDepreciationTaxCategoryId: DEPRECIATION });
    await updateAdminContext({ accumulatedDepreciationTaxCategoryId: DEPRECIATION });
    expect((await auditEntries()).map(entry => entry.details.changes)).toEqual([
      { accumulated_depreciation_tax_category_id: { from: null, to: DEPRECIATION } },
    ]);
  });

  it('refuses to replace a depreciation expense category the locked year booked on', async () => {
    // form 6111 reads book depreciation (lines 120 / 130) from the records of the category named now
    await expect(
      updateAdminContext({ rndDepreciationExpensesTaxCategoryId: NEW_RND_DEPRECIATION }),
    ).rejects.toThrow(
      `The R&D depreciation expenses tax category setting cannot be changed: tax category "Lab equipment depreciation" has ledger records in the locked period (the ledger is locked until ${LEDGER_LOCK}).`,
    );
    // nor may another of the three be pointed at it: its records would be counted for that type
    await expect(
      updateAdminContext({ marketingDepreciationExpensesTaxCategoryId: RND_DEPRECIATION }),
    ).rejects.toThrow(/^The marketing depreciation expenses tax category setting cannot be changed/);
    expect(await stored()).toMatchObject({
      rnd_depreciation_expenses_tax_category_id: RND_DEPRECIATION,
      marketing_depreciation_expenses_tax_category_id: null,
    });
    expect(await auditEntries()).toEqual([]);
  });

  it('sets a depreciation expense category the locked year has no records on, and logs it', async () => {
    await updateAdminContext({ gnmDepreciationExpensesTaxCategoryId: OFFICE_DEPRECIATION });
    expect((await stored()).gnm_depreciation_expenses_tax_category_id).toBe(OFFICE_DEPRECIATION);
    expect((await auditEntries()).map(entry => entry.details.changes)).toEqual([
      { gnm_depreciation_expenses_tax_category_id: { from: null, to: OFFICE_DEPRECIATION } },
    ]);
  });

  it('refuses to replace or clear a securities category the locked year booked on', async () => {
    await expect(setSaleGain(NEW_SECURITIES_GAINS)).rejects.toThrow(
      /^The Gain from sale of foreign securities tax category setting cannot be changed: tax category "Securities gains"/,
    );
    await expect(setSaleGain(null)).rejects.toThrow(/cannot be changed/);
    expect((await stored()).securities_context).toEqual({
      taxCategories: { foreignSecuritiesSaleGain: SECURITIES_GAINS },
    });
    expect(await auditEntries()).toEqual([]);
  });

  it('assigns a securities category the locked year does not use, and logs it', async () => {
    await (
      adminContextResolvers.Mutation!.updateSecuritiesContext as unknown as Resolver<{
        input: Record<string, unknown>;
      }>
    )(
      {},
      {
        input: {
          taxCategories: [{ key: 'FOREIGN_SECURITIES_SALE_LOSS', taxCategoryId: LATE_FEES }],
        },
      },
      createContext(),
    );
    expect((await stored()).securities_context).toEqual({
      taxCategories: {
        foreignSecuritiesSaleGain: SECURITIES_GAINS,
        foreignSecuritiesSaleLoss: LATE_FEES,
      },
    });
    expect(await auditEntries()).toEqual([
      {
        action: 'ADMIN_CONTEXT_UPDATED',
        details: {
          mutation: 'updateSecuritiesContext',
          changes: { 'securities.FOREIGN_SECURITIES_SALE_LOSS': { from: null, to: LATE_FEES } },
          actor: 'api-key:test',
          authType: 'apiKey',
        },
      },
    ]);
  });
});
