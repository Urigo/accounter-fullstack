import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AnnualAuditAccrualAccount,
  AnnualAuditCutoffBillClass,
  AnnualAuditCutoffBillDirection,
  AnnualAuditCutoffReviewKind,
  AnnualAuditStepStatus,
  DocumentType,
} from '../../../../../../gql/graphql.js';
import type { StepStatus } from '../../step-base.js';
import { Step03aCutoff } from '../index.js';

const { useQueryMock, updateChargeMock, regenerateMock, setCutoffReviewMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  updateChargeMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  regenerateMock: vi.fn<(chargeIds: string[]) => Promise<unknown>>(),
  setCutoffReviewMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));
vi.mock('@/hooks/use-update-charge.js', () => ({
  useUpdateCharge: () => ({ fetching: false, updateCharge: updateChargeMock }),
}));
vi.mock('@/hooks/use-regenerate-ledger-records.js', () => ({
  useRegenerateLedgerRecords: () => ({ fetching: false, regenerateLedgerRecords: regenerateMock }),
}));
vi.mock('@/hooks/use-set-annual-audit-cutoff-settings.js', () => ({
  useSetAnnualAuditCutoffSettings: () => ({ fetching: false, setCutoffSettings: vi.fn() }),
}));
vi.mock('@/hooks/use-set-annual-audit-cutoff-review.js', () => ({
  useSetAnnualAuditCutoffReview: () => ({ fetching: false, setCutoffReview: setCutoffReviewMock }),
}));
vi.mock('../../approval-control.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../approval-control.js')>()),
  ApprovalControl: () => null,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = '';
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

const amount = (raw: number) => ({ raw, formatted: `₪ ${raw.toLocaleString('en-US')}` });

function account(
  kind: AnnualAuditAccrualAccount,
  prior: number,
  closing: number,
  flagged = false,
) {
  return {
    id: `owner:2030:${kind}`,
    account: kind,
    taxCategory: { id: `tc-${kind}`, name: `Category ${kind}` },
    closingBalance: amount(closing),
    priorBalance: amount(prior),
    change: amount(closing - prior),
    changeRatio: prior ? Math.abs(closing - prior) / Math.abs(prior) : null,
    flagged,
    acknowledgement: null,
    charges: [
      {
        id: `owner:2030:${kind}:charge-x`,
        chargeId: 'charge-x',
        charge: { id: 'charge-x', userDescription: 'Example hosting' },
        closingAmount: amount(closing),
        priorAmount: amount(prior),
      },
    ],
  };
}

function bill(overrides: Record<string, unknown> = {}) {
  return {
    id: 'owner:2030:charge-1',
    chargeId: 'charge-1',
    documentType: DocumentType.Invoice,
    documentDate: '2031-01-01',
    direction: AnnualAuditCutoffBillDirection.Expense,
    counterparty: { id: 'supplier-a', name: 'Supplier A' },
    totalAmount: amount(11_800),
    netAmount: amount(10_000),
    description: 'Cloud usage',
    documents: [
      {
        documentId: 'doc-1',
        documentDate: '2031-01-01',
        netAmount: amount(10_000),
        servicePeriodHint: 'billing period December 1 - December 31',
        periodState: 'SINGLE',
        periods: [{ start: '2030-12-01', end: '2030-12-31', text: 'period', label: 'OTHER', closingYearDays: 1, periodDays: 1 }],
        ambiguousPeriods: [],
      unreadablePeriods: [],
        closingYearShare: amount(10_000),
        calculation: 'the whole period 2030-12-01 to 2030-12-31 falls in the year: ₪ 10,000',
      },
    ],
    billClass: AnnualAuditCutoffBillClass.ClosingYear,
    spreadYears: [],
    accrued: false,
    proposal: {
      closingYearShare: amount(10_000),
      localShare: amount(10_000),
      wholeCharge: true,
      needsAmount: false,
      choices: [],
      refusal: null,
    },
    belowMateriality: false,
    blocking: true,
    dismissal: null,
    ...overrides,
  };
}

