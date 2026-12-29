import { act, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChargeExpansionFieldsFragment } from '../../../gql/graphql.js';
import { createTestEnvironment } from '../../../relay/testing-environment.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { ChargeExtendedInfoView } from '../charge-extended-info.js';

/**
 * The Salaries section of a charge's details. Its salary records come with the details, which these
 * tests hand to the view as a page does, and its payroll and refunds from requests of their own,
 * which the server below answers. Attaching a payroll to the charge changes all of them.
 */

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));

vi.mock('../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('../../ledger-table/index.js', () => ({ LedgerTable: () => null }));
vi.mock('../../transactions-table/index.js', () => ({ TransactionsTable: () => null }));
vi.mock('../discussions/charge-discussions-section.js', () => ({
  ChargeDiscussionsSection: () => null,
}));
vi.mock('../bank-value-date-restatements/index.js', () => ({
  BankValueDateRestatementsNotice: () => null,
}));
vi.mock('../extended-info/charge-matches.js', () => ({ ChargeMatches: () => null }));

/* All names, ids and amounts below are made up. */
const employee = { __typename: 'LtdFinancialEntity', id: 'w1', name: 'Noa Example' };
const RECORDS = [
  {
    directAmount: { formatted: '₪ 12,345.00' },
    baseAmount: { formatted: '₪ 16,500.00' },
    employee,
    pensionFund: null,
    pensionEmployeeAmount: null,
    pensionEmployerAmount: null,
    compensationsAmount: null,
    trainingFund: null,
    trainingFundEmployeeAmount: null,
    trainingFundEmployerAmount: null,
    socialSecurityEmployeeAmount: null,
    socialSecurityEmployerAmount: null,
    incomeTaxAmount: null,
    healthInsuranceAmount: null,
  },
];

const RECONCILIATION = {
  balanced: true,
  lines: [
    {
      kind: 'NET_SALARY',
      counterparty: employee,
      expected: 12_540,
      paid: 12_540,
      difference: 0,
      matched: true,
      deferred: false,
    },
  ],
};

const taxi = {
  __typename: 'CommonCharge',
  id: 'taxi-1',
  userDescription: 'Taxi to the airport',
  minDocumentsDate: '2026-07-14',
};

const OWN_REQUESTS = ['PayrollReconciliationQuery', 'SalaryReimbursementsQuery'];
const WHOLE_SECTION = 'SalariesInfoQuery';
const LINK_REFUND = 'SalaryReimbursementsReimburseExpenseWithSalaryMutation';

/** Whether the server has the month's payroll on the charge. */
let attached: boolean;
/** A taxi refunded with the salary. The payroll does not match what was paid until it is linked. */
let refund: 'none' | 'to link' | 'recorded';
/** Called once the server has read what it answers. */
let onRead: (operationName: string) => void;
let sent: string[];

/** What generating the ledger does on the server when the payroll matches. */
function attachPayroll(): void {
  attached = true;
  refund = 'recorded';
}

function chargeOnServer(): object {
  return {
    __typename: 'SalaryCharge',
    __isCharge: 'SalaryCharge',
    id: 'charge-1',
    salaryRecords: attached ? RECORDS : [],
    payrollRun: attached
      ? {
          id: 'run-1',
          month: '2026-07',
          status: 'FINALIZED',
          totals: { workerCount: 1, net: 12_345 },
        }
      : null,
    payrollReconciliation: RECONCILIATION,
    calculatedPayroll: {
      month: '2026-07',
      status: attached ? 'HAS_RECORDS' : refund === 'to link' ? 'DIFFERS' : 'MATCHES',
      source: attached ? null : 'CALCULATED',
      reason: null,
      reconciliation: attached ? null : RECONCILIATION,
    },
    reimbursements:
      refund === 'recorded'
        ? [{ id: 'refund-1', employee, reimbursedCharge: taxi, amount: { raw: 195 } }]
        : [],
    reimbursementSuggestions:
      refund === 'to link' ? [{ employee, charge: taxi, owed: { raw: 195 } }] : [],
  };
}

type Details = {
  /** The ledger records stored when the first part of the details was read. */
  ledgerCount: number;
  /** Whether the deferred part with the ledger is in. */
  ledger?: boolean;
  /** The deferred part with the salary records; left out until it is in. */
  salaryRecords?: object[];
};

const details = ({ ledgerCount, ledger = true, salaryRecords }: Details) =>
  ({
    __typename: 'SalaryCharge',
    id: 'charge-1',
    ownerId: 'business-1',
    metadata: {
      transactionsCount: 2,
      documentsCount: 0,
      receiptsCount: 0,
      invoicesCount: 0,
      ledgerCount,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
      depreciationDisposalsCount: 0,
      isLedgerLocked: false,
      openDocuments: false,
      paymentsAwaitingReceipt: [],
    },
    totalAmount: { raw: -20_000 },
    discussionSummary: { total: 0, open: 0 },
    ...(ledger && { ledger: { records: [{ id: 'ledger-1' }] } }),
    ...(salaryRecords && { salaryRecords }),
  }) as unknown as ChargeExpansionFieldsFragment;

const view = (given: Details): ReactElement => (
  <ChargeExtendedInfoView
    charge={details(given)}
    fetching={false}
    failed={false}
    onChange={vi.fn()}
    onChargeDeleted={vi.fn()}
  />
);

/** Lets the requests under way be answered, and those that their answers lead to. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
  }
}

/** Opens the charge, and returns what shows it with other details. */
async function open(given: Details) {
  const { container, rerender, unmount } = renderWithRouter(view(given));
  await settle();
  return {
    container,
    unmount,
    update: async (next: Details): Promise<void> => {
      rerender(view(next));
      await settle();
    },
  };
}

/** Presses "Refunded here" beside the suggested refund, which also reads the payroll again. */
async function linkRefund(container: HTMLElement): Promise<void> {
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[data-testid="salary-reimbursement-suggestion"] button')
      ?.click(),
  );
  await settle();
}

