import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayrollRunStatus } from '../../../gql/schema-types.js';
import type { FinalizeWarningQuery$data } from '../../../relay/__generated__/FinalizeWarningQuery.graphql.js';
import type { MockedQueryOptions } from '../../../relay/testing.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { FinalizeRunDialog } from '../payroll-run/finalize-dialog.js';

const { useQueryMock, finalizeMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  finalizeMock: vi.fn<(variables: { month: string; chargeId: string }) => Promise<boolean>>(),
}));

vi.mock('../../../relay/form-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useFormQuery: (await import('../../../relay/testing.js')).mockedFormQuery(useQueryMock),
}));
vi.mock('../../../hooks/use-payroll-run-mutations.js', () => ({
  useFinalizePayrollRun: () => ({ fetching: false, execute: finalizeMock }),
}));

type Preview = FinalizeWarningQuery$data['payrollPreview'];
type Check = { data?: FinalizeWarningQuery$data; fetching: boolean; error?: Error };

/* All names and figures below are made up. */
const NOA = { id: 'w1', name: 'Noa Example' };
const AVI = { id: 'w2', name: 'Avi Sample' };

/** A month's payroll: its gross, and how many months Avi's year-to-date amounts count. */
const payroll = (gross: number, monthsOfAvi: number) => ({
  totals: { gross },
  payslips: [
    { workerId: NOA.id, ytd: { months: 11 } },
    { workerId: AVI.id, ytd: { months: monthsOfAvi } },
  ],
});
const earlierMonth = (month: string) => ({ month, allWorkers: true, workers: [NOA, AVI] });

/** The stored run, and the month as it is calculated now. */
const compared = (run: ReturnType<typeof payroll>, now: Partial<Preview> = {}): Check => ({
  data: {
    payrollRun: run,
    payrollPreview: {
      ...payroll(45_000, 11),
      missingMonths: [],
      incompletePayslips: [],
      ...now,
    },
  },
  fetching: false,
});
const UP_TO_DATE = payroll(45_000, 11);

function answer(status: PayrollRunStatus | null, check: Check): void {
  useQueryMock.mockImplementation(({ query, pause }: MockedQueryOptions) => {
    if (pause) {
      return [{ data: undefined, fetching: false }];
    }
    switch (query) {
      case 'FinalizeDialogRunQuery': {
        const run = status && { status, totals: { workerCount: 2, net: 33_600 } };
        return [{ data: { payrollRun: run }, fetching: false }];
      }
      case 'FinalizeWarningQuery':
        return [check];
      default:
        return [{ data: { allCharges: { nodes: [] } }, fetching: false }];
    }
  });
}

function openFromCharge() {
  const onOpenChange = vi.fn();
  const onFinalized = vi.fn();
  renderWithRouter(
    <FinalizeRunDialog
      open
      onOpenChange={onOpenChange}
      chargeId="charge-1"
      onFinalized={onFinalized}
    />,
  );
  return { onOpenChange, onFinalized };
}

const dialogText = () => document.querySelector('[role="dialog"]')?.textContent;
const warning = () => document.querySelector('[data-testid="finalize-warning"]');
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    element => (element.getAttribute('aria-label') ?? element.textContent) === label,
  )!;
/** The months whose run was compared with its preview. */
const monthsChecked = () => [
  ...new Set(
    useQueryMock.mock.calls
      .map(([options]) => options as MockedQueryOptions)
      .filter(({ query, pause }) => query === 'FinalizeWarningQuery' && !pause)
      .map(({ variables }) => variables.month),
  ),
];

async function expectFinalizes({
  onOpenChange,
  onFinalized,
}: ReturnType<typeof openFromCharge>): Promise<void> {
  await act(async () => button('Finalize November 2026').click());
  expect(finalizeMock).toHaveBeenCalledExactlyOnceWith({ month: '2026-11', chargeId: 'charge-1' });
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onFinalized).toHaveBeenCalledOnce();
}

