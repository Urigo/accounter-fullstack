// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayrollRunStatus } from '../../../gql/schema-types.js';
import type { PayrollRole } from '../../../hooks/use-payroll-role.js';
import { PayrollScreen } from '../payroll-run/index.js';
import { payslipFixture, totalsFixture } from './fixtures.js';

const { useQueryMock, approveInputsMock, roleState } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  approveInputsMock: vi.fn(async () => true),
  roleState: { current: null as unknown as PayrollRole },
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

vi.mock('../../../hooks/use-payroll-role.js', () => ({
  usePayrollRole: () => roleState.current,
}));

vi.mock('../../../hooks/use-download-payroll-form.js', () => ({
  useDownloadPayrollForm: () => ({ downloading: false, downloadForm: vi.fn() }),
}));

vi.mock('../../../hooks/use-payroll-run-mutations.js', () => {
  const hook = () => ({ fetching: false, execute: vi.fn(async () => true) });
  return {
    useCreatePayrollRun: hook,
    useApproveMonthInputs: () => ({ fetching: false, execute: approveInputsMock }),
    useSubmitPayrollRunForReview: hook,
    useApprovePayrollRun: hook,
    useCommentOnPayrollRun: hook,
    useFinalizePayrollRun: hook,
    useGeneratePayrollRunFiles: () => ({ fetching: false, execute: vi.fn(async () => null) }),
  };
});

vi.mock('../../../hooks/use-payroll-employer-settings.js', () => ({
  useUpdatePayrollEmployerSettings: () => ({ fetching: false, execute: vi.fn(async () => true) }),
}));

