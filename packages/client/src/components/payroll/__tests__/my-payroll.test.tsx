// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PayrollFormKind,
  PayrollLeaveKind,
  PayrollMonthInputsStatus,
} from '../../../gql/schema-types.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { sidelinks, sidelinksFor } from '../../layout/sidelinks.js';
import { MyPayroll } from '../my-payroll/index.js';
import { payslipFixture } from './fixtures.js';

const { useQueryMock, consentMock, downloadMock, logMock, removeMock, submitMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  consentMock: vi.fn(async () => true),
  downloadMock: vi.fn(async (): Promise<string[] | null> => []),
  logMock: vi.fn(async () => 1),
  removeMock: vi.fn(async () => true),
  submitMock: vi.fn(async () => true),
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-download-payroll-form.js', () => ({
  useDownloadPayrollForm: () => ({ downloading: false, downloadForm: downloadMock }),
}));
vi.mock('../../../hooks/use-payroll-self-service.js', () => ({
  useGiveMyPayslipConsent: () => ({ fetching: false, giveMyPayslipConsent: consentMock }),
  useSubmitMyMonthInputs: () => ({ fetching: false, submitMyMonthInputs: submitMock }),
  useLogMyLeaveDays: () => ({ fetching: false, logMyLeaveDays: logMock }),
  useRemoveMyLeaveDay: () => ({ fetching: false, removeMyLeaveDay: removeMock }),
}));

function myPayroll(consented: boolean, leaveDays: unknown[] = []) {
  return {
    openMonth: '2026-12',
    leaveDays,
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
    expect(container.querySelector('[data-testid="log-days"]')).not.toBeNull();
    expect(container.textContent).toContain('Form 101 for');
    expect(container.textContent).toContain('Form 106 for');
    expect(container.textContent).not.toContain('Employer cost');
    expect(container.querySelector('[data-testid="consent-given"]')).not.toBeNull();
  });

  it('sends the employee to the official Form 101, which is the one to sign', () => {
    mockMyPayroll(myPayroll(true));
    const { container } = renderWithRouter(<MyPayroll />);
    expect(container.textContent).toContain('Form 101 here is a draft');
    const link = container.querySelector('a[href="https://www.gov.il/he/service/itc101"]');
    expect(link?.textContent).toBe('Official Form 101 on the Tax Authority site');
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

async function type(input: HTMLInputElement, value: string): Promise<void> {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function buttonWith(container: HTMLElement, text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(candidate =>
    candidate.textContent?.includes(text),
  );
  expect(button, text).toBeDefined();
  return button!;
}

describe('the tax forms', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30) });
    downloadMock.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('are of this year at first: the Form 101 to sign now', async () => {
    mockMyPayroll(myPayroll(true));
    const { container } = renderWithRouter(<MyPayroll />);
    await act(async () => buttonWith(container, 'Form 101 for').click());
    expect(downloadMock).toHaveBeenCalledWith({
      workerId: 'w1',
      form: PayrollFormKind.Form_101,
      year: 2026,
    });
  });

  it('say that the Form 106 of a year that has not ended is partial', async () => {
    mockMyPayroll(myPayroll(true));
    const { container } = renderWithRouter(<MyPayroll />);
    const note = () => container.querySelector('[data-testid="partial-form-106"]')?.textContent;
    expect(note()).toBe('2026 has not ended yet, so Form 106 covers only the months paid so far.');

    const previousYear = container.querySelector<HTMLElement>('[aria-label="Previous year"]')!;
    await act(async () => previousYear.click());
    expect(buttonWith(container, 'Form 106 for 2025')).toBeDefined();
    expect(note()).toBeUndefined();
  });

  it('name the months that the downloaded Form 106 leaves out, next to its year', async () => {
    const leavesOut = 'Form 106 for 2026 leaves out months with no recorded pay: 2026-11.';
    downloadMock.mockResolvedValueOnce([leavesOut]).mockResolvedValueOnce(null);
    mockMyPayroll(myPayroll(true));
    const { container } = renderWithRouter(<MyPayroll />);
    const warnings = () => container.querySelector('[data-testid="form-warnings"]')?.textContent;
    const download = () => act(async () => buttonWith(container, 'Form 106 for').click());
    const step = (label: string) =>
      act(async () => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click());
    expect(warnings()).toBeUndefined();

    await download();
    expect(downloadMock).toHaveBeenCalledWith({
      workerId: 'w1',
      form: PayrollFormKind.Form_106,
      year: 2026,
    });
    expect(warnings()).toBe(leavesOut);
    await step('Previous year');
    expect(warnings()).toBeUndefined();
    await step('Next year');
    expect(warnings()).toBe(leavesOut);

    // a download that fails says so in its toast
    await download();
    expect(warnings()).toBeUndefined();
  });
});

