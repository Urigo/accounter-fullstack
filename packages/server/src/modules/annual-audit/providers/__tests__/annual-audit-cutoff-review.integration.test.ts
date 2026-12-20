import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { DynamicReportProvider } from '../../../reports/providers/dynamic-report.provider.js';
import { CUTOFF_STEP_ID } from '../../helpers/cutoff.helper.js';
import { AnnualAuditProvider } from '../annual-audit.provider.js';

/**
 * The cut-off step (3a) keeps its review decisions in the step's evidence. Each call sets or
 * removes one key in one statement, and leaves the other keys, the status and the notes alone.
 */

let pool: Pool;
const OWNER = randomUUID();
const YEAR = 2030;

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

function createProvider(): AnnualAuditProvider {
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider());
  return new AnnualAuditProvider(
    {} as AdminContextProvider,
    {} as DynamicReportProvider,
    db,
  );
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'Example Ltd', 'business', NULL)`,
    [OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
});

afterAll(async () => {
  await pool.query('DELETE FROM accounter_schema.annual_audit_step_status WHERE owner_id = $1', [
    OWNER,
  ]);
  await pool.query(
    'DELETE FROM accounter_schema.annual_audit_cutoff_settings WHERE owner_id = $1',
    [OWNER],
  );
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
});

describe('AnnualAuditProvider cut-off reviews', () => {
  it('adds, keeps and removes decisions key by key', async () => {
    const provider = createProvider();
    const base = { ownerId: OWNER, year: YEAR, stepId: CUTOFF_STEP_ID };

    const first = await provider.setCutoffReview({
      ...base,
      section: 'bills',
      key: 'charge-a',
      value: { decision: 'DISMISSED', note: 'a service of next year', at: 'then' },
    });
    expect(first.status).toBe('PENDING');
    expect(JSON.parse(first.evidence!)).toEqual({
      bills: { 'charge-a': { decision: 'DISMISSED', note: 'a service of next year', at: 'then' } },
    });

    // the status and notes the accountant saves are not touched by the review calls
    await provider.upsertStepStatus({
      ownerId: OWNER,
      year: YEAR,
      stepId: CUTOFF_STEP_ID,
      status: 'IN_PROGRESS',
      notes: 'reviewing',
    });

    await provider.setCutoffReview({
      ...base,
      section: 'swings',
      key: 'EXPENSES_TO_PAY',
      value: { note: 'fewer open bills', closingBalance: 100, priorBalance: 300, at: 'then' },
    });
    const second = await provider.setCutoffReview({
      ...base,
      section: 'bills',
      key: 'charge-b',
      value: { decision: 'DISMISSED', note: 'paid in advance', at: 'then' },
    });
    expect(second.status).toBe('IN_PROGRESS');
    expect(second.notes).toBe('reviewing');
    expect(JSON.parse(second.evidence!)).toEqual({
      bills: {
        'charge-a': { decision: 'DISMISSED', note: 'a service of next year', at: 'then' },
        'charge-b': { decision: 'DISMISSED', note: 'paid in advance', at: 'then' },
      },
      swings: {
        EXPENSES_TO_PAY: { note: 'fewer open bills', closingBalance: 100, priorBalance: 300, at: 'then' },
      },
    });

    await provider.setCutoffReview({ ...base, section: 'bills', key: 'charge-a', value: null });
    expect(await provider.getStepEvidence(OWNER, YEAR, CUTOFF_STEP_ID)).toEqual({
      bills: { 'charge-b': { decision: 'DISMISSED', note: 'paid in advance', at: 'then' } },
      swings: {
        EXPENSES_TO_PAY: { note: 'fewer open bills', closingBalance: 100, priorBalance: 300, at: 'then' },
      },
    });
  });

  it('keeps the one note of the minor bills in its own section', async () => {
    const provider = createProvider();
    const row = await provider.setCutoffReview({
      ownerId: OWNER,
      year: YEAR + 1,
      stepId: CUTOFF_STEP_ID,
      section: 'minorBills',
      key: 'all',
      value: { note: 'small items', chargeIds: ['m1'], at: 'then' },
    });
    expect(JSON.parse(row.evidence!)).toEqual({
      minorBills: { all: { note: 'small items', chargeIds: ['m1'], at: 'then' } },
    });
  });

  it('has no evidence for a year with no row', async () => {
    expect(await createProvider().getStepEvidence(OWNER, 1999, CUTOFF_STEP_ID)).toBeUndefined();
  });
});

describe('AnnualAuditProvider cut-off settings', () => {
  it('gives the defaults until set, then keeps what is not given again', async () => {
    const provider = createProvider();
    expect(await provider.getCutoffSettings(OWNER)).toEqual({
      swingRatio: 0.5,
      swingMinimumAmount: 10_000,
      monthsAfterYearEnd: 2,
      materialityAmount: 5000,
    });

    expect(await provider.setCutoffSettings(OWNER, { materialityAmount: 2500 })).toEqual({
      swingRatio: 0.5,
      swingMinimumAmount: 10_000,
      monthsAfterYearEnd: 2,
      materialityAmount: 2500,
    });
    await provider.setCutoffSettings(OWNER, { swingRatio: 0.25, monthsAfterYearEnd: 3 });
    expect(await provider.getCutoffSettings(OWNER)).toEqual({
      swingRatio: 0.25,
      swingMinimumAmount: 10_000,
      monthsAfterYearEnd: 3,
      materialityAmount: 2500,
    });
  });

  it('refuses months out of range at the database too', async () => {
    await expect(
      createProvider().setCutoffSettings(OWNER, { monthsAfterYearEnd: 13 }),
    ).rejects.toThrow();
  });
});
