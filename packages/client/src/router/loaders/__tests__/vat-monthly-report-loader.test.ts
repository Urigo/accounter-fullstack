import type { LoaderFunctionArgs } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import query from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import {
  readVatReportFilter,
  VAT_REPORT_FILTER_PARAM,
  vatReportVariables,
} from '../../../components/reports/vat-monthly-report/utils.js';
import { vatMonthlyReportLoader } from '../vat-monthly-report-loader.js';

const { prefetchMock, readContextMock } = vi.hoisted(() => ({
  prefetchMock: vi.fn<(...args: unknown[]) => void>(),
  readContextMock: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));

vi.mock('../root-loader.js', () => ({ readLoaderUserContext: readContextMock }));

/** Lets the loader's dynamic imports and the promises it chains settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const runLoader = (search = '') =>
  vatMonthlyReportLoader({
    params: {},
    request: new Request(`http://localhost/reports/vat-monthly${search}`),
  } as unknown as LoaderFunctionArgs);

/** The URL parameter as the screen writes it: encoded once by the screen, once by the URL. */
const filterParam = (filter: object) =>
  `?${VAT_REPORT_FILTER_PARAM}=${encodeURIComponent(encodeURIComponent(JSON.stringify(filter)))}`;

describe('vatMonthlyReportLoader', () => {
  beforeEach(() => {
    prefetchMock.mockReset();
    readContextMock.mockReset();
    readContextMock.mockResolvedValue({ adminBusinessId: 'owner-1' });
  });

  it('starts the report query for the filter in the URL, as the screen will ask for it', async () => {
    const filter = { financialEntityId: 'business-2', monthDate: '2025-10-01' };
    expect(runLoader(filterParam(filter))).toBeNull();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));

    expect(prefetchMock).toHaveBeenCalledWith(query, {
      filters: { financialEntityId: 'business-2', monthDate: '2025-10-01' },
    });
  });

  it("defaults to the user's admin business and the screen's default month", async () => {
    runLoader();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));

    expect(prefetchMock.mock.calls[0]?.[1]).toEqual(
      vatReportVariables(readVatReportFilter(null, 'owner-1')),
    );
  });

  it('starts nothing without a user context: the screen asks, and reports, itself', async () => {
    readContextMock.mockResolvedValue(null);
    runLoader();
    await settle();
    await settle();

    expect(prefetchMock).not.toHaveBeenCalled();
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

  it('opens the default report on a broken URL parameter', () => {
    expect(readVatReportFilter('%7Bnot json', 'owner-1')).toEqual(
      readVatReportFilter(null, 'owner-1'),
    );
  });
});
