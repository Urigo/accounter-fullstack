// @vitest-environment happy-dom

import type { ReactNode } from 'react';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Currency,
  EmployeeExpenseSource,
  NetSuiteDocumentPurpose,
  NetSuiteDocumentRecord,
  NetSuiteSkipReason,
  NetSuiteSyncState,
} from '../../../gql/schema-types.js';
import { clickOn, control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { NetSuiteDocuments } from '../netsuite-documents/index.js';

const { queryMock, refresh, resend, remove, refreshDocuments, importExpenses } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  refresh: vi.fn(),
  resend: vi.fn(async () => true),
  remove: vi.fn(async () => true),
  refreshDocuments: vi.fn(async () => true),
  importExpenses: vi.fn(),
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-workspace-features.js', () => ({
  useWorkspaceFeatures: () => ({ features: { netSuite: true }, loaded: true }),
}));
vi.mock('../../../hooks/use-netsuite-expenses.js', () => ({
  useRefreshNetSuiteDocuments: () => ({
    fetching: false,
    refreshNetSuiteDocuments: refreshDocuments,
  }),
  useResendNetSuiteDocument: () => ({ fetching: false, resendNetSuiteDocument: resend }),
  useRemoveNetSuiteDocument: () => ({ fetching: false, removeNetSuiteDocument: remove }),
  useImportNetSuiteExpenses: () => ({ fetching: false, importNetSuiteExpenses: importExpenses }),
}));

const ils = (raw: number) => ({ raw, currency: Currency.Ils, formatted: `₪ ${raw.toFixed(2)}` });

const sent = {
  id: 'sent',
  recordType: NetSuiteDocumentRecord.ExpenseReport as NetSuiteDocumentRecord,
  purpose: NetSuiteDocumentPurpose.Expenses as NetSuiteDocumentPurpose,
  source: EmployeeExpenseSource.Accounter as EmployeeExpenseSource,
  employeeId: 'maya',
  employeeName: 'Maya Example',
  businessTripId: 'berlin',
  businessTripName: 'MayaE061226',
  chargedCompanyName: null as string | null,
  number: 'EXP7',
  memo: 'MayaE061226',
  date: '2026-12-10',
  dueDate: '2027-01-09',
  total: ils(400),
  open: ils(250),
  syncState: NetSuiteSyncState.Synced as NetSuiteSyncState,
  error: null as string | null,
  warning: null as string | null,
  netSuiteStatus: 'Approved by Accounting' as string | null,
  paidAt: null as string | null,
  netSuiteUrl: 'https://example.app.netsuite.com/report' as string | null,
  expenses: [
    {
      id: 'hotel',
      date: '2026-12-10',
      type: { id: 'hotel-type', name: 'Hotel' },
      merchant: 'Hotel Spree',
      description: null,
      businessTripId: 'berlin',
      businessTripName: 'MayaE061226',
      amount: ils(400),
      netSuiteBooking: { accountNumber: '6200' },
    },
  ],
};
const failed = {
  ...sent,
  id: 'failed',
  number: null,
  netSuiteUrl: null,
  syncState: NetSuiteSyncState.Failed,
  netSuiteStatus: null,
  error: 'NetSuite refused the account',
};

function show(
  documents: Array<Omit<typeof sent, 'number'> & { number: string | null }>,
  toSend: Array<{ id: string; netSuiteDocument: { id: string } | null }> = [],
): HTMLElement {
  queryMock.mockReturnValue([
    { data: { netSuiteDocuments: documents, toSend, expenseEmployees: [] }, fetching: false },
    refresh,
  ]);
  return renderWithRouter(<NetSuiteDocuments />, { initialEntries: ['/netsuite'] }).container;
}

const dialog = () => document.body.querySelector('[role="dialog"], [role="alertdialog"]')!;
const labelled = (container: ParentNode, label: string) =>
  container.querySelector<HTMLElement>(`[aria-label="${label}"]`);

