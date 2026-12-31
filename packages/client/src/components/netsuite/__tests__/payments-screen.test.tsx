// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NetSuitePayableProblem,
  NetSuitePayableType,
  NetSuitePaymentBatchStatus,
  NetSuitePaymentMethod,
} from '../../../gql/schema-types.js';
import { UserContext, type WorkspaceFeatures } from '../../../providers/user-context.js';
import { clickOn, control, fillIn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { NetSuitePayments } from '../netsuite-payments/index.js';

const { queryMock, refresh, create, makeFile, post, cancel, download } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  refresh: vi.fn(),
  create: vi.fn(async () => true),
  makeFile: vi.fn(),
  post: vi.fn(async () => true),
  cancel: vi.fn(async () => true),
  download: vi.fn(),
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../helpers/payroll.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  downloadEncodedFile: download,
}));
vi.mock('../../../hooks/use-netsuite-payments.js', () => ({
  useCreateNetSuitePaymentBatch: () => ({ fetching: false, createNetSuitePaymentBatch: create }),
  useCreateNetSuitePaymentFile: () => ({ fetching: false, createNetSuitePaymentFile: makeFile }),
  usePostNetSuitePaymentBatch: () => ({ fetching: false, postNetSuitePaymentBatch: post }),
  useCancelNetSuitePaymentBatch: () => ({ fetching: false, cancelNetSuitePaymentBatch: cancel }),
}));

const bill = {
  id: '9001:1',
  type: NetSuitePayableType.Bill,
  number: 'INV-1',
  date: '2026-12-01',
  dueDate: '2026-12-15',
  entityId: '700',
  entityName: 'Example Supplies',
  legalName: null,
  isEmployee: false,
  bankAccount: '11/001/123456',
  payableAccountNumber: '2000',
  currency: 'ILS',
  total: 1000,
  open: 1000,
  unusedCredit: 0,
  memo: null,
  paymentMethod: null,
  withholding: { rate: 20, certificateUntil: null as string | null, group: 'WHT20' as string | null },
  batchName: null,
  problems: [] as NetSuitePayableProblem[],
  netSuiteUrl: 'https://example.app.netsuite.com/bill',
};
const report = {
  ...bill,
  id: '9002:1',
  type: NetSuitePayableType.ExpenseReport,
  number: 'EXP7',
  entityId: '501',
  entityName: 'Maya Example',
  isEmployee: true,
  open: 250,
  total: 400,
  withholding: { rate: 0, certificateUntil: null, group: null },
};
const noBank = {
  ...bill,
  id: '9003:1',
  number: 'INV-2',
  entityName: 'Example Printing',
  bankAccount: null,
  open: 90,
  total: 90,
  withholding: { rate: 0, certificateUntil: null, group: null },
  problems: [NetSuitePayableProblem.NoBankAccount],
};
const taken = {
  ...bill,
  id: '9004:1',
  number: 'INV-3',
  entityName: 'Example Cleaning',
  batchName: 'masav-2026-12-10',
  problems: [NetSuitePayableProblem.InAnotherBatch],
};
const SETTINGS = {
  id: 'settings',
  subsidiaryId: '3',
  paymentAccountId: '110',
  masavInstitutionCode: '12345678',
  masavSenderCode: '12345',
  accounts: [
    {
      id: '110',
      number: '1000',
      name: 'Bank account',
      type: 'Bank',
      subsidiaryIds: ['3'],
      isInactive: false,
    },
  ],
};
const batch = {
  id: 'batch',
  name: 'masav-2026-12-10',
  paymentDate: '2026-12-10',
  method: NetSuitePaymentMethod.Masav,
  status: NetSuitePaymentBatchStatus.Draft as NetSuitePaymentBatchStatus,
  paymentAccountId: '110',
  fileCreatedAt: null,
  postedAt: null,
  totals: [{ id: 'batch:ILS', currency: 'ILS', amount: 800, withheld: 200 }],
  items: [
    {
      id: 'item',
      type: NetSuitePayableType.Bill,
      number: 'INV-3',
      dueDate: '2026-12-15',
      entityName: 'Example Cleaning',
      legalName: null,
      bankAccount: '11/001/123456',
      currency: 'ILS',
      open: 1000,
      withholdingRate: 20,
      withheld: 200,
      amount: 800,
      memo: null,
      netSuiteUrl: 'https://example.app.netsuite.com/bill',
      paymentUrl: null as string | null,
      error: null as string | null,
    },
  ],
};

const CONNECTED: WorkspaceFeatures = {
  employeeExpenses: true,
  netSuite: true,
  myExpenses: false,
  myPayroll: false,
};

