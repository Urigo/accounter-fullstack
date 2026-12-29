import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { AnnualAuditProvider } from '../../providers/annual-audit.provider.js';
import { OpeningBalanceCheckProvider } from '../../providers/opening-balance-check.provider.js';
import { annualAuditResolvers } from '../annual-audit.resolver.js';

/*
 * The opening balance check of step 3: who may read it and write its explanations, and in which
 * currency its amounts are given. The ids are made up.
 */

const { resolveReportOwnerMock } = vi.hoisted(() => ({ resolveReportOwnerMock: vi.fn() }));
vi.mock('../../../auth/helpers/report-owner.helper.js', () => ({
  resolveReportOwner: resolveReportOwnerMock,
}));

const REQUESTED_OWNER_ID = 'A1B2C3D4-0000-7000-8000-000000000001';
const OWNER_ID = REQUESTED_OWNER_ID.toLowerCase();
const ACTIVE_OWNER_ID = '0190a1b2-0000-7000-8000-0000000000ff';

function makeInjector() {
  const checkProvider = {
    getCheck: vi.fn(async (ownerId: string, year: number) => ({ ownerId, year })),
    setExplanation: vi.fn(async (input: { ownerId: string }) => ({ ownerId: input.ownerId })),
  };
  const contexts = new Map([
    [OWNER_ID, { ownerId: OWNER_ID, defaultLocalCurrency: 'USD' }],
    [ACTIVE_OWNER_ID, { ownerId: ACTIVE_OWNER_ID, defaultLocalCurrency: 'ILS' }],
  ]);
  const adminContextProvider = {
    adminContextByOwnerIdLoader: { load: vi.fn(async (id: string) => contexts.get(id) ?? null) },
    getVerifiedAdminContext: vi.fn(async () => contexts.get(ACTIVE_OWNER_ID)),
  };
  const annualAuditProvider = {
    recordTrialBalanceExport: vi.fn(async (ownerId: string, year: number) => ({ ownerId, year })),
  };
  const providers = new Map<unknown, unknown>([
    [AnnualAuditProvider, annualAuditProvider],
    [OpeningBalanceCheckProvider, checkProvider],
    [AdminContextProvider, adminContextProvider],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, checkProvider, annualAuditProvider };
}

type AnyResolver = (parent: unknown, args: unknown, context: unknown) => Promise<unknown>;
const resolver = (fn: unknown) => fn as AnyResolver;

describe('annualAuditOpeningBalanceCheck', () => {
  beforeEach(() => {
    resolveReportOwnerMock.mockReset();
    resolveReportOwnerMock.mockResolvedValue(OWNER_ID);
  });

  it("checks the caller's access to the owner and reads the check of the resolved owner", async () => {
    const { injector, checkProvider } = makeInjector();
    await resolver(annualAuditResolvers.Query!.annualAuditOpeningBalanceCheck)(
      {},
      { ownerId: REQUESTED_OWNER_ID, year: 2025 },
      { injector },
    );
    expect(resolveReportOwnerMock).toHaveBeenCalledWith(injector, REQUESTED_OWNER_ID, 'read', {
      allowedRoles: ['business_owner', 'accountant'],
      subject: 'annual audit',
    });
    expect(checkProvider.getCheck).toHaveBeenCalledWith(OWNER_ID, 2025);
  });

  it('reads nothing when the caller may not read the owner', async () => {
    const { injector, checkProvider } = makeInjector();
    resolveReportOwnerMock.mockRejectedValue(new Error('outside the read scope'));
    await expect(
      resolver(annualAuditResolvers.Query!.annualAuditOpeningBalanceCheck)(
        {},
        { ownerId: REQUESTED_OWNER_ID, year: 2025 },
        { injector },
      ),
    ).rejects.toThrow();
    expect(checkProvider.getCheck).not.toHaveBeenCalled();
  });
});

describe('setAnnualAuditOpeningBalanceExplanation', () => {
  beforeEach(() => {
    resolveReportOwnerMock.mockReset();
    resolveReportOwnerMock.mockResolvedValue(OWNER_ID);
  });

  it('writes only to an owner the caller may write to, as the resolved owner', async () => {
    const { injector, checkProvider } = makeInjector();
    await resolver(annualAuditResolvers.Mutation!.setAnnualAuditOpeningBalanceExplanation)(
      {},
      {
        input: {
          ownerId: REQUESTED_OWNER_ID,
          year: 2025,
          entityId: 'entity-1',
          explanation: 'Reclassified after sign-off',
        },
      },
      { injector },
    );
    expect(resolveReportOwnerMock).toHaveBeenCalledWith(injector, REQUESTED_OWNER_ID, 'write', {
      allowedRoles: ['business_owner', 'accountant'],
      subject: 'annual audit',
    });
    expect(checkProvider.setExplanation).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      year: 2025,
      entityId: 'entity-1',
      explanation: 'Reclassified after sign-off',
    });
  });

  it('saves nothing when the caller may not write to the owner', async () => {
    const { injector, checkProvider } = makeInjector();
    resolveReportOwnerMock.mockRejectedValue(new Error('not the active business'));
    await expect(
      resolver(annualAuditResolvers.Mutation!.setAnnualAuditOpeningBalanceExplanation)(
        {},
        { input: { ownerId: REQUESTED_OWNER_ID, year: 2025, entityId: 'entity-1' } },
        { injector },
      ),
    ).rejects.toThrow();
    expect(checkProvider.setExplanation).not.toHaveBeenCalled();
  });
});

