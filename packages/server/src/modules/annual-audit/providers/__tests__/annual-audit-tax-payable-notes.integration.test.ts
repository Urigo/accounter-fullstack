import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { DynamicReportProvider } from '../../../reports/providers/dynamic-report.provider.js';
import { AnnualAuditProvider } from '../annual-audit.provider.js';

const OWNER_ID = '00000000-0000-0000-0000-0000000013a0';
const YEAR = 2025;
const CHARGE_A = '00000000-0000-4000-8000-0000000013a1';
const CHARGE_B = '00000000-0000-4000-8000-0000000013a2';

let pool: Pool;
const dbClients: TenantAwareDBClient[] = [];

function createProvider() {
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
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  dbClients.push(db);
  return new AnnualAuditProvider(
    { getVerifiedAdminContext: () => Promise.resolve({ ownerId: OWNER_ID }) } as never as AdminContextProvider,
    {} as DynamicReportProvider,
    db,
  );
}

async function cleanup() {
  await pool.query('DELETE FROM accounter_schema.annual_audit_step_status WHERE owner_id = $1', [
    OWNER_ID,
  ]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'Example Ltd (tax payable notes test)', 'business', NULL)
     ON CONFLICT (id) DO NOTHING`,
    [OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country)
     VALUES ($1, $1, 'ISR')
     ON CONFLICT (id) DO NOTHING`,
    [OWNER_ID],
  );
});

afterAll(async () => {
  await cleanup();
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER_ID]);
  // the pool is shared with other suites: not closed here
});

beforeEach(cleanup);

afterEach(async () => {
  await Promise.all(dbClients.splice(0).map(client => client.dispose()));
});

describe('step 13 tax payable notes', () => {
  it('creates the step row as pending with the note', async () => {
    const row = await createProvider().setTaxPayableNote({
      ownerId: OWNER_ID,
      year: YEAR,
      chargeId: CHARGE_A,
      note: '  Refund of an earlier year  ',
    });

    expect(row.stepId).toBe('13');
    expect(row.status).toBe('PENDING');
    expect(JSON.parse(row.evidence!)).toEqual({
      taxPayableNotes: { [CHARGE_A]: 'Refund of an earlier year' },
    });
  });

  it('adds a second note without touching the first, the status or the step notes', async () => {
    await createProvider().upsertStepStatus({
      ownerId: OWNER_ID,
      year: YEAR,
      stepId: '13',
      status: 'IN_PROGRESS',
      notes: 'Waiting for the assessment',
    });
    await createProvider().setTaxPayableNote({
      ownerId: OWNER_ID,
      year: YEAR,
      chargeId: CHARGE_A,
      note: 'First',
    });
    const row = await createProvider().setTaxPayableNote({
      ownerId: OWNER_ID,
      year: YEAR,
      chargeId: CHARGE_B,
      note: 'Second',
    });

    expect(row.status).toBe('IN_PROGRESS');
    expect(row.notes).toBe('Waiting for the assessment');
    const notes = await createProvider().getTaxPayableNotes(OWNER_ID, YEAR);
    expect(Object.fromEntries(notes)).toEqual({ [CHARGE_A]: 'First', [CHARGE_B]: 'Second' });
  });

  it('replaces a note, and removes it when empty', async () => {
    const provider = createProvider();
    await provider.setTaxPayableNote({ ownerId: OWNER_ID, year: YEAR, chargeId: CHARGE_A, note: 'Old' });
    await provider.setTaxPayableNote({ ownerId: OWNER_ID, year: YEAR, chargeId: CHARGE_B, note: 'Kept' });
    await provider.setTaxPayableNote({ ownerId: OWNER_ID, year: YEAR, chargeId: CHARGE_A, note: 'New' });
    expect((await provider.getTaxPayableNotes(OWNER_ID, YEAR)).get(CHARGE_A)).toBe('New');

    await provider.setTaxPayableNote({ ownerId: OWNER_ID, year: YEAR, chargeId: CHARGE_A, note: '  ' });
    expect(Object.fromEntries(await provider.getTaxPayableNotes(OWNER_ID, YEAR))).toEqual({
      [CHARGE_B]: 'Kept',
    });
  });

  it('removing a note of a year with no row leaves no notes', async () => {
    await createProvider().setTaxPayableNote({
      ownerId: OWNER_ID,
      year: YEAR,
      chargeId: CHARGE_A,
      note: null,
    });
    expect((await createProvider().getTaxPayableNotes(OWNER_ID, YEAR)).size).toBe(0);
  });

  it('stores advance months next to the notes, by payment year, and reads them across years', async () => {
    const provider = createProvider();
    await provider.setTaxPayableNote({ ownerId: OWNER_ID, year: YEAR, chargeId: CHARGE_A, note: 'A note' });
    await provider.setTaxPayableAdvancePeriod({
      ownerId: OWNER_ID,
      paymentYear: YEAR,
      chargeId: CHARGE_A,
      period: '2024-12',
    });
    await provider.setTaxPayableAdvancePeriod({
      ownerId: OWNER_ID,
      paymentYear: YEAR + 1,
      chargeId: CHARGE_B,
      period: '2025-12',
    });

    const periods = await provider.getTaxPayableAdvancePeriods(OWNER_ID, [YEAR, YEAR + 1]);
    expect(Object.fromEntries(periods)).toEqual({
      [CHARGE_A]: { year: 2024, month: 12 },
      [CHARGE_B]: { year: 2025, month: 12 },
    });
    expect((await provider.getTaxPayableNotes(OWNER_ID, YEAR)).get(CHARGE_A)).toBe('A note');

    await provider.setTaxPayableAdvancePeriod({
      ownerId: OWNER_ID,
      paymentYear: YEAR,
      chargeId: CHARGE_A,
      period: null,
    });
    expect((await provider.getTaxPayableAdvancePeriods(OWNER_ID, [YEAR])).size).toBe(0);
  });

  it('refuses a period that is not YYYY-MM', async () => {
    await expect(
      createProvider().setTaxPayableAdvancePeriod({
        ownerId: OWNER_ID,
        paymentYear: YEAR,
        chargeId: CHARGE_A,
        period: '2025-13',
      }),
    ).rejects.toThrow('expected YYYY-MM');
  });
});