function show(
  address: string,
  { batches = [], payables = [bill, report, noBank, taken], features = CONNECTED }: {
    batches?: Array<typeof batch>;
    payables?: readonly object[];
    features?: WorkspaceFeatures | null;
  } = {},
): HTMLElement {
  queryMock.mockImplementation(({ query }: { query: string }) => [
    {
      data:
        query === 'NetsuitePaymentsQuery'
          ? { netSuiteOpenPayables: payables }
          : { netSuitePaymentBatches: batches, netSuiteSettings: SETTINGS },
      fetching: false,
    },
    refresh,
  ]);
  return renderWithRouter(
    <UserContext.Provider value={{ userContext: null, setUserContext: () => undefined, features }}>
      <NetSuitePayments />
    </UserContext.Provider>,
    { initialEntries: [address] },
  ).container;
}

const choose = (container: ParentNode, label: string) =>
  act(async () =>
    container.querySelector<HTMLElement>(`[role="checkbox"][aria-label="${label}"]`)!.click(),
  );
const dialog = () => document.body.querySelector('[role="dialog"], [role="alertdialog"]')!;

describe('paying what is open in NetSuite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says how to connect NetSuite to a business that did not', () => {
    const container = show('/netsuite/payments', { features: { ...CONNECTED, netSuite: false } });
    expect(container.textContent).toContain('NetSuite is not connected');
    expect(container.querySelector('table')).toBeNull();
  });

  it('does not say so when the server could not tell', () => {
    const container = show('/netsuite/payments', { features: null });
    expect(container.textContent).not.toContain('NetSuite is not connected');
    expect(container.textContent).toContain('Example Supplies');
  });

  it('lets nobody pay twice what another batch has', () => {
    const container = show('/netsuite/payments');
    const box = container.querySelector<HTMLButtonElement>(
      '[aria-label="Pay Example Cleaning, INV-3"]',
    )!;
    expect(box.disabled).toBe(true);
    expect(container.textContent).toContain('Already in masav-2026-12-10');
  });

  it('makes a batch of what was chosen, less the tax and without what the bank cannot pay', async () => {
    const container = show('/netsuite/payments');
    await choose(container, 'Choose all');
    // 1,000 less 20%, 250 and 90: what is in another batch is not chosen
    expect(container.textContent).toContain('3 chosen');
    expect(container.textContent).toContain('₪\u00A01,140.00');
    await clickOn(container, 'Make a payment batch');

    expect(dialog().textContent).toContain('2 chosen, ₪\u00A01,050.00');
    expect(dialog().textContent).toContain('left out: Example Printing');
    await fillIn(dialog(), '#batch-date', '2031-01-05');
    expect(create).toHaveBeenCalledWith({
      name: 'masav-2031-01-05',
      paymentDate: '2031-01-05',
      method: NetSuitePaymentMethod.Masav,
      paymentAccountId: '110',
      items: [
        { payableId: '9001:1', amount: 1000, withholdingRate: 20 },
        { payableId: '9002:1', amount: 250, withholdingRate: 0 },
      ],
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('asks what to withhold on the payment date, and says what it goes by', () => {
    const until = (certificateUntil: string) => ({ rate: 5, certificateUntil, group: null });
    const container = show('/netsuite/payments?due=2026-12-31&pay=2027-01-05', {
      payables: [
        bill,
        { ...bill, id: '1:1', withholding: until('2027-03-31') },
        { ...bill, id: '2:1', withholding: until('2026-03-31') },
      ],
    });
    expect(queryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { dueBy: '2026-12-31', payOn: '2027-01-05' } }),
    );
    expect(container.textContent).toContain('Group WHT20');
    expect(container.textContent).toContain('Certificate until 31/03/27');
    expect(container.textContent).toContain('Certificate ended 31/03/26');
  });

  it('says once that it cannot see certificates, and still lets them be paid', async () => {
    const unseen = { ...bill, problems: [NetSuitePayableProblem.CertificateUnreadable] };
    const container = show('/netsuite/payments', {
      payables: [unseen, { ...unseen, id: '1:1', number: 'INV-9' }],
    });
    expect(container.textContent!.match(/cannot see the withholding certificates/g)).toHaveLength(1);
    expect(container.textContent).toContain('Israeli WHT Certificates');
    await choose(container, 'Choose all');
    await clickOn(container, 'Make a payment batch');
    expect(dialog().textContent).toContain('2 chosen');
    expect(dialog().textContent).not.toContain('left out');
  });

  it('does not send money again that an employee already got back', async () => {
    const paidBack = { ...report, problems: [NetSuitePayableProblem.AlreadyPaid] };
    const container = show('/netsuite/payments', { payables: [bill, paidBack] });
    expect(container.textContent).toContain('Already paid back');
    await choose(container, 'Choose all');
    expect(container.textContent).toContain('1 chosen');

    // chosen on purpose, it is only told to NetSuite
    await choose(container, 'Choose all');
    await choose(container, 'Pay Maya Example, EXP7');
    await clickOn(container, 'Make a payment batch');
    expect(dialog().textContent).toContain('do not transfer it again');
    expect(dialog().textContent).toContain('NetSuite about it: Maya Example');
    await clickOn(dialog(), 'Make the batch');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ method: NetSuitePaymentMethod.Other }),
    );
  });

  it('warns of what a vendor owes back, before it is paid in full', async () => {
    const container = show('/netsuite/payments', {
      payables: [report, { ...bill, unusedCredit: 70 }],
    });
    expect(container.textContent).toContain('Unused credit: ₪ 70.00');
    await choose(container, 'Pay Maya Example, EXP7');
    await clickOn(container, 'Make a payment batch');
    expect(dialog().textContent).not.toContain('credits or advances');
    await clickOn(dialog(), 'Cancel');

    await choose(container, 'Choose all');
    await clickOn(container, 'Make a payment batch');
    expect(dialog().textContent).toContain('Set them off there first, or pay less: Example Supplies');
  });

  it('makes no batch while a part is more than what is owed', async () => {
    const container = show('/netsuite/payments');
    await choose(container, 'Pay Maya Example, EXP7');
    const part = container.querySelector<HTMLInputElement>(
      '[aria-label="How much of what is owed to Maya Example to pay off"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(part, '251');
      part.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.textContent).toContain('Above 0, and at most what is still owed');
    expect(control(container, 'Make a payment batch')).toHaveProperty('disabled', true);
  });
});

