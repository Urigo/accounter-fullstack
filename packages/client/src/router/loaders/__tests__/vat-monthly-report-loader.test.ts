import type { LoaderFunctionArgs } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDefaultVatReportMonth,
  legacyVatReportHref,
  readVatReportFilterFromUrl,
  VAT_REPORT_FILTER_PARAM,
  vatReportHref,
  vatReportVariables,
} from '../../../components/reports/vat-monthly-report/utils.js';
import { shiftMonth } from '../../../helpers/months.js';
import query from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { vatMonthlyReportLoader } from '../vat-monthly-report-loader.js';

const { canSendMock, prefetchMock, readContextMock, rememberedMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => boolean>(),
  prefetchMock: vi.fn<(...args: unknown[]) => void>(),
  readContextMock: vi.fn<() => Promise<unknown>>(),
  rememberedMock: vi.fn<() => unknown>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));

vi.mock('../root-loader.js', () => ({
  readLoaderUserContext: readContextMock,
  rememberedUserContext: rememberedMock,
}));

vi.mock('../../../providers/urql.js', () => ({
  canSendAuthenticatedRequests: canSendMock,
}));

/** Lets the loader's dynamic imports and the promises it chains settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const runLoader = (path = '', month?: string) =>
  vatMonthlyReportLoader({
    params: month ? { month } : {},
    request: new Request(`http://localhost/reports/vat-monthly${path}`),
  } as unknown as LoaderFunctionArgs);

/** An old link's parameter, as the old screen wrote it: encoded by the screen, then by the URL. */
const filterParam = (filter: object) =>
  `?${VAT_REPORT_FILTER_PARAM}=${encodeURIComponent(encodeURIComponent(JSON.stringify(filter)))}`;

describe('vatMonthlyReportLoader', () => {
  beforeEach(() => {
    canSendMock.mockReset();
    canSendMock.mockReturnValue(true);
    prefetchMock.mockReset();
    readContextMock.mockReset();
    readContextMock.mockResolvedValue({ adminBusinessId: 'owner-1' });
    rememberedMock.mockReset();
    rememberedMock.mockReturnValue(null);
  });

  it('starts the report of the month in the path, as the screen will ask for it', async () => {
    expect(runLoader('/2025-10', '2025-10')).toBeNull();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));

    expect(prefetchMock).toHaveBeenCalledWith(query, {
      filters: { financialEntityId: 'owner-1', monthDate: '2025-10-01' },
    });
  });

  it('takes another business and one side of the report from the query string', async () => {
    runLoader('/2025-10?business=business-2&type=income', '2025-10');
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));

    expect(prefetchMock).toHaveBeenCalledWith(query, {
      filters: { financialEntityId: 'business-2', monthDate: '2025-10-01', chargesType: 'INCOME' },
    });
  });

  it("defaults to the user's admin business and the previous month", async () => {
    runLoader();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));

    expect(prefetchMock.mock.calls[0]?.[1]).toEqual({
      filters: { financialEntityId: 'owner-1', monthDate: getDefaultVatReportMonth() },
    });
  });

  it('starts at once with the admin business remembered from the last visit', async () => {
    rememberedMock.mockReturnValue({ adminBusinessId: 'owner-remembered' });
    readContextMock.mockReturnValue(new Promise(() => undefined));
    runLoader('/2025-10', '2025-10');
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));

    expect(readContextMock).not.toHaveBeenCalled();
    expect(prefetchMock).toHaveBeenCalledWith(query, {
      filters: { financialEntityId: 'owner-remembered', monthDate: '2025-10-01' },
    });
  });

  it('starts nothing without a user context: the screen asks, and reports, itself', async () => {
    readContextMock.mockResolvedValue(null);
    runLoader();
    await settle();
    await settle();

    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it('starts nothing without a session, also for a business named in the URL', async () => {
    canSendMock.mockReturnValue(false);
    runLoader('/2025-10?business=business-2', '2025-10');
    await settle();
    await settle();

    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it('starts at once for a business named in the URL, without the user context', async () => {
    readContextMock.mockReturnValue(new Promise(() => undefined));
    runLoader('/2025-10?business=business-2', '2025-10');
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));

    expect(readContextMock).not.toHaveBeenCalled();
  });

  it('sends an old link to the same report at its new address', async () => {
    rememberedMock.mockReturnValue({ adminBusinessId: 'owner-1' });
    const response = await runLoader(
      filterParam({
        financialEntityId: 'owner-1',
        monthDate: '2025-10-15',
        chargesType: 'EXPENSE',
      }),
    );

    expect(response?.status).toBe(302);
    expect(response?.headers.get('Location')).toBe('/reports/vat-monthly/2025-10?type=expense');
    expect(prefetchMock).not.toHaveBeenCalled();
  });
});

describe('VAT report URLs', () => {
  it('reads back what it writes', () => {
    const filter = { financialEntityId: 'business-2', monthDate: '2026-01-01' as const };
    const href = vatReportHref(filter, 'owner-1');
    expect(href).toBe('/reports/vat-monthly/2026-01?business=business-2');
    const url = new URL(href, 'http://localhost');
    expect(
      readVatReportFilterFromUrl(url.pathname.split('/').pop(), url.searchParams, 'owner-1'),
    ).toEqual(filter);
  });

  it('leaves the admin business and the whole report out of the URL', () => {
    expect(
      vatReportHref({ financialEntityId: 'owner-1', monthDate: '2026-01-15' }, 'owner-1'),
    ).toBe('/reports/vat-monthly/2026-01');
  });

  it('opens the previous month for a path that is not a month', () => {
    expect(readVatReportFilterFromUrl('2026-13', new URLSearchParams(), 'owner-1').monthDate).toBe(
      getDefaultVatReportMonth(),
    );
  });

  it('steps across years', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });

  it('opens the default report from a broken old link', () => {
    expect(
      legacyVatReportHref(new URLSearchParams(`${VAT_REPORT_FILTER_PARAM}=%7Bnot json`), 'owner-1'),
    ).toBe(`/reports/vat-monthly/${getDefaultVatReportMonth().slice(0, 7)}`);
  });

  it('points no other URL anywhere', () => {
    expect(legacyVatReportHref(new URLSearchParams('type=income'), 'owner-1')).toBeNull();
  });
});

describe('vatReportVariables', () => {
  it('leaves out an unset charges type, so the loader and the screen send the same variables', () => {
    expect(vatReportVariables({ financialEntityId: 'b', monthDate: '2025-10-01' })).toEqual({
      filters: { financialEntityId: 'b', monthDate: '2025-10-01' },
    });
    expect(
      vatReportVariables({
        financialEntityId: 'b',
        monthDate: '2025-10-01',
        chargesType: 'INCOME' as never,
      }),
    ).toEqual({
      filters: { financialEntityId: 'b', monthDate: '2025-10-01', chargesType: 'INCOME' },
    });
  });
});