describe('the records that NetSuite and Accounter share', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says how many approved expenses did not go yet', () => {
    const container = show(
      [],
      [
        { id: 'a', netSuiteDocument: null },
        { id: 'b', netSuiteDocument: { id: 'sent' } },
      ],
    );
    expect(container.textContent).toContain('1 approved expense did not go to NetSuite yet.');
    expect(control(container, 'Choose what to send')?.getAttribute('href')).toBe(
      '/expenses?status=approved',
    );
    expect(container.textContent).toContain('Nothing is waiting to be paid');
  });

  it('shows what is still owed, and the expenses in the record', async () => {
    const container = show([sent]);
    expect(container.textContent).toContain('Approved by Accounting');
    expect(container.textContent).toContain('₪ 250.00');
    expect(container.textContent).not.toContain('Hotel Spree');
    await act(async () => labelled(container, 'Show the expenses of Maya Example')!.click());
    expect(container.textContent).toContain('Hotel Spree');
    expect(container.textContent).toContain('6200');
    // what NetSuite has is not removed here
    expect(labelled(container, 'Remove the record of Maya Example')).toBeNull();
  });

  it('says what to look at in a record that NetSuite has', () => {
    const warning = 'This record has 3 receipts with VAT, but NetSuite counts 1';
    const container = show([{ ...sent, warning }]);
    expect(container.textContent).toContain(warning);
    expect(container.textContent).not.toContain('NetSuite did not take');
  });

  it('says why NetSuite refused one, and sends it again', async () => {
    const container = show([failed]);
    expect(container.textContent).toContain('NetSuite did not take 1 record');
    expect(container.textContent).toContain('NetSuite refused the account');
    await clickOn(container, 'Send again');
    expect(resend).toHaveBeenCalledWith('failed');
    expect(refresh).toHaveBeenCalled();
  });

  it('reads the list again also when it could not be sent, since it may be gone', async () => {
    resend.mockResolvedValueOnce(false);
    await clickOn(show([failed]), 'Send again');
    expect(refresh).toHaveBeenCalled();
  });

  it('sends nothing again that was paid, or that was entered in NetSuite', () => {
    expect(control(show([{ ...sent, paidAt: '2026-12-20' }]), 'Send again')).toBeNull();
    const entered = show([{ ...sent, source: EmployeeExpenseSource.Netsuite }]);
    expect(control(entered, 'Send again')).toBeNull();
    expect(entered.textContent).toContain('Entered in NetSuite');
  });

  it('removes a record only after it says what happens to its expenses', async () => {
    const container = show([failed]);
    await act(async () => labelled(container, 'Remove the record of Maya Example')!.click());
    expect(dialog().textContent).toContain('Its expenses stay approved here');
    expect(remove).not.toHaveBeenCalled();
    await clickOn(dialog(), 'Remove');
    expect(remove).toHaveBeenCalledWith('failed');
  });

  it('names the company that a trip was charged to', async () => {
    const charged = {
      ...sent,
      id: 'charged',
      recordType: NetSuiteDocumentRecord.IntercompanyEntry,
      purpose: NetSuiteDocumentPurpose.Recharge,
      chargedCompanyName: 'Example Labs US',
      expenses: [],
    };
    expect(show([charged]).textContent).toContain('Charged to Example Labs US');
    const container = show([{ ...charged, syncState: NetSuiteSyncState.Failed }]);
    await act(async () => labelled(container, 'Remove the record of Maya Example')!.click());
    expect(dialog().textContent).toContain('can be charged to a company again');
  });

  it('says what came from NetSuite, and what was left out and why', async () => {
    importExpenses.mockResolvedValue({
      businessTripsCreated: 1,
      employeesCreated: 0,
      expensesCreated: 3,
      companyCostsCreated: 2,
      skippedLines: [
        {
          id: '9001:4',
          documentNumber: 'EXP9',
          line: 4,
          reason: NetSuiteSkipReason.NotApproved,
          detail: null,
        },
      ],
    });
    const container = show([sent]);
    await clickOn(container, 'Bring expenses from NetSuite');
    await act(async () => dialog().querySelector('form')!.requestSubmit());
    expect(importExpenses).toHaveBeenCalledWith({
      fromDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      toDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(dialog().textContent).toContain('New expenses of employees3');
    expect(dialog().textContent).toContain('1 line was left out.');
    expect(dialog().textContent).toContain('EXP94Accounting did not approve the report yet');
    expect(refresh).toHaveBeenCalled();
  });
});
