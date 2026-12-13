import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeFilters } from '../../../router/routes.js';
import { BusinessLedgerRecordsSingle } from '../business-ledger-single.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: { variables: { filters: unknown } }) => unknown>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

describe('BusinessLedgerRecordsSingle', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useQueryMock.mockReset().mockReturnValue([{ data: undefined, fetching: true }, vi.fn()]);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // The year bound a tax category's Balance tab puts in the full-screen link
  it('queries with the dates of ?ledgerRecordsFilters=, for the id it was given', () => {
    const filters = encodeFilters({ fromDate: '2026-01-01', toDate: '2026-12-31' })!;
    const search = new URLSearchParams({ ledgerRecordsFilters: filters });

    act(() =>
      root.render(
        <MemoryRouter initialEntries={[`/tax-categories/entity-1/ledger?${search}`]}>
          <BusinessLedgerRecordsSingle businessId="entity-1" />
        </MemoryRouter>,
      ),
    );

    expect(useQueryMock.mock.calls.at(-1)![0].variables.filters).toEqual({
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      businessIDs: ['entity-1'],
    });
  });
});
