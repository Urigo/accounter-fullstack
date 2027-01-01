import { beforeEach, expect, it, vi } from 'vitest';
import { monthToBill, readBillingMonth } from '../../../helpers/months.js';
import query from '../../../relay/__generated__/IssueDocumentsQuery.graphql.js';
import { issueDocumentsLoader } from '../issue-documents-loader.js';

const { canSendMock, prefetchMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => boolean>(),
  prefetchMock: vi.fn<(...args: unknown[]) => void>(),
}));
vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: canSendMock }));

const load = (search = '') =>
  issueDocumentsLoader({
    request: new Request(`http://localhost/documents/issue-documents${search}`),
  });

beforeEach(() => {
  canSendMock.mockReset().mockReturnValue(true);
  prefetchMock.mockReset();
});

it('starts the month of the address, or the last full one', async () => {
  expect(load('?month=2026-10')).toBeNull();
  await vi.waitFor(() =>
    expect(prefetchMock).toHaveBeenCalledWith(query, { issueMonth: '2026-10-01' }),
  );
  load();
  await vi.waitFor(() =>
    expect(prefetchMock).toHaveBeenCalledWith(query, { issueMonth: `${monthToBill()}-01` }),
  );
});

it('falls back to the last full month, across a year end and for a month that is none', () => {
  const today = new Date(2027, 0, 1);
  expect(readBillingMonth(new URLSearchParams(), today)).toBe('2026-12');
  for (const month of ['2026-13', '2026-1', 'x', '2026-00']) {
    expect(readBillingMonth(new URLSearchParams({ month }), today)).toBe('2026-12');
  }
  expect(readBillingMonth(new URLSearchParams({ month: '2025-07' }), today)).toBe('2025-07');
});