beforeEach(() => {
  // The dialog opens on the month before this one.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 10) });
  useQueryMock.mockReset();
  finalizeMock.mockReset().mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Finalizing an approved run from its salary charge', () => {
  const OUT_OF_DATE = 'The run is out of date';
  const LEAVES_OUT_ONE = 'The year-to-date amounts leave out an earlier month';

  it.each<[when: string, Check, titles: string[]]>([
    [
      'an earlier month is missing',
      compared(UP_TO_DATE, { missingMonths: [earlierMonth('2026-10')] }),
      [LEAVES_OUT_ONE],
    ],
    [
      'several are',
      compared(UP_TO_DATE, { missingMonths: [earlierMonth('2026-08'), earlierMonth('2026-10')] }),
      ['The year-to-date amounts leave out 2 earlier months'],
    ],
    [
      'the amounts continue from a finalized payslip that leaves one out',
      compared(UP_TO_DATE, { incompletePayslips: [earlierMonth('2026-10')] }),
      [LEAVES_OUT_ONE],
    ],
    [
      'an earlier month was stored after the run was calculated',
      compared(payroll(45_000, 10)),
      [OUT_OF_DATE],
    ],
    ['the month’s gross is another one now', compared(payroll(44_000, 11)), [OUT_OF_DATE]],
    [
      'one month was stored since and another is still missing',
      compared(payroll(45_000, 9), { missingMonths: [earlierMonth('2026-08')] }),
      [OUT_OF_DATE, LEAVES_OUT_ONE],
    ],
  ])('warns when %s, and holds nothing back', async (_when, check, titles) => {
    answer(PayrollRunStatus.Approved, check);
    const callbacks = openFromCharge();

    expect([...warning()!.querySelectorAll('h5')].map(title => title.textContent)).toEqual(titles);
    expect(
      [...warning()!.querySelectorAll('a')].map(link => [
        link.textContent,
        link.getAttribute('href'),
      ]),
    ).toEqual([['Details on the payroll page of November 2026', '/payroll/2026-11']]);
    await expectFinalizes(callbacks);
  });

  it('says nothing when the run is up to date and leaves out no month', async () => {
    answer(PayrollRunStatus.Approved, compared(UP_TO_DATE));
    const callbacks = openFromCharge();

    expect(monthsChecked()).toEqual(['2026-11']);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    await expectFinalizes(callbacks);
  });

  it('says that it cannot tell when the preview fails, and holds nothing back', async () => {
    answer(PayrollRunStatus.Approved, { fetching: false, error: new Error('Refused') });
    const callbacks = openFromCharge();

    const alerts = [...document.querySelectorAll('[role="alert"]')];
    expect(alerts.map(alert => alert.textContent)).toEqual([
      'Could not load the payroll previewRefused',
    ]);
    // Said here, so not by a toast as well.
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'FinalizeWarningQuery', quiet: true }),
    );
    await expectFinalizes(callbacks);
  });

  it('says that it is still checking, without making the owner wait', async () => {
    answer(PayrollRunStatus.Approved, { fetching: true });
    const callbacks = openFromCharge();

    expect(dialogText()).toContain('Checking whether the run is up to date…');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    await expectFinalizes(callbacks);
  });

  it('checks the month that is picked', async () => {
    answer(
      PayrollRunStatus.Approved,
      compared(UP_TO_DATE, { missingMonths: [earlierMonth('2026-09')] }),
    );
    openFromCharge();

    await act(async () => button('Previous month').click());
    expect(monthsChecked()).toEqual(['2026-11', '2026-10']);
    expect(warning()?.querySelector('a')?.getAttribute('href')).toBe('/payroll/2026-10');
  });
});

describe('The finalize dialog', () => {
  const missing = compared(UP_TO_DATE, { missingMonths: [earlierMonth('2026-10')] });

  it.each([PayrollRunStatus.Draft, PayrollRunStatus.InReview, PayrollRunStatus.Finalized, null])(
    'does not check a run that cannot be finalized (%s)',
    status => {
      answer(status, missing);
      openFromCharge();

      expect(monthsChecked()).toEqual([]);
      expect(warning()).toBeNull();
      expect(button('Finalize November 2026').disabled).toBe(true);
    },
  );

  it('leaves the warning to the payroll page when it is opened there', () => {
    answer(PayrollRunStatus.Approved, missing);
    renderWithRouter(<FinalizeRunDialog open onOpenChange={vi.fn()} month="2026-11" />);

    expect(dialogText()).toContain('2 employees');
    expect(monthsChecked()).toEqual([]);
    expect(warning()).toBeNull();
  });
});