describe('logging days off', () => {
  it('logs today as a sick day by default, and a half day when asked', async () => {
    logMock.mockClear();
    mockMyPayroll(myPayroll(true));
    const { container } = renderWithRouter(<MyPayroll />);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(container.querySelector<HTMLInputElement>('#leave-from')!.value).toBe(today);

    const halfDay = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')][0];
    await act(async () => halfDay.click());
    await act(async () => buttonWith(container, 'Log day').click());
    expect(logMock).toHaveBeenCalledWith({
      from: today,
      to: null,
      kind: PayrollLeaveKind.Sick,
      portion: 0.5,
      note: null,
    });
  });

  it('logs a range as whole vacation days', async () => {
    logMock.mockClear();
    mockMyPayroll(myPayroll(true));
    const { container } = renderWithRouter(<MyPayroll />);
    await act(async () => buttonWith(container, 'Vacation').click());
    await type(container.querySelector<HTMLInputElement>('#leave-from')!, '2026-12-20');
    await type(container.querySelector<HTMLInputElement>('#leave-to')!, '2026-12-24');
    expect(container.textContent).toContain('Fridays and Saturdays in the range are skipped');
    await act(async () => buttonWith(container, 'Log days').click());
    expect(logMock).toHaveBeenCalledWith({
      from: '2026-12-20',
      to: '2026-12-24',
      kind: PayrollLeaveKind.Vacation,
      portion: 1,
      note: null,
    });
  });

  it('lists the logged days with their totals, and removes one', async () => {
    removeMock.mockClear();
    mockMyPayroll(
      myPayroll(true, [
        { id: 'd1', date: '2026-12-06', kind: PayrollLeaveKind.Sick, portion: 1, note: null },
        { id: 'd2', date: '2026-12-07', kind: PayrollLeaveKind.Sick, portion: 0.5, note: 'clinic' },
        { id: 'd3', date: '2027-01-03', kind: PayrollLeaveKind.Vacation, portion: 1, note: null },
      ]),
    );
    const { container } = renderWithRouter(<MyPayroll />);
    const section = container.querySelector<HTMLElement>('[data-testid="leave-days"]')!;
    expect(section.textContent).toContain('Sick 1.5');
    expect(section.textContent).toContain('Vacation 1');
    expect(section.textContent).toContain('clinic');
    // the open month has logged days, so its totals are not typed
    expect(section.textContent).not.toContain('Rather type');

    const remove = section.querySelector<HTMLButtonElement>('[aria-label="Remove 2026-12-07"]')!;
    await act(async () => remove.click());
    expect(removeMock).toHaveBeenCalledWith('d2');
  });
});