const timesReadAgain = (): number => sent.filter(name => name === WHOLE_SECTION).length;

const payrollIn = (container: HTMLElement): string =>
  container.querySelector('[data-testid="salary-charge-payroll"]')?.textContent ?? '';

function expectNothingAttached(container: HTMLElement): void {
  expect(payrollIn(container)).toContain('No salary records yet.');
  expect(container.textContent).toContain('No salary records on this charge');
}

function expectAttached(container: HTMLElement): void {
  expect(payrollIn(container)).toContain('Filled from the payroll run of');
  expect(payrollIn(container)).toContain('Taxi to the airport');
  expect(container.textContent).not.toContain('No salary records');
  expect(container.textContent).toContain('₪ 16,500.00');
}

beforeEach(() => {
  attached = false;
  refund = 'none';
  onRead = () => undefined;
  sent = [];
  current.environment = createTestEnvironment(operationName => {
    sent.push(operationName);
    if (operationName === LINK_REFUND) {
      refund = 'recorded';
      return { data: { reimburseExpenseWithSalary: chargeOnServer() } };
    }
    const answer = { data: { charge: chargeOnServer() } };
    onRead(operationName);
    return answer;
  });
});

describe('Salaries section: a payroll attached while the charge is open', () => {
  it('shows the payroll once regenerating the ledger brought the salary records', async () => {
    const { container, update } = await open({ ledgerCount: 14, salaryRecords: [] });
    expectNothingAttached(container);
    expect(sent).toEqual(OWN_REQUESTS);

    attachPayroll();
    await update({ ledgerCount: 14, salaryRecords: RECORDS });
    expectAttached(container);
    expect(sent).toEqual([...OWN_REQUESTS, WHOLE_SECTION]);
  });

  it('shows the salary records when the first opening attached the payroll after they were read', async () => {
    attachPayroll();
    const { container } = await open({ ledgerCount: 0, salaryRecords: [] });
    expectAttached(container);
    expect(sent.toSorted()).toEqual([...OWN_REQUESTS, WHOLE_SECTION].toSorted());
  });

  it('shows both when the first opening attached the payroll after both were read', async () => {
    const { container, update } = await open({
      ledgerCount: 0,
      ledger: false,
      salaryRecords: [],
    });
    expectNothingAttached(container);

    attachPayroll();
    await update({ ledgerCount: 0, salaryRecords: [] });
    expectAttached(container);
    expect(sent).toEqual([...OWN_REQUESTS, WHOLE_SECTION]);

    // On All Charges the details follow the store, so they have the records now too.
    await update({ ledgerCount: 0, salaryRecords: RECORDS });
    expectAttached(container);
    expect(sent).toHaveLength(3);
  });

  it('shows both when the payroll read before the ledger was generated is answered after it', async () => {
    onRead = operationName => {
      if (operationName === 'PayrollReconciliationQuery') {
        attachPayroll();
      }
    };
    const { container } = await open({ ledgerCount: 0, salaryRecords: [] });
    expectAttached(container);
    expect(sent.toSorted()).toEqual([...OWN_REQUESTS, WHOLE_SECTION].toSorted());
  });

  it('shows both when the first opening attached nothing, and a later ledger did', async () => {
    refund = 'to link';
    const { container, update } = await open({ ledgerCount: 0, salaryRecords: [] });
    expectNothingAttached(container);

    await linkRefund(container);
    expect(payrollIn(container)).toContain('The payments match the payroll');
    expectNothingAttached(container);
    expect(sent.toSorted()).toEqual([...OWN_REQUESTS, LINK_REFUND, ...OWN_REQUESTS].toSorted());

    attachPayroll();
    await update({ ledgerCount: 14, salaryRecords: RECORDS });
    expectAttached(container);
    expect(timesReadAgain()).toBe(1);
  });

  it('asks once when the section cannot be read again, and once more after the next change', async () => {
    attachPayroll();
    refund = 'to link';
    let isReachable = false;
    onRead = operationName => {
      if (operationName === WHOLE_SECTION && !isReachable) {
        throw new Error('The server cannot be reached');
      }
    };
    const { container, update } = await open({ ledgerCount: 0, salaryRecords: [] });
    await update({ ledgerCount: 14, salaryRecords: [] });
    expect(payrollIn(container)).toContain('Filled from the payroll run of');
    expect(container.textContent).toContain('No salary records on this charge');
    expect(timesReadAgain()).toBe(1);

    isReachable = true;
    await linkRefund(container);
    expectAttached(container);
    expect(timesReadAgain()).toBe(2);
  });

  it('has the salary records when the section is opened again, and does not ask for them', async () => {
    attachPayroll();
    const first = await open({ ledgerCount: 0, salaryRecords: [] });
    first.unmount();
    sent = [];

    const { container } = await open({ ledgerCount: 0, salaryRecords: [] });
    expectAttached(container);
    expect(sent).not.toContain(WHOLE_SECTION);
  });
});

describe('Salaries section: nothing to read again', () => {
  it('asks for nothing more when the charge has its salary records, however late they come', async () => {
    attachPayroll();
    const { container, update } = await open({ ledgerCount: 14, ledger: false });
    expect(sent).toEqual(OWN_REQUESTS);

    await update({ ledgerCount: 14, salaryRecords: RECORDS });
    expectAttached(container);
    await update({ ledgerCount: 14, salaryRecords: RECORDS });
    expect(sent).toEqual(OWN_REQUESTS);
  });

  it('asks for nothing more when the charge has none and its ledger was there before', async () => {
    const { container, update } = await open({ ledgerCount: 14, salaryRecords: [] });
    await update({ ledgerCount: 14, salaryRecords: [] });
    expectNothingAttached(container);
    expect(sent).toEqual(OWN_REQUESTS);
  });

  it('asks for nothing more when the ledger was generated without a payroll that matches', async () => {
    refund = 'to link';
    const { container, update } = await open({
      ledgerCount: 0,
      ledger: false,
      salaryRecords: [],
    });
    await update({ ledgerCount: 0, salaryRecords: [] });
    expectNothingAttached(container);
    expect(sent).toEqual(OWN_REQUESTS);
  });
});