describe('AnnualAuditOpeningBalanceDifference amounts', () => {
  const difference = {
    ownerId: OWNER_ID,
    year: 2025,
    entityId: 'entity-1',
    signedOff: 100,
    books: 130,
    difference: 30,
    explanation: { text: 'Reclassified', difference: 25 },
    isExplained: false,
  };

  it('are in the local currency of the business checked, not of the active business', async () => {
    const { injector } = makeInjector();
    const fields = annualAuditResolvers.AnnualAuditOpeningBalanceDifference!;
    for (const field of ['signedOff', 'books', 'difference', 'explainedDifference'] as const) {
      const amount = (await resolver(fields[field])(difference, {}, { injector })) as {
        currency: string;
      };
      expect(amount.currency).toBe('USD');
    }
  });
});

describe('recordAnnualAuditTrialBalanceExport', () => {
  const record = (injector: Injector, year = 2025) =>
    resolver(annualAuditResolvers.Mutation!.recordAnnualAuditTrialBalanceExport)(
      {},
      { input: { ownerId: REQUESTED_OWNER_ID, year } },
      { injector },
    );

  beforeEach(() => {
    resolveReportOwnerMock.mockReset();
    resolveReportOwnerMock.mockResolvedValue(OWNER_ID);
  });

  it("checks that the caller may write the owner's books, and records the export for it", async () => {
    const { injector, annualAuditProvider } = makeInjector();
    await record(injector);
    expect(resolveReportOwnerMock).toHaveBeenCalledWith(injector, REQUESTED_OWNER_ID, 'write', {
      allowedRoles: ['business_owner', 'accountant'],
      subject: 'annual audit',
    });
    expect(annualAuditProvider.recordTrialBalanceExport).toHaveBeenCalledWith(OWNER_ID, 2025);
  });

  it.each([-1, 1999, 2101, 40_000])('refuses the year %i and records nothing', async year => {
    const { injector, annualAuditProvider } = makeInjector();
    await expect(record(injector, year)).rejects.toThrow(
      `Invalid year ${year}: expected a tax year from 2000 to 2100`,
    );
    expect(annualAuditProvider.recordTrialBalanceExport).not.toHaveBeenCalled();
  });

  it('records nothing when the caller may not write the owner', async () => {
    const { injector, annualAuditProvider } = makeInjector();
    resolveReportOwnerMock.mockRejectedValue(new Error('outside the write scope'));
    await expect(record(injector)).rejects.toThrow();
    expect(annualAuditProvider.recordTrialBalanceExport).not.toHaveBeenCalled();
  });
});