describe('reporting that there were no days off', () => {
  /** The page in December 2026, with December's month inputs, if any. */
  function renderDecember(december?: Record<string, unknown>, leaveDays: unknown[] = []) {
    submitMock.mockClear();
    const data = myPayroll(true, leaveDays);
    mockMyPayroll({
      ...data,
      monthInputs: [
        ...data.monthInputs,
        ...(december ? [{ ...data.monthInputs[0], id: 'i2', month: '2026-12', ...december }] : []),
      ],
    });
    const { container } = renderWithRouter(<MyPayroll />);
    const section = container.querySelector<HTMLElement>('[data-testid="leave-days"]')!;
    return {
      section,
      button: (text: string) =>
        [...section.querySelectorAll('button')].find(button => button.textContent?.includes(text)),
    };
  }
  const NO_DAYS = 'No days off in December 2026';

  it('takes one click while nothing is logged', async () => {
    const { section, button } = renderDecember();
    expect(section.textContent).toContain('Nothing logged yet.');
    await act(async () => button(NO_DAYS)!.click());
    expect(submitMock).toHaveBeenCalledExactlyOnceWith({
      month: '2026-12',
      vacationDays: 0,
      sickDays: 0,
      reserveDays: 0,
      note: null,
    });
  });

  it('is asked for although the employer entered that there were none', () => {
    const { section, button } = renderDecember({ vacationDays: 0 });
    expect(section.textContent).toContain('Nothing logged yet.');
    expect(section.textContent).not.toContain('Approved');
    expect(button(NO_DAYS)).toBeDefined();
  });

  it('says what was reported, and does not ask again', () => {
    const { section, button } = renderDecember({
      vacationDays: 0,
      status: PayrollMonthInputsStatus.Submitted,
      submittedAt: '2026-12-31T08:00:00.000Z',
    });
    expect(section.textContent).toContain('You reported no days off.');
    expect(section.textContent).toContain('Submitted');
    expect(section.textContent).not.toContain('Nothing logged yet.');
    expect(button(NO_DAYS)).toBeUndefined();
  });

  it('is a confirmation when the employer entered days', async () => {
    const { section, button } = renderDecember({ vacationDays: 2, employeeNote: 'as agreed' });
    expect(section.textContent).toContain('Vacation 2');
    expect(section.textContent).toContain('Approved');
    expect(button(NO_DAYS)).toBeUndefined();
    await act(async () => button('Confirm these days')!.click());
    expect(submitMock).toHaveBeenCalledExactlyOnceWith({
      month: '2026-12',
      vacationDays: 2,
      sickDays: 0,
      reserveDays: 0,
      note: 'as agreed',
    });
  });

  it('is not offered for days that the employee typed or logged', () => {
    const submittedAt = '2026-12-31T08:00:00.000Z';
    const typed = renderDecember({ vacationDays: 2, submittedAt });
    expect(typed.section.textContent).toContain('Entered as totals.');
    expect(typed.button('Confirm these days')).toBeUndefined();

    const logged = renderDecember({ vacationDays: 1, submittedAt }, [
      { id: 'd1', date: '2026-12-06', kind: PayrollLeaveKind.Vacation, portion: 1, note: null },
    ]);
    expect(logged.button(NO_DAYS)).toBeUndefined();
    expect(logged.button('Confirm these days')).toBeUndefined();
  });
});

describe('typing the totals instead', () => {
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
    await act(async () => buttonWith(container, 'Rather type').click());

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
  const features = {
    employeeExpenses: false,
    netSuite: false,
    myExpenses: false,
    myPayroll: false,
  };
  const linksOf = (own: Partial<typeof features>) =>
    sidelinksFor({ isSuperAdmin: false }, '', 'employee', { ...features, ...own }).map(
      link => link.title,
    );

  it('has only what is their own', () => {
    expect(
      sidelinksFor({ isSuperAdmin: false }, '', 'employee').map(link => link.title),
    ).toEqual(['My Payroll']);
    expect(linksOf({ myPayroll: true })).toEqual(['My Payroll']);
    expect(linksOf({ myPayroll: true, myExpenses: true })).toEqual(['My Payroll', 'My Expenses']);
    expect(linksOf({ myExpenses: true })).toEqual(['My Expenses']);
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