const CROSSING = bill({
  id: 'owner:2030:charge-2',
  chargeId: 'charge-2',
  counterparty: { id: 'supplier-b', name: 'Supplier B' },
  documents: [
    {
      documentId: 'doc-2',
      documentDate: '2031-01-10',
      netAmount: amount(31_000),
      servicePeriodHint: 'Dec 18 - Jan 17',
      periodState: 'SINGLE',
      periods: [{ start: '2030-12-18', end: '2031-01-17', text: 'period', label: 'OTHER', closingYearDays: 14, periodDays: 31 }],
      ambiguousPeriods: [],
      unreadablePeriods: [],
      closingYearShare: amount(14_000),
      calculation: '14/31 days of 2030-12-18 to 2031-01-17 × ₪ 31,000 = ₪ 14,000',
    },
  ],
  proposal: {
    closingYearShare: amount(14_000),
    localShare: amount(14_000),
    wholeCharge: false,
    needsAmount: false,
    choices: [],
    refusal: null,
  },
});

const MINOR = bill({
  id: 'owner:2030:charge-3',
  chargeId: 'charge-3',
  counterparty: { id: 'supplier-c', name: 'Supplier C' },
  documents: [
    {
      documentId: 'doc-3',
      documentDate: '2031-01-20',
      netAmount: amount(1000),
      servicePeriodHint: null,
      periodState: 'NONE',
      periods: [],
      ambiguousPeriods: [],
      unreadablePeriods: [],
      closingYearShare: null,
      calculation: null,
    },
  ],
  billClass: AnnualAuditCutoffBillClass.NoPeriod,
  proposal: null,
  belowMateriality: true,
  blocking: false,
});

function render(
  status: AnnualAuditStepStatus = AnnualAuditStepStatus.Pending,
  bills: unknown[] = [bill()],
  extra: Record<string, unknown> = {},
) {
  const refetch = vi.fn();
  useQueryMock.mockReturnValue([
    {
      data: {
        annualAuditCutoff: {
          id: 'owner:2030',
          settings: {
            id: 'owner',
            swingRatio: 0.5,
            swingMinimumAmount: 10_000,
            monthsAfterYearEnd: 2,
            materialityAmount: 5000,
          },
          windowEnd: '2031-02-28',
          ledgerLock: null,
          closingYearLocked: false,
          ...extra,
          status,
          accounts: [
            account(AnnualAuditAccrualAccount.ExpensesToPay, 100_000, 20_000, true),
            account(AnnualAuditAccrualAccount.ExpensesInAdvance, 0, 0),
            account(AnnualAuditAccrualAccount.IncomeToCollect, 0, 0),
            account(AnnualAuditAccrualAccount.IncomeInAdvance, 0, 0),
          ],
          bills,
        },
      },
      fetching: false,
      error: undefined,
    },
    refetch,
  ]);
  const statuses: StepStatus[] = [];
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <Step03aCutoff
        id="3a"
        title="Cut-off and Accruals"
        year={2030}
        adminBusinessId="owner"
        manualData={undefined}
        onStatusChange={(_, value) => statuses.push(value)}
      />,
    ),
  );
  const toggle = container.querySelector('button')!;
  act(() => toggle.click());
  return { statuses, refetch };
}

const buttonWithText = (text: string) =>
  [...document.querySelectorAll('button')].find(button => button.textContent?.trim() === text);

