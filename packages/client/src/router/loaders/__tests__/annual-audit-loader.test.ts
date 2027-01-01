import type { LoaderFunctionArgs } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { annualAuditLoader, yearEndPricesLoader } from '../annual-audit-loader.js';

const { canSendMock, prefetchMock, rememberedMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
  prefetchMock: vi.fn<(query: { params: { name: string } }, variables: unknown) => void>(),
  rememberedMock: vi.fn<() => unknown>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: canSendMock }));
vi.mock('../root-loader.js', () => ({
  rememberedUserContext: rememberedMock,
  readLoaderUserContext: async () => null,
}));

const args = (path: string, params: Record<string, string> = {}): LoaderFunctionArgs =>
  ({ params, request: new Request(`http://localhost${path}`) }) as unknown as LoaderFunctionArgs;

/** The queries sent, by name. */
const sent = () =>
  Object.fromEntries(
    prefetchMock.mock.calls.map(([query, variables]) => [query.params.name, variables]),
  );

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 25, 12), toFake: ['Date'] });
  canSendMock.mockReset().mockResolvedValue(true);
  prefetchMock.mockReset();
  rememberedMock.mockReset().mockReturnValue({ adminBusinessId: 'owner-1' });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('annualAuditLoader', () => {
  it("starts the saved steps and what the steps check on their own, for the address's year", async () => {
    expect(annualAuditLoader(args('/workflows/annual-audit/2024', { year: '2024' }))).toBeNull();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(8));
    expect(sent()).toEqual({
      AnnualAuditQuery: { ownerId: 'owner-1', year: 2024, previousYear: 2023 },
      Step00CompanySetupQuery: { ownerId: 'owner-1', year: 2024 },
      Step03OpeningBalanceQuery: { ownerId: 'owner-1', year: 2024 },
      Step04FinancialChargesQuery: { ownerId: 'owner-1', year: '2024-12-31' },
      Step05aValidateCodesQuery: { ownerId: 'owner-1', year: 2024 },
      UseReportTemplatesQuery: {},
      Step08LedgerLockQuery: {},
      Step16Shaam6111Query: { year: 2024, businessId: 'owner-1' },
    });
  });

  it('starts the last year where the address names none, or one that cannot be opened', async () => {
    for (const params of [{}, { year: '1987' }] as Record<string, string>[]) {
      prefetchMock.mockReset();
      annualAuditLoader(args('/workflows/annual-audit', params));
      await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(8));
      expect(sent()['AnnualAuditQuery']).toMatchObject({ year: 2025 });
    }
  });

  it('starts nothing for a user with no business of their own', async () => {
    rememberedMock.mockReturnValue({ adminBusinessId: null });
    annualAuditLoader(args('/workflows/annual-audit'));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(prefetchMock).not.toHaveBeenCalled();
  });
});

describe('yearEndPricesLoader', () => {
  it('starts the prices and the charge of the year in the address, or of the last one', async () => {
    for (const [search, year] of [
      ['?year=2023', 2023],
      ['', 2025],
      ['?year=3000', 2025],
    ] as const) {
      prefetchMock.mockReset();
      expect(yearEndPricesLoader(args(`/securities/year-end-prices${search}`))).toBeNull();
      await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(2));
      expect(sent()).toEqual({
        YearEndPricesQuery: { year },
        YearEndPricesChargeQuery: { yearEnd: `${year}-12-31` },
      });
    }
  });
});
