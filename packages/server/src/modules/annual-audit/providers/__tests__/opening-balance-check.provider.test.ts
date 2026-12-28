import { describe, expect, it, vi } from 'vitest';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { LedgerYearEndBalancesProvider } from '../../../ledger/providers/ledger-year-end-balances.provider.js';
import type { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { DynamicReportProvider } from '../../../reports/providers/dynamic-report.provider.js';
import { OpeningBalanceCheckProvider } from '../opening-balance-check.provider.js';

const OWNER = '00000000-0000-4000-8000-000000000001';
const BANK = '00000000-0000-4000-8000-000000000101';
const SUPPLIER = '00000000-0000-4000-8000-000000000102';
const REVENUE = '00000000-0000-4000-8000-000000000103';

type Setup = {
  /** evidence_json of the annual_audit_step_status rows, by `${year}:${stepId}` */
  evidence?: Record<string, unknown>;
  snapshots?: {
    id: string;
    template_name: string;
    to_date: string;
    from_date: string;
    scope_owner_id: string;
    created_at: Date;
    leaf_values: Record<string, number>;
  }[];
  /** credit positive, as the ledger keeps them, by the exclusive bound */
  balancesBefore?: Record<string, Record<string, number>>;
  /** credit positive */
  frozen?: Record<string, number> | null;
};

function createProvider(setup: Setup) {
  const writes: { text: string; values: unknown[] }[] = [];
  const evidence = { ...setup.evidence };
  const db = {
    query: vi.fn(async (text: string, values: unknown[]) => {
      if (text.includes('SELECT step_id, evidence_json')) {
        const [, year, stepId] = values as [string, number, string];
        const row = evidence[`${year}:${stepId}`];
        return { rows: row === undefined ? [] : [{ step_id: stepId, evidence_json: row }] };
      }
      if (text.includes('INSERT INTO accounter_schema.annual_audit_step_status')) {
        writes.push({ text, values });
        // apply the patch the way the statement does, for the re-read that follows
        const [, year, key, patch, removedKeys] = values as [
          string,
          number,
          string,
          string,
          string[],
        ];
        const current = (evidence[`${year}:3`] ?? {}) as Record<string, Record<string, unknown>>;
        const explanations = { ...current[key] };
        for (const removed of removedKeys) delete explanations[removed];
        Object.assign(explanations, JSON.parse(patch));
        evidence[`${year}:3`] = { ...current, [key]: explanations };
        return { rows: [] };
      }
      throw new Error(`unexpected query: ${text}`);
    }),
  } as unknown as TenantAwareDBClient;

  const snapshots = setup.snapshots ?? [];
  const dynamicReportProvider = {
    getSnapshotsMetaByOwnerIdLoader: { load: vi.fn(async () => snapshots) },
    getSnapshotById: vi.fn(async ({ id }: { id: string }) => snapshots.find(s => s.id === id)),
  } as unknown as DynamicReportProvider;

  const ledgerProvider = {
    getLedgerBalancesBeforeDate: vi.fn(async ({ beforeDate }: { beforeDate: string }) =>
      Object.entries(setup.balancesBefore?.[beforeDate] ?? {}).map(([entity_id, sum]) => ({
        entity_id,
        sum: String(sum),
      })),
    ),
  } as unknown as LedgerProvider;

  const ledgerYearEndBalancesProvider = {
    getYearEnd: vi.fn(async () =>
      setup.frozen
        ? {
            owner_id: OWNER,
            year: 2024,
            ledger_lock: '2025-03-31',
            captured_at: new Date('2025-04-01T10:00:00Z'),
            balances: new Map(Object.entries(setup.frozen)),
          }
        : null,
    ),
  } as unknown as LedgerYearEndBalancesProvider;

  return {
    provider: new OpeningBalanceCheckProvider(
      db,
      dynamicReportProvider,
      ledgerProvider,
      ledgerYearEndBalancesProvider,
    ),
    writes,
  };
}

const balanceSheetSnapshot = (overrides: Partial<NonNullable<Setup['snapshots']>[number]> = {}) => ({
  id: 'snapshot-new',
  template_name: 'Balance Sheet 2024',
  from_date: '1900-01-01',
  to_date: '2024-12-31',
  scope_owner_id: OWNER,
  created_at: new Date('2025-05-01T10:00:00Z'),
  // debit positive, as the report shows it
  leaf_values: { [BANK]: 1000, [SUPPLIER]: -400, [REVENUE]: -600 },
  ...overrides,
});

describe('OpeningBalanceCheckProvider.getCheck', () => {
  it("compares the books with the previous year's final Balance Sheet baseline", async () => {
    const { provider } = createProvider({
      evidence: { '2024:9': { balanceSheetTemplateName: 'Balance Sheet 2024' } },
      snapshots: [
        balanceSheetSnapshot(),
        // older, another template, another day, another scope: all passed over
        balanceSheetSnapshot({ id: 'older', created_at: new Date('2025-01-01T00:00:00Z') }),
        balanceSheetSnapshot({ id: 'other-template', template_name: 'Draft' }),
        balanceSheetSnapshot({ id: 'mid-year', to_date: '2024-06-30' }),
        balanceSheetSnapshot({ id: 'other-scope', scope_owner_id: BANK }),
      ],
      balancesBefore: {
        '2025-01-01': { [BANK]: -1000, [SUPPLIER]: 450, [REVENUE]: 600, '1900-ignored': 0 },
      },
    });

    const check = await provider.getCheck(OWNER, 2025);

    expect(check).toMatchObject({
      closingDate: '2024-12-31',
      source: 'FINAL_BALANCE_SHEET',
      templateName: 'Balance Sheet 2024',
      capturedAt: new Date('2025-05-01T10:00:00Z'),
      comparedCount: 3,
      unexplainedCount: 1,
    });
    expect(check.differences).toEqual([
      expect.objectContaining({ entityId: SUPPLIER, signedOff: -400, books: -450, difference: -50 }),
    ]);
  });

  it("sums the books over the baseline's own period", async () => {
    const { provider } = createProvider({
      evidence: { '2024:9': { balanceSheetTemplateName: 'Balance Sheet 2024' } },
      snapshots: [balanceSheetSnapshot({ from_date: '2020-01-01' })],
      balancesBefore: {
        '2025-01-01': { [BANK]: -1300, [SUPPLIER]: 400, [REVENUE]: 600 },
        // before the baseline's period: not in its figures
        '2020-01-01': { [BANK]: -300 },
      },
    });

    const check = await provider.getCheck(OWNER, 2025);

    expect(check.differences).toEqual([]);
  });

  it('falls back to the balances frozen when the ledger was locked', async () => {
    const { provider } = createProvider({
      // a final Balance Sheet template without a baseline of the year end
      evidence: { '2024:9': { balanceSheetTemplateName: 'Balance Sheet 2024' } },
      snapshots: [balanceSheetSnapshot({ to_date: '2024-06-30' })],
      frozen: { [BANK]: -1000, [SUPPLIER]: 400, [REVENUE]: 600 },
      balancesBefore: { '2025-01-01': { [BANK]: -1000, [SUPPLIER]: 400, [REVENUE]: 675 } },
    });

    const check = await provider.getCheck(OWNER, 2025);

    expect(check).toMatchObject({
      source: 'YEAR_END_LOCK',
      templateName: null,
      capturedAt: new Date('2025-04-01T10:00:00Z'),
    });
    expect(check.differences).toEqual([
      expect.objectContaining({ entityId: REVENUE, signedOff: -600, books: -675, difference: -75 }),
    ]);
  });

  it('has nothing to compare without signed-off figures', async () => {
    const { provider } = createProvider({ balancesBefore: { '2025-01-01': { [BANK]: -5 } } });

    const check = await provider.getCheck(OWNER, 2025);

    expect(check).toMatchObject({
      source: 'NONE',
      comparedCount: 0,
      differences: [],
      unexplainedCount: 0,
    });
  });
});

describe('OpeningBalanceCheckProvider explanations and approval', () => {
  const setup = (): Setup => ({
    frozen: { [BANK]: -1000, [SUPPLIER]: 400 },
    balancesBefore: { '2025-01-01': { [BANK]: -1000, [SUPPLIER]: 450 } },
  });

  it('refuses approval while a difference has no explanation', async () => {
    const { provider } = createProvider(setup());

    await expect(provider.assertApprovable(OWNER, 2025)).rejects.toThrow(
      /1 of the 1 differences .* have no explanation/,
    );
  });

  it('saves an explanation with the difference it explains, and then allows approval', async () => {
    const { provider, writes } = createProvider(setup());

    const check = await provider.setExplanation({
      ownerId: OWNER,
      year: 2025,
      entityId: SUPPLIER,
      explanation: '  Credit note booked after the audit  ',
    });

    expect(JSON.parse(writes[0]!.values[3] as string)).toEqual({
      [SUPPLIER]: { text: 'Credit note booked after the audit', difference: -50 },
    });
    expect(check.unexplainedCount).toBe(0);
    await expect(provider.assertApprovable(OWNER, 2025)).resolves.toBeUndefined();
  });

  it('removes an explanation given an empty one', async () => {
    const { provider, writes } = createProvider({
      ...setup(),
      evidence: {
        '2025:3': { differenceExplanations: { [SUPPLIER]: { text: 'x', difference: -50 } } },
      },
    });

    const check = await provider.setExplanation({
      ownerId: OWNER,
      year: 2025,
      entityId: SUPPLIER,
      explanation: ' ',
    });

    expect(writes[0]!.values[4]).toEqual([SUPPLIER]);
    expect(check.unexplainedCount).toBe(1);
  });

  it('refuses to explain an account without a difference', async () => {
    const { provider, writes } = createProvider(setup());

    await expect(
      provider.setExplanation({ ownerId: OWNER, year: 2025, entityId: BANK, explanation: 'x' }),
    ).rejects.toThrow(/has no opening balance difference/);
    expect(writes).toEqual([]);
  });

  it('allows approval when there is nothing to compare', async () => {
    const { provider } = createProvider({});

    await expect(provider.assertApprovable(OWNER, 2025)).resolves.toBeUndefined();
  });
});