describe('Step03aCutoff', () => {
  it('reports the status the server derives', () => {
    expect(render(AnnualAuditStepStatus.InProgress).statuses.at(-1)).toBe('in-progress');
  });

  it('shows the accounts year on year and the bill with its service period', () => {
    render();
    const text = document.body.textContent ?? '';
    expect(text).toContain('Expenses to pay (accrued expenses)');
    expect(text).toContain('₪ 100,000');
    expect(text).toContain('₪ 20,000');
    expect(text).toContain('80%');
    expect(text).toContain('Supplier A');
    expect(text).toContain('billing period December 1 - December 31');
    expect(text).toContain('Likely belongs to 2030');
    expect(buttonWithText('Acknowledge')).toBeDefined();
  });

  it('drills down into the charges behind a balance', () => {
    render();
    expect(document.body.textContent).not.toContain('Example hosting');
    const drill = document.querySelector(
      'button[aria-label^="Show the charges behind Expenses to pay"]',
    ) as HTMLButtonElement;
    act(() => drill.click());
    expect(document.body.textContent).toContain('Example hosting');
  });

  it('proposes the whole charge, and changes nothing until the user confirms', async () => {
    updateChargeMock.mockResolvedValue({ id: 'charge-1' });
    regenerateMock.mockResolvedValue([]);
    const { refetch } = render();

    act(() => buttonWithText('Accrue in 2030')!.click());
    expect(document.body.textContent).toContain('expenses to pay');
    expect(updateChargeMock).not.toHaveBeenCalled();

    await act(async () => buttonWithText('Confirm and regenerate ledger')!.click());
    expect(updateChargeMock).toHaveBeenCalledWith({
      chargeId: 'charge-1',
      fields: { yearsOfRelevance: [{ year: '2030-12-31' }] },
    });
    expect(regenerateMock).toHaveBeenCalledWith(['charge-1']);
    expect(refetch).toHaveBeenCalled();
  });

  it('does not regenerate the ledger when the charge update fails', async () => {
    updateChargeMock.mockResolvedValue(undefined);
    render();
    act(() => buttonWithText('Accrue in 2030')!.click());
    await act(async () => buttonWithText('Confirm and regenerate ledger')!.click());
    expect(regenerateMock).not.toHaveBeenCalled();
  });

  it('dismisses a bill with a note', async () => {
    setCutoffReviewMock.mockResolvedValue({ id: 'row' });
    render();
    act(() => buttonWithText('Dismiss')!.click());
    const confirm = () =>
      [...document.querySelectorAll('[role="dialog"] button')].find(
        button => button.textContent?.trim() === 'Dismiss',
      ) as HTMLButtonElement;
    // no note, no save
    expect(confirm().disabled).toBe(true);

    const textarea = document.querySelector('#cutoff-review-note') as HTMLTextAreaElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(textarea, 'A service of next year');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => confirm().click());
    expect(setCutoffReviewMock).toHaveBeenCalledWith({
      input: {
        ownerId: 'owner',
        year: 2030,
        kind: AnnualAuditCutoffReviewKind.Bill,
        key: 'charge-1',
        note: 'A service of next year',
        clear: false,
      },
    });
  });
  it('proposes the share of a period that crosses year end, by days', async () => {
    updateChargeMock.mockResolvedValue({ id: 'charge-2' });
    regenerateMock.mockResolvedValue([]);
    render(AnnualAuditStepStatus.Pending, [CROSSING]);

    act(() => buttonWithText('Accrue in 2030')!.click());
    expect(document.body.textContent).toContain('14/31 days of 2030-12-18 to 2031-01-17');
    await act(async () => buttonWithText('Confirm and regenerate ledger')!.click());
    expect(updateChargeMock).toHaveBeenCalledWith({
      chargeId: 'charge-2',
      fields: { yearsOfRelevance: [{ year: '2030-12-31', amount: 14_000 }] },
    });
  });

  it('shows a refusal instead of the confirm button', () => {
    render(AnnualAuditStepStatus.Pending, [
      bill({
        proposal: {
          closingYearShare: amount(8000),
          localShare: amount(8000),
          wholeCharge: false,
          needsAmount: false,
          choices: [],
          refusal: 'The ledger cannot split a charge of several documents across years.',
        },
      }),
    ]);
    act(() => buttonWithText('Accrue in 2030')!.click());
    expect(document.body.textContent).toContain('cannot split');
    expect(buttonWithText('Confirm and regenerate ledger')).toBeUndefined();
  });

  it('refuses a bill with no period in a locked year', () => {
    render(
      AnnualAuditStepStatus.Pending,
      [bill({ billClass: AnnualAuditCutoffBillClass.NoPeriod, proposal: null })],
      { ledgerLock: '2030-12-31', closingYearLocked: true },
    );
    expect(document.body.textContent).toContain('The ledger is locked through 2030');
    act(() => buttonWithText('Accrue in 2030')!.click());
    expect(document.body.textContent).toContain('prior-period correction');
    expect(buttonWithText('Confirm and regenerate ledger')).toBeUndefined();
  });

  it('dismisses the minor bills with one note', async () => {
    setCutoffReviewMock.mockResolvedValue({ id: 'row' });
    render(AnnualAuditStepStatus.Pending, [MINOR]);
    expect(document.body.textContent).toContain('Below materiality');
    act(() => buttonWithText('Dismiss 1 minor bills with one note')!.click());
    const textarea = document.querySelector('#cutoff-review-note') as HTMLTextAreaElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(textarea, 'Small items');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => buttonWithText('Dismiss all')!.click());
    expect(setCutoffReviewMock).toHaveBeenCalledWith({
      input: {
        ownerId: 'owner',
        year: 2030,
        kind: AnnualAuditCutoffReviewKind.MinorBills,
        key: null,
        note: 'Small items',
        clear: false,
      },
    });
  });
  it('asks for a pick between the two readings of an ambiguous date range', async () => {
    updateChargeMock.mockResolvedValue({ id: 'charge-4' });
    regenerateMock.mockResolvedValue([]);
    render(AnnualAuditStepStatus.Pending, [
      bill({
        id: 'owner:2030:charge-4',
        chargeId: 'charge-4',
        netAmount: amount(33_000),
        billClass: AnnualAuditCutoffBillClass.AmbiguousPeriod,
        proposal: {
          closingYearShare: null,
          localShare: null,
          wholeCharge: false,
          needsAmount: false,
          choices: [
            {
              period: { start: '2030-01-12', end: '2031-02-01', order: 'DAY_FIRST' },
              closingYearShare: amount(30_000),
              calculation: 'day-first calculation',
            },
            {
              period: { start: '2030-12-01', end: '2031-01-02', order: 'MONTH_FIRST' },
              closingYearShare: amount(31_000),
              calculation: 'month-first calculation',
            },
          ],
          refusal: null,
        },
      }),
    ]);
    expect(document.body.textContent).toContain('Pick the reading');
    act(() => buttonWithText('Accrue in 2030')!.click());
    const confirm = buttonWithText('Confirm and regenerate ledger') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const [, monthFirst] = [...document.querySelectorAll('input[type="radio"]')] as HTMLInputElement[];
    act(() => monthFirst.click());
    await act(async () => buttonWithText('Confirm and regenerate ledger')!.click());
    expect(updateChargeMock).toHaveBeenCalledWith({
      chargeId: 'charge-4',
      fields: { yearsOfRelevance: [{ year: '2030-12-31', amount: 31_000 }] },
    });
  });

  it('needs the amount typed for a bill with several periods', () => {
    render(AnnualAuditStepStatus.Pending, [
      bill({
        proposal: {
          closingYearShare: null,
          localShare: null,
          wholeCharge: false,
          needsAmount: true,
          choices: [],
          refusal: null,
        },
      }),
    ]);
    expect(document.body.textContent).toContain('Several periods: confirm the 2030 amount');
    act(() => buttonWithText('Accrue in 2030')!.click());
    expect((buttonWithText('Confirm and regenerate ledger') as HTMLButtonElement).disabled).toBe(true);
  });
});
