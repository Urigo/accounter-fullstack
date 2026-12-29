import { act } from 'react';
import { useMutation } from '../../../relay/use-mutation.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { LeaveBalancesTab } from '../worker/leave-balances-tab.js';

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));
vi.mock('../../../relay/use-mutation.js', () => ({ useMutation: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

/* All ids and figures below are made up. */
const data = {
  employeeLeaveBalances: [
    {
      id: 'b1',
      asOfMonth: '2023-12',
      vacationDays: 12.5,
      sicknessDays: null,
      note: 'Previous provider payslip',
    },
    { id: 'b2', asOfMonth: '2025-06', vacationDays: 4, sicknessDays: 30, note: null },
  ],
};

const remove = vi.fn(async () => ({ data: { deleteEmployeeLeaveBalance: true } }));
const refetch = vi.fn();

beforeEach(() => {
  remove.mockClear();
  refetch.mockClear();
  useQueryMock.mockReturnValue([{ data, fetching: false }, refetch]);
  vi.mocked(useMutation).mockReturnValue([{ fetching: false }, remove] as never);
});

describe('Leave balances tab', () => {
  it('lists the balances, latest first, with a dash for a balance the entry does not set', () => {
    const { container } = renderWithRouter(
      <LeaveBalancesTab workerId="w1" startDate="2019-03-01" canEdit />,
    );
    const rows = [...container.querySelectorAll('[data-testid="leave-balance-row"]')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('30');
    expect(rows[1].textContent).toContain('12.5');
    expect(rows[1].textContent).toContain('—');
    expect(rows[1].textContent).toContain('Previous provider payslip');
    expect(container.textContent).toContain('2019-03-01');
  });

  it('removes an entry and reloads', async () => {
    const { container } = renderWithRouter(
      <LeaveBalancesTab workerId="w1" startDate="2019-03-01" canEdit />,
    );
    const button = container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Remove"]')[1];
    await act(async () => button.click());
    expect(remove).toHaveBeenCalledWith({ employeeId: 'w1', asOfMonth: '2023-12' }, {});
    expect(refetch).toHaveBeenCalled();
  });

  it('offers no editing to a viewer', () => {
    const { container } = renderWithRouter(
      <LeaveBalancesTab workerId="w1" startDate="2019-03-01" canEdit={false} />,
    );
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });
});