describe('a payment batch', () => {
  beforeEach(() => vi.clearAllMocks());

  it('gives its bank file, and says what to check in it', async () => {
    const file = { fileName: 'masav.txt', warnings: ['Check this'] };
    makeFile.mockResolvedValue(file);
    const container = show('/netsuite/payments?show=batches', { batches: [batch] });
    expect(container.textContent).toContain('₪\u00A0200.00 withheld');
    await clickOn(container, 'Make the bank file');
    expect(download).toHaveBeenCalledWith(file);
    expect(dialog().textContent).toContain('Check this');
  });

  it('is told to NetSuite only after somebody says that the bank paid it', async () => {
    const container = show('/netsuite/payments?show=batches', { batches: [batch] });
    await clickOn(container, 'It was paid');
    expect(post).not.toHaveBeenCalled();
    await clickOn(dialog(), 'Yes, tell NetSuite');
    expect(post).toHaveBeenCalledWith('batch');
  });

  it('gives up only the rest once NetSuite has a part of it', async () => {
    const [item] = batch.items;
    const container = show('/netsuite/payments?show=batches', {
      batches: [
        {
          ...batch,
          items: [
            { ...item!, paymentUrl: 'https://example.app.netsuite.com/payment' },
            { ...item!, id: 'refused', error: 'NetSuite refused it' },
          ],
        },
      ],
    });
    expect(control(container, 'Cancel the batch')).toBeNull();
    expect(control(container, 'Send the rest to NetSuite')).not.toBeNull();
    expect(container.textContent).toContain('NetSuite refused it');
    await clickOn(container, 'Give up the rest');
    expect(dialog().textContent).toContain('NetSuite keeps the payments it has.');
    expect(cancel).not.toHaveBeenCalled();
    await clickOn(dialog(), 'Give up the rest');
    expect(cancel).toHaveBeenCalledWith('batch');
  });

  it('does not pass for paid once a part of it was given up', () => {
    const [item] = batch.items;
    const paid = { ...item!, paymentUrl: 'https://example.app.netsuite.com/payment' };
    const posted = { ...batch, status: NetSuitePaymentBatchStatus.Posted };
    const container = show('/netsuite/payments?show=batches', {
      batches: [
        { ...posted, id: 'whole', items: [paid] },
        {
          ...posted,
          id: 'part',
          items: [paid, { ...item!, id: 'given-up', error: 'Send it again, or give it up' }],
        },
      ],
    });
    const count = (text: string) => container.textContent!.split(text).length - 1;
    expect(count('Paid, and NetSuite knows')).toBe(1);
    expect(count('Paid in part, the rest was given up')).toBe(1);
    expect(count('None, it was given up')).toBe(1);
    // the advice is out of date by then
    expect(container.textContent).not.toContain('Send it again');
  });
});