// Its charge picker queries the server; the screen only has to offer it.
vi.mock('../payroll-run/finalize-dialog.js', () => ({ FinalizeRunDialog: () => null }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const OWNER: PayrollRole = { role: 'business_owner', isOwner: true, canReview: true, isEmployee: false };
const ACCOUNTANT: PayrollRole = {
  role: 'accountant',
  isOwner: false,
  canReview: true,
  isEmployee: false,
};

const payslips = [
  payslipFixture({
    id: 'p1',
    workerId: 'w1',
    name: 'Noa Example',
    gross: 20_000,
    reimbursements: 250,
    voluntaryDeductions: 100,
  }),
  payslipFixture({ id: 'p2', workerId: 'w2', name: 'Avi Sample', gross: 25_000 }),
];

function runFixture(status: PayrollRunStatus) {
  return {
    id: 'run-1',
    month: '2026-11',
    status,
    rulesVersion: '2026.1',
    createdAt: '2026-12-01T10:00:00.000Z',
    approvedAt: null,
    finalizedAt: null,
    totals: totalsFixture,
    payslips,
    skippedWorkers: [{ worker: { id: 'w3', name: 'Dana Testing' }, reason: 'No terms for this month' }],
    comments: [],
    // Noa earned 18,000 last month: a notable change. Avi has no previous month: new.
    previousMonthDiff: [
      { workerId: 'w1', previousGross: 18_000, previousNet: 13_000, previousEmployerCost: 23_000 },
    ],
    charge: null,
    files: [],
  };
}

type EarlierMonth = {
  month: string;
  allWorkers: boolean;
  workers: Array<{ id: string; name: string }>;
};

const NOA = { id: 'w1', name: 'Noa Example' };
const AVI = { id: 'w2', name: 'Avi Sample' };
const ofEveryone = (month: string): EarlierMonth => ({
  month,
  allWorkers: true,
  workers: [NOA, AVI],
});
const ofAvi = (month: string): EarlierMonth => ({ month, allWorkers: false, workers: [AVI] });

const waitingInputs = (worker: { id: string; name: string }, overrides: object = {}) => ({
  id: `inputs-${worker.id}`,
  vacationDays: 0,
  sickDays: 0,
  reserveDays: 0,
  submittedAt: '2026-11-30T08:00:00.000Z',
  worker,
  ...overrides,
});

function mockQueries(
  run: ReturnType<typeof runFixture> | null,
  previewed: {
    missingMonths?: EarlierMonth[];
    lateMonths?: EarlierMonth[];
    unapprovedInputs?: Array<ReturnType<typeof waitingInputs>>;
    unreportedWorkers?: Array<{ id: string; name: string; hasLogin: boolean }>;
  } = {},
): void {
  useQueryMock.mockImplementation(({ query }: { query: string }) => {
    if (query === 'PayrollRunQuery') {
      return [{ data: { payrollRun: run }, fetching: false }, vi.fn()];
    }
    if (query === 'PayrollRunPreviewQuery') {
      return [
        {
          data: {
            payrollPreview: {
              ...runFixture(PayrollRunStatus.Draft),
              missingMonths: [],
              lateMonths: [],
              unapprovedInputs: [waitingInputs(AVI, { vacationDays: 2 })],
              unreportedWorkers: [],
              ...previewed,
            },
          },
          fetching: false,
        },
        vi.fn(),
      ];
    }
    return [{ data: undefined, fetching: false }, vi.fn()];
  });
}

describe('Payroll screen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useQueryMock.mockReset();
  });

  async function render(): Promise<void> {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/payroll/2026-11']}>
          <Routes>
            <Route path="/payroll/:month" element={<PayrollScreen />} />
          </Routes>
        </MemoryRouter>,
      );
    });
  }

  const buttons = (): string[] =>
    [...container.querySelectorAll('[data-testid="run-actions"] button')].map(
      button => button.textContent?.trim() ?? '',
    );

  it('shows each employee with the month totals, Form 102 and the warnings', async () => {
    roleState.current = OWNER;
    mockQueries(runFixture(PayrollRunStatus.Draft));
    await render();

    const rows = container.querySelectorAll('[data-testid="payroll-row"]');
    expect(rows).toHaveLength(2);
    expect(container.textContent).toContain('Noa Example');
    expect(container.textContent).toContain('Avi Sample');
    // A change over 5% against last month stands out; a worker with no last month is new.
    expect(container.querySelectorAll('[data-testid="notable-change"]')).toHaveLength(1);
    expect(container.textContent).toContain('New');
    expect(container.querySelector('[data-testid="form-102"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="skipped-workers"]')?.textContent).toContain(
      'No terms for this month',
    );
    expect(container.querySelector('[data-testid="unapproved-inputs"]')?.textContent).toContain(
      'Avi Sample',
    );
  });

  describe('the days off that employees report', () => {
    const waiting = () => container.querySelector('[data-testid="unapproved-inputs"]');
    const missing = () => container.querySelector('[data-testid="unreported-days"]');
    const lines = (alert: Element | null) =>
      [...(alert?.querySelectorAll('li') ?? [])].map(line => line.textContent);

    it('says what each one reported: the days, that there were none, or that they took them back', async () => {
      roleState.current = OWNER;
      const DANA = { id: 'w3', name: 'Dana Testing' };
      mockQueries(runFixture(PayrollRunStatus.Draft), {
        unapprovedInputs: [
          waitingInputs(NOA),
          waitingInputs(AVI, { vacationDays: 2, sickDays: 0.5 }),
          waitingInputs(DANA, { submittedAt: null }),
        ],
      });
      await render();
      expect(waiting()?.textContent).toContain('3 employees reported their days off');
      expect(lines(waiting())).toEqual([
        'Noa Example: no days off',
        'Avi Sample: 2 vacation, 0.5 sick, 0 reserve duty',
        'Dana Testing: removed the days they had logged',
      ]);
      expect(missing()).toBeNull();
    });

    it('lets the owner approve those on the list, and the accountant only read it', async () => {
      approveInputsMock.mockClear();
      const approve = () => waiting()?.querySelector('button');
      const unapprovedInputs = [waitingInputs(NOA), waitingInputs(AVI)];
      roleState.current = ACCOUNTANT;
      mockQueries(runFixture(PayrollRunStatus.Draft), { unapprovedInputs });
      await render();
      expect(approve()).toBeNull();

      roleState.current = OWNER;
      await render();
      expect(approve()?.textContent).toBe('Approve all');
      await act(async () => approve()!.click());
      expect(approveInputsMock).toHaveBeenCalledExactlyOnceWith({
        month: '2026-11',
        workerIds: ['w1', 'w2'],
      });
    });

    it('names who has not reported yet, and who can not', async () => {
      roleState.current = OWNER;
      mockQueries(runFixture(PayrollRunStatus.Draft), {
        unapprovedInputs: [],
        unreportedWorkers: [
          { ...NOA, hasLogin: true },
          { ...AVI, hasLogin: false },
        ],
      });
      await render();
      expect(waiting()).toBeNull();
      expect(missing()?.textContent).toContain('2 employees have not reported their days off yet');
      expect(lines(missing())).toEqual([
        'Noa Example',
        'Avi Sample (no access to My payroll yet)',
      ]);
      expect(missing()?.querySelector('a')?.getAttribute('href')).toBe('/workers/w1?tab=inputs');
    });
  });

  it('opens an employee’s payslip from the row', async () => {
    roleState.current = OWNER;
    mockQueries(runFixture(PayrollRunStatus.Draft));
    await render();

    const toggle = container.querySelector<HTMLButtonElement>(
      '[aria-label="Show the payslip of Noa Example"]',
    );
    await act(async () => toggle?.click());
    expect(container.textContent).toContain('Base salary');
    // Net 14,300, plus 250 reimbursed, less 100 deducted at the worker's request.
    expect(container.querySelector('[data-testid="payslip-net-to-pay"]')?.textContent).toContain(
      '14,450',
    );
    expect(container.textContent).toContain('Reimbursements');
    expect(container.textContent).toContain('Voluntary deductions');
  });

  it('offers the payroll settings to the owner and the accountant, and nobody else', async () => {
    const settingsButton = (): HTMLButtonElement | undefined =>
      [...container.querySelectorAll('button')].find(
        button => button.textContent?.trim() === 'Payroll settings',
      );
    roleState.current = OWNER;
    mockQueries(runFixture(PayrollRunStatus.Draft));
    await render();
    expect(settingsButton()).toBeDefined();

    roleState.current = ACCOUNTANT;
    await render();
    expect(settingsButton()).toBeDefined();

    roleState.current = { role: 'employee', isOwner: false, canReview: false, isEmployee: true };
    await render();
    expect(settingsButton()).toBeUndefined();
  });

  it('lets only the owner generate the files, once the run is approved', async () => {
    const generateButton = (): HTMLButtonElement | undefined =>
      [...container.querySelectorAll('button')].find(
        button => button.textContent?.trim() === 'Generate files',
      );
    roleState.current = OWNER;
    mockQueries(runFixture(PayrollRunStatus.Draft));
    await render();
    expect(generateButton()).toBeUndefined();

    // the pension files and the salary transfer are needed before the run is finalized
    for (const status of [PayrollRunStatus.Approved, PayrollRunStatus.Finalized]) {
      mockQueries(runFixture(status));
      await render();
      expect(generateButton()).toBeDefined();
    }

    roleState.current = ACCOUNTANT;
    await render();
    expect(generateButton()).toBeUndefined();
  });

  it('offers the owner the whole lifecycle of a draft', async () => {
    roleState.current = OWNER;
    mockQueries(runFixture(PayrollRunStatus.Draft));
    await render();
    expect(buttons()).toEqual(['Recalculate', 'Send for review', 'Approve']);
  });

  it('lets the accountant approve a run in review, but not recalculate or finalize it', async () => {
    roleState.current = ACCOUNTANT;
    mockQueries(runFixture(PayrollRunStatus.InReview));
    await render();
    expect(buttons()).toEqual(['Approve']);
    expect(container.querySelector('[data-testid="run-actions"]')?.textContent).not.toContain(
      'Finalize',
    );
  });

  it('leaves finalizing an approved run to the owner', async () => {
    roleState.current = ACCOUNTANT;
    mockQueries(runFixture(PayrollRunStatus.Approved));
    await render();
    expect(buttons()).toEqual([]);
    expect(container.textContent).toContain('the owner finalizes it');

    roleState.current = OWNER;
    await render();
    expect(buttons()).toContain('Finalize to salary charge');
  });

  it('shows the preview and a create button when the month has no run', async () => {
    roleState.current = OWNER;
    mockQueries(null);
    await render();
    expect(buttons()).toEqual(['Create run']);
    expect(container.querySelectorAll('[data-testid="payroll-row"]')).toHaveLength(2);
  });

  describe('earlier months of the tax year', () => {
    /** Months that the year-to-date amounts leave out. */
    const warning = () => container.querySelector('[data-testid="earlier-months"]');
    /** Months that this one makes up for. */
    const notice = () => container.querySelector('[data-testid="late-months"]');
    const outOfDate = () => container.querySelector('[data-testid="run-out-of-date"]');
    const linksOf = (alert: Element | null) =>
      [...(alert?.querySelectorAll('a') ?? [])].map(link => [
        link.textContent,
        link.getAttribute('href'),
      ]);
    const disabledButtons = () =>
      container.querySelectorAll('[data-testid="run-actions"] button:disabled').length;

    it('says which month is missing and what to do, and holds nothing back', async () => {
      const missing = { missingMonths: [ofEveryone('2026-10')] };
      for (const [role, status, offered] of [
        [OWNER, PayrollRunStatus.Draft, ['Recalculate', 'Send for review', 'Approve']],
        [OWNER, PayrollRunStatus.Approved, ['Recalculate', 'Finalize to salary charge']],
        [ACCOUNTANT, PayrollRunStatus.InReview, ['Approve']],
        [ACCOUNTANT, PayrollRunStatus.Approved, []],
      ] as const) {
        roleState.current = role;
        mockQueries(runFixture(status), missing);
        await render();

        const text = warning()?.textContent;
        expect(text).toContain('The year-to-date amounts leave out an earlier month');
        expect(text).toContain('Generate the ledgers of the earlier salary charges');
        expect(text).toContain('enter the missing salary records. Then recalculate the run.');
        // everyone lacks the month, so nobody is named
        expect(linksOf(warning())).toEqual([['October 2026', '/payroll/2026-10']]);
        expect(buttons()).toEqual(offered);
        expect(disabledButtons()).toBe(0);
      }
    });

    it('names the workers of a month that others have', async () => {
      roleState.current = OWNER;
      mockQueries(runFixture(PayrollRunStatus.Draft), {
        missingMonths: [ofEveryone('2026-08'), ofAvi('2026-10')],
      });
      await render();
      expect(warning()?.textContent).toContain('leave out 2 earlier months');
      expect(warning()?.textContent).toContain('October 2026: Avi Sample');
      expect(linksOf(warning())).toEqual([
        ['August 2026', '/payroll/2026-08'],
        ['October 2026', '/payroll/2026-10'],
        ['Avi Sample', '/workers/w2?tab=payslips'],
      ]);
    });

    it('does not ask to recalculate a run that was not created yet', async () => {
      roleState.current = OWNER;
      mockQueries(null, { missingMonths: [ofEveryone('2026-10')] });
      await render();
      expect(warning()?.textContent).toContain('enter the missing salary records.');
      expect(warning()?.textContent).not.toContain('recalculate');
      expect(buttons()).toEqual(['Create run']);
    });

    it('says which months this one makes up for, and why its amounts are not regular', async () => {
      for (const [role, run, offered] of [
        [OWNER, null, ['Create run']],
        [ACCOUNTANT, runFixture(PayrollRunStatus.InReview), ['Approve']],
        [
          OWNER,
          runFixture(PayrollRunStatus.Approved),
          ['Recalculate', 'Finalize to salary charge'],
        ],
      ] as const) {
        roleState.current = role;
        mockQueries(run, { lateMonths: [ofEveryone('2026-10')] });
        await render();

        const text = notice()?.textContent;
        expect(text).toContain('This month makes up for an earlier month');
        expect(text).toContain('Stored only after a later month of the tax year was finalized:');
        expect(text).toContain('These can be higher or lower than in a regular month.');
        expect(linksOf(notice())).toEqual([['October 2026', '/payroll/2026-10']]);
        // nothing is wrong with the month
        expect(warning()).toBeNull();
        expect(outOfDate()).toBeNull();
        expect(buttons()).toEqual(offered);
        expect(disabledButtons()).toBe(0);
      }
    });

    it('names the workers a month is made up for when others had it in time', async () => {
      roleState.current = OWNER;
      mockQueries(runFixture(PayrollRunStatus.Draft), {
        missingMonths: [ofAvi('2026-07')],
        lateMonths: [ofEveryone('2026-08'), ofAvi('2026-09')],
      });
      await render();
      expect(notice()?.textContent).toContain('This month makes up for 2 earlier months');
      expect(linksOf(notice())).toEqual([
        ['August 2026', '/payroll/2026-08'],
        ['September 2026', '/payroll/2026-09'],
        ['Avi Sample', '/workers/w2?tab=payslips'],
      ]);
      // a month that is still missing is another matter
      expect(linksOf(warning())).toEqual([
        ['July 2026', '/payroll/2026-07'],
        ['Avi Sample', '/workers/w2?tab=payslips'],
      ]);
    });

    it('says that an approved run is out of date when a month was stored after it', async () => {
      roleState.current = OWNER;
      const run = {
        ...runFixture(PayrollRunStatus.Approved),
        payslips: [
          payslips[0],
          payslipFixture({ id: 'p2', workerId: 'w2', name: 'Avi Sample', monthsCounted: 10 }),
        ],
      };
      mockQueries(run);
      await render();
      expect(outOfDate()?.textContent).toContain(
        'An earlier month of the tax year was stored after the run was calculated',
      );
      // the month's own gross is the same
      expect(outOfDate()?.textContent).not.toContain('Calculated now');
      expect(warning()).toBeNull();
      expect(buttons()).toEqual(['Recalculate', 'Finalize to salary charge']);
      expect(disabledButtons()).toBe(0);

      // it makes up for the month only once it is recalculated
      mockQueries(run, { lateMonths: [ofAvi('2026-10')] });
      await render();
      expect(outOfDate()).not.toBeNull();
      expect(notice()).toBeNull();
    });

    it('says that a run is out of date when its gross is another one now', async () => {
      roleState.current = OWNER;
      mockQueries({
        ...runFixture(PayrollRunStatus.Approved),
        totals: { ...totalsFixture, gross: 44_000 },
      });
      await render();
      expect(outOfDate()?.textContent).toContain('gross is ₪ 45,000.00, not ₪ 44,000.00.');
      expect(outOfDate()?.textContent).not.toContain('An earlier month');
    });

    it('says that it cannot tell when the preview of a stored run fails', async () => {
      roleState.current = OWNER;
      for (const [status, told] of [
        [PayrollRunStatus.Approved, true],
        [PayrollRunStatus.Finalized, false],
      ] as const) {
        mockQueries(runFixture(status));
        const answered = useQueryMock.getMockImplementation()!;
        useQueryMock.mockImplementation((options: { query: string }) =>
          options.query === 'PayrollRunPreviewQuery'
            ? [{ data: undefined, fetching: false, error: new Error('Refused') }, vi.fn()]
            : answered(options),
        );
        await render();
        expect(container.textContent?.includes('Could not load the payroll preview')).toBe(told);
        // the run itself is still shown
        expect(container.querySelectorAll('[data-testid="payroll-row"]')).toHaveLength(2);
      }
    });

    it('says nothing when no month is left out, or once the month is finalized', async () => {
      roleState.current = OWNER;
      mockQueries(runFixture(PayrollRunStatus.Approved));
      await render();
      expect(warning()).toBeNull();
      expect(notice()).toBeNull();
      expect(outOfDate()).toBeNull();

      mockQueries(runFixture(PayrollRunStatus.Finalized), {
        missingMonths: [ofEveryone('2026-10')],
        lateMonths: [ofEveryone('2026-09')],
      });
      await render();
      expect(warning()).toBeNull();
      expect(notice()).toBeNull();
      expect(outOfDate()).toBeNull();
    });
  });
});
