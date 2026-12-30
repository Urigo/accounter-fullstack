// @vitest-environment happy-dom

import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { useMutation } from '../../../relay/use-mutation.js';
import { SalaryChargeReimbursements } from '../../charges/extended-info/salary-reimbursements.js';

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));
vi.mock('../../../relay/use-mutation.js', () => ({ useMutation: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

/* All names, ids and amounts below are made up. */
const employee = { id: 'w1', name: 'Noa Example' };
const data = {
  charge: {
    __typename: 'SalaryCharge',
    id: 'salary-charge',
    reimbursements: [
      {
        id: 'refund-1',
        employee,
        reimbursedCharge: { id: 'taxi-1', userDescription: 'Taxi to the airport' },
        amount: { raw: 195 },
      },
    ],
    reimbursementSuggestions: [
      {
        employee,
        charge: { id: 'taxi-2', userDescription: 'Taxi from the airport', minDocumentsDate: null },
        owed: { raw: 42.7 },
      },
    ],
  },
};

const reimburse = vi.fn(async () => ({}));
const remove = vi.fn(async () => ({}));
const refetch = vi.fn();

beforeEach(() => {
  reimburse.mockClear();
  remove.mockClear();
  useQueryMock.mockReturnValue([{ data, fetching: false }, refetch]);
  vi.mocked(useMutation).mockImplementation(
     (mutation: unknown) =>
      [
        { fetching: false },
        (mutation as { params: { name: string } }).params.name.includes('Remove')
          ? remove
          : reimburse,
      ] as never,
  );
});

describe('Expenses refunded with a salary', () => {
  it('lists the refunds and the expenses still owed', () => {
    const { container } = renderWithRouter(<SalaryChargeReimbursements chargeId="salary-charge" />);
    const refund = container.querySelector('[data-testid="salary-reimbursement"]');
    expect(refund?.textContent).toContain('Taxi to the airport');
    expect(refund?.textContent).toContain('195');
    const owed = container.querySelector('[data-testid="salary-reimbursement-suggestion"]');
    expect(owed?.textContent).toContain('Taxi from the airport');
    expect(owed?.textContent).toContain('42.7');
  });

  it('records an owed expense as refunded here, for what it owes by default', async () => {
    const onChanged = vi.fn();
    const { container } = renderWithRouter(
      <SalaryChargeReimbursements chargeId="salary-charge" onChanged={onChanged} />,
    );
    const button = [...container.querySelectorAll('button')].find(
      element => element.textContent === 'Refunded here',
    );
    await act(async () => button?.click());
    expect(reimburse).toHaveBeenCalledWith({
      salaryChargeId: 'salary-charge',
      employeeId: 'w1',
      reimbursedChargeId: 'taxi-2',
      amount: null,
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it('removes a refund', async () => {
    const { container } = renderWithRouter(<SalaryChargeReimbursements chargeId="salary-charge" />);
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove the refund of Taxi to the airport"]',
    );
    await act(async () => button?.click());
    expect(remove).toHaveBeenCalledWith({ id: 'refund-1' });
  });
});
