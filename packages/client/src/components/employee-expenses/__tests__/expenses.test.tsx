// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmployeeExpenseStatus, NetSuiteExpenseTarget } from '../../../gql/schema-types.js';
import { clickOn, control, fillIn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { Expenses } from '../expenses/index.js';
import { BERLIN, expenseFixture, HOTEL_TYPE, TAXI_TYPE } from './fixtures.js';

const { queryMock, refresh, approve, sendBack, undo, markPaid, sendToNetSuite, setTaxCode, role } =
  vi.hoisted(() => ({
    queryMock: vi.fn(),
    refresh: vi.fn(async () => undefined),
    approve: vi.fn(async () => true),
    sendBack: vi.fn(async () => true),
    undo: vi.fn(async () => true),
    markPaid: vi.fn(async () => true),
    sendToNetSuite: vi.fn(async () => true),
    setTaxCode: vi.fn(async () => true),
    role: { isOwner: false },
  }));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-payroll-role.js', () => ({ usePayrollRole: () => role }));
vi.mock('../../../hooks/use-employee-expenses.js', () => ({
  useSaveEmployeeExpense: () => ({ fetching: false, saveEmployeeExpense: vi.fn() }),
  useApproveEmployeeExpenses: () => ({ fetching: false, approveEmployeeExpenses: approve }),
  useRejectEmployeeExpense: () => ({ fetching: false, rejectEmployeeExpense: sendBack }),
  useUndoEmployeeExpenseApproval: () => ({ fetching: false, undoEmployeeExpenseApproval: undo }),
  useMarkEmployeeExpensesPaid: () => ({ fetching: false, markEmployeeExpensesPaid: markPaid }),
}));
vi.mock('../../../hooks/use-netsuite-expenses.js', () => ({
  useSendExpensesToNetSuite: () => ({ fetching: false, sendExpensesToNetSuite: sendToNetSuite }),
  useSetExpenseTaxCode: () => ({ fetching: false, setExpenseTaxCode: setTaxCode }),
}));

const OPTIONS = {
  employeeExpenseTypes: [HOTEL_TYPE, TAXI_TYPE],
  expenseEmployees: [{ id: 'maya', name: 'Maya Example', trips: [BERLIN] }],
  netSuiteSettings: null as Record<string, unknown> | null,
};
const NET_SUITE = {
  id: 'settings',
  expenseTarget: NetSuiteExpenseTarget.JournalEntry,
  missing: [],
  subsidiaryId: '3',
  taxCodes: [
    { id: '71', name: 'Regular input', rate: 18, subsidiaryIds: ['3'], isInactive: false },
  ],
};

function show(
  employeeExpenses: ReturnType<typeof expenseFixture>[],
  options: Partial<typeof OPTIONS> = {},
  address = '/expenses?status=all',
): HTMLElement {
  queryMock.mockImplementation(({ query }: { query: string }) => [
    {
      data: query === 'ExpensesOptionsQuery' ? { ...OPTIONS, ...options } : { employeeExpenses },
      fetching: false,
    },
    refresh,
  ]);
  return renderWithRouter(<Expenses />, { initialEntries: [address] }).container;
}

const rowsOf = (container: ParentNode) => [
  ...container.querySelectorAll<HTMLElement>('[data-testid="expense-row"]'),
];
const cellsOf = (row: HTMLElement) => [...row.children].map(({ textContent }) => textContent);

async function select(container: ParentNode, ...indexes: number[]): Promise<void> {
  for (const index of indexes) {
    await act(async () => {
      rowsOf(container)[index]!.querySelector<HTMLElement>('[role="checkbox"]')!.click();
    });
  }
}

const waiting = expenseFixture({ id: 'waiting' });
const waitsForManager = expenseFixture({
  id: 'waits-for-manager',
  date: '2026-12-07',
  waitsForManager: true,
});
const approved = expenseFixture({
  id: 'approved',
  date: '2026-12-06',
  status: EmployeeExpenseStatus.Approved,
  businessTripId: BERLIN.businessTripId,
  businessTripName: BERLIN.name,
});

describe('the expenses of the employees', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    role.isOwner = false;
  });

  it('points a business that never used them to the settings', () => {
    const container = show([], { employeeExpenseTypes: [] });
    expect(control(container, 'Set up employee expenses')?.getAttribute('href')).toBe(
      '/expenses/settings',
    );
    expect(control(container, 'Add an expense')).toBeNull();
  });

  it('lists the newest first, with the trip each belongs to', () => {
    const container = show([approved, waiting, waitsForManager]);
    const rows = rowsOf(container);
    expect(rows.map(row => cellsOf(row)[2])).toEqual(['08/12/26', '07/12/26', '06/12/26']);
    expect(rows[0]!.textContent).toContain('Office');
    expect(rows[2]!.querySelector('a[href*="berlin"]')?.textContent).toBe(BERLIN.name);
    expect(container.textContent).toContain('3 expenses: ₪\u00A0177.00');
  });

  it('shows accounts and tax codes only to a business that works with NetSuite', () => {
    const booked = expenseFixture({
      id: 'booked',
      netSuiteBooking: {
        category: 'Taxi',
        accountNumber: '6100',
        accountName: 'Travel: Taxi',
        taxCode: 'Regular input',
      },
    });
    const head = (container: HTMLElement) => container.querySelector('thead')!.textContent;
    expect(head(show([booked]))).not.toContain('Account');

    const container = show([booked, waiting], { netSuiteSettings: NET_SUITE });
    expect(head(container)).toContain('Account');
    expect(rowsOf(container)[0]!.textContent).toContain('6100Travel: Taxi');
    expect(rowsOf(container)[0]!.textContent).toContain('Regular input');
    expect(rowsOf(container)[1]!.textContent).toContain('Not chosen');
  });

  it('offers for the selection what can be done with it, and does it with those only', async () => {
    const container = show([waiting, waitsForManager, approved]);
    expect(container.querySelector('[role="toolbar"]')).toBeNull();
    await select(container, 0, 1, 2);
    const bar = container.querySelector('[role="toolbar"]')!;
    // the accountant is not above the manager
    await clickOn(bar, 'Approve (1)');
    expect(approve).toHaveBeenCalledWith([waiting]);
    expect(refresh).toHaveBeenCalled();
    expect(control(bar, 'Send to NetSuite (1)')).toBeNull();
    // the selection is done with
    expect(container.querySelector('[role="toolbar"]')).toBeNull();
  });

  it('lets the owner approve before the manager did', async () => {
    role.isOwner = true;
    const container = show([waiting, waitsForManager]);
    await select(container, 0, 1);
    await clickOn(container.querySelector('[role="toolbar"]')!, 'Approve (2)');
    expect(approve).toHaveBeenCalledWith([waiting, waitsForManager]);
  });

  it.each([
    ['by the day of the last expense when no day is given', null],
    ['by the day that was given', '2026-12-31'],
  ])('sends what was approved to NetSuite, dated %s', async (_how, date) => {
    const container = show([waiting, approved], { netSuiteSettings: NET_SUITE });
    await select(container, 0, 1);
    await clickOn(container.querySelector('[role="toolbar"]')!, 'Send to NetSuite (1)');
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('1 expense: ₪\u00A059.00');
    await fillIn(dialog, '#document-date', date ?? '');
    expect(sendToNetSuite).toHaveBeenCalledWith({ expenseIds: ['approved'], date });
  });

  it('goes on to the next one that waits after a decision', async () => {
    const other = expenseFixture({ id: 'other', date: '2026-12-05', merchant: 'Other Taxi' });
    const container = show([waiting, approved, other]);
    await act(async () => rowsOf(container)[0]!.click());
    const details = () => document.body.querySelector('[role="dialog"]');
    expect(details()?.textContent).toContain('City Taxi');
    await clickOn(details()!, 'Approve');
    expect(approve).toHaveBeenCalledWith([waiting]);
    expect(details()?.textContent).toContain('Other Taxi');
  });

  it('reads the list again when an approval is refused, and keeps the selection', async () => {
    approve.mockResolvedValueOnce(false);
    const container = show([waiting]);
    await select(container, 0);
    await clickOn(container.querySelector('[role="toolbar"]')!, 'Approve (1)');
    expect(refresh).toHaveBeenCalled();
    expect(container.querySelector('[role="toolbar"]')).not.toBeNull();
  });
});
