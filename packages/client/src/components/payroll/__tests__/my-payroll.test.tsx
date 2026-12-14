// @vitest-environment happy-dom

import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PayrollMonthInputsStatus } from '../../../gql/graphql.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { employeeSidelinks, sidelinks, sidelinksFor } from '../../layout/sidelinks.js';
import { MyPayroll } from '../my-payroll/index.js';
import { payslipFixture } from './fixtures.js';

const { useQueryMock, consentMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  consentMock: vi.fn(async () => true),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));
vi.mock('../../../hooks/use-download-payroll-form.js', () => ({
  useDownloadPayrollForm: () => ({ downloading: false, downloadForm: vi.fn() }),
}));
vi.mock('../../../hooks/use-payroll-self-service.js', () => ({
  useGiveMyPayslipConsent: () => ({ fetching: false, giveMyPayslipConsent: consentMock }),
  useSubmitMyMonthInputs: () => ({ fetching: false, submitMyMonthInputs: vi.fn(async () => true) }),
}));

function myPayroll(consented: boolean) {
  return {
    openMonth: '2026-12',
    worker: {
      id: 'w1',
      name: 'Noa Example',
      email: 'noa@example.com',
      startDate: '2024-03-01',
      payslipConsent: consented ? { consentedAt: '2026-01-10T09:00:00.000Z', method: 'SELF' } : null,
    },
    payslips: [payslipFixture({ id: 'p1', workerId: 'w1', name: 'Noa Example' })],
    monthInputs: [
      {
        id: 'i1',
        month: '2026-11',
        status: PayrollMonthInputsStatus.Approved,
        vacationDays: 1,
        sickDays: 0,
        reserveDays: 0,
        employeeNote: null,
        submittedAt: null,
        approvedAt: null,
      },
    ],
  };
}

function mockMyPayroll(data: unknown): void {
  useQueryMock.mockReturnValue([{ data: { myPayroll: data }, fetching: false }, vi.fn()]);
}

describe('My payroll', () => {
  it('says so when the login is not linked to an employee', () => {
    mockMyPayroll(null);
    const { container } = renderWithRouter(<MyPayroll />);
    expect(container.querySelector('[data-testid="no-linked-worker"]')).not.toBeNull();
  });

  it('shows the employee their payslips, the days form and the forms, without employer cost', () => {
    mockMyPayroll(myPayroll(true));
    const { container } = renderWithRouter(<MyPayroll />);
    expect(container.textContent).toContain('Noa Example');
    expect(container.querySelector('[data-testid="submit-days"]')).not.toBeNull();
    expect(container.textContent).toContain('Form 101 for');
    expect(container.textContent).toContain('Form 106 for');
    expect(container.textContent).not.toContain('Employer cost');
    expect(container.querySelector('[data-testid="consent-given"]')).not.toBeNull();
  });

  it('asks for digital payslip consent until it is given', async () => {
    mockMyPayroll(myPayroll(false));
    const { container } = renderWithRouter(<MyPayroll />);
    const button = [...container.querySelectorAll('button')].find(candidate =>
      candidate.textContent?.includes('receive payslips digitally'),
    );
    expect(button).toBeDefined();
    const { act } = await import('react');
    await act(async () => button?.click());
    expect(consentMock).toHaveBeenCalledOnce();
  });
});

describe('the days card', () => {
  async function type(input: HTMLInputElement, value: string): Promise<void> {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  /** Whether leaving the page would ask: the browser's prompt is the guard's observable side */
  function leavingAsks(): boolean {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('asks before days that were not submitted are lost, and not once they are', async () => {
    mockMyPayroll(myPayroll(true));
    const { container, rerender } = renderWithRouter(<MyPayroll />);
    expect(leavingAsks()).toBe(false);

    const vacation = container.querySelector<HTMLInputElement>('#my-vacation')!;
    await type(vacation, '1.0');
    await type(container.querySelector<HTMLInputElement>('#my-sick')!, '');
    expect(leavingAsks()).toBe(true);

    // The submit stores 1 and 0, and the page reads them again; the card keeps what was typed
    const submitted = myPayroll(true);
    mockMyPayroll({
      ...submitted,
      monthInputs: [
        ...submitted.monthInputs,
        {
          ...submitted.monthInputs[0],
          id: 'i2',
          month: '2026-12',
          status: PayrollMonthInputsStatus.Submitted,
          vacationDays: 1,
        },
      ],
    });
    act(() => rerender(<MyPayroll />));
    expect(vacation.value).toBe('1.0');
    expect(leavingAsks()).toBe(false);
  });
});

describe('the sidebar of an employee', () => {
  it('has only their own payroll', () => {
    expect(sidelinksFor({ isSuperAdmin: false }, '', 'employee')).toBe(employeeSidelinks);
    expect(employeeSidelinks.map(link => link.title)).toEqual(['My Payroll']);
  });

  it('is the full sidebar for the owner and the accountant', () => {
    expect(sidelinksFor({ isSuperAdmin: false }, '', 'business_owner')).toBe(sidelinks);
    expect(sidelinksFor({ isSuperAdmin: false }, '', 'accountant')).toBe(sidelinks);
    const people = sidelinks.find(link => link.title === 'People');
    expect(people?.sub?.map(link => link.title)).toEqual([
      'Workers',
      'Payroll',
      'Pensions',
      'Payroll Audit',
      'Salaries',
      'My Payroll',
    ]);
  });
});
