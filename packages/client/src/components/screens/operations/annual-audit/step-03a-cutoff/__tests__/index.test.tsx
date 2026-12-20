import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AnnualAuditAccrualAccount,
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
    id: `owner:2025:${kind}`,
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
        id: `owner:2025:${kind}:charge-x`,
        chargeId: 'charge-x',
        charge: { id: 'charge-x', userDescription: 'Example hosting' },
        closingAmount: amount(closing),
        priorAmount: amount(prior),
      },
    ],
  };
}

const BILL = {
  id: 'owner:2025:charge-1',
  chargeId: 'charge-1',
  documentType: DocumentType.Invoice,
  documentDate: '2026-01-10',
  direction: AnnualAuditCutoffBillDirection.Expense,
  counterparty: { id: 'supplier-a', name: 'Supplier A' },
  totalAmount: amount(1180),
  netAmount: amount(1000),
  description: 'Hosting',
  servicePeriodHint: 'billing period December 1 to December 31',
  spreadYears: [],
  accrued: false,
  dismissal: null,
};

function render(status: AnnualAuditStepStatus = AnnualAuditStepStatus.Pending) {
  const refetch = vi.fn();
  useQueryMock.mockReturnValue([
    {
      data: {
        annualAuditCutoff: {
          id: 'owner:2025',
          monthsAfterYearEnd: 2,
          windowEnd: '2026-02-28',
          status,
          accounts: [
            account(AnnualAuditAccrualAccount.ExpensesToPay, 100_000, 20_000, true),
            account(AnnualAuditAccrualAccount.ExpensesInAdvance, 0, 0),
            account(AnnualAuditAccrualAccount.IncomeToCollect, 0, 0),
            account(AnnualAuditAccrualAccount.IncomeInAdvance, 0, 0),
          ],
          bills: [BILL],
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
        year={2025}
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
    expect(text).toContain('billing period December 1 to December 31');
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

  it('proposes the spread, and changes nothing until the user confirms', async () => {
    updateChargeMock.mockResolvedValue({ id: 'charge-1' });
    regenerateMock.mockResolvedValue([]);
    const { refetch } = render();

    act(() => buttonWithText('Accrue in 2025')!.click());
    expect(document.body.textContent).toContain('expenses to pay');
    expect(updateChargeMock).not.toHaveBeenCalled();

    await act(async () => buttonWithText('Confirm and regenerate ledger')!.click());
    expect(updateChargeMock).toHaveBeenCalledWith({
      chargeId: 'charge-1',
      fields: { yearsOfRelevance: [{ year: '2025-12-31' }] },
    });
    expect(regenerateMock).toHaveBeenCalledWith(['charge-1']);
    expect(refetch).toHaveBeenCalled();
  });

  it('does not regenerate the ledger when the charge update fails', async () => {
    updateChargeMock.mockResolvedValue(undefined);
    render();
    act(() => buttonWithText('Accrue in 2025')!.click());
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
        year: 2025,
        kind: AnnualAuditCutoffReviewKind.Bill,
        key: 'charge-1',
        note: 'A service of next year',
        clear: false,
      },
    });
  });
});
