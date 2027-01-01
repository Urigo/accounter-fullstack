import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ExchangeProvider } from '../modules/exchange-rates/providers/exchange.provider.js';
import { readWorkbook } from '../modules/reports/helpers/__tests__/read-workbook.js';
import { ProviderCredentialsProvider } from '../modules/provider-credentials/providers/provider-credentials.provider.js';
import { FAKE_NETSUITE_KEY, FakeNetSuite } from './helpers/fake-netsuite.js';
import { payrollBusiness, type Reader } from './helpers/payroll-business.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Employee expenses on their way to a NetSuite account and back, through the whole application and
 * against a NetSuite that lives in memory (`helpers/fake-netsuite.ts`). All names, ids and amounts
 * are made up.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        has: () => true,
        get: (_, key) =>
          key === 'then'
            ? undefined
            : () => {
                throw new Error(`${String(key)} is stubbed in the NetSuite test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);
/** How many bank lines one answer holds, for the tests to lower */
const answerSize = vi.hoisted(() => ({ transactions: 5000 }));
vi.mock('../modules/netsuite/helpers/bank-feed.helper.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  get MAX_BANK_FEED_TRANSACTIONS() {
    return answerSize.transactions;
  },
}));

const business = payrollBusiness('netsuite');
const { OWNER, ACCOUNTANT, EMPLOYEE, ASSISTANT, OWNER_ID, WORKER_A, WORKER_B } = business;
const { request, execute, rows, uuid } = business;

const ACCOUNT_ID = 'TSTDRV1234567';
const netSuite = new FakeNetSuite(ACCOUNT_ID);
const TRIP_CATEGORY = uuid('tax-category', 'business-trips');
const ALPHA = '301';
const BRAVO = '302';
const DANA = '303';

let connected = true;
let types: Map<string, string>;

/** The error of a request that has to fail. */
async function refusal(
  reader: Reader,
  query: string,
  variables?: Record<string, unknown>,
): Promise<string> {
  const { errors } = await request(reader, query, variables);
  expect(errors).toHaveLength(1);
  return errors![0]!.message;
}

/** Runs `work` while every record takes NetSuite longer than one request starts new ones for */
async function withSlowWrites(work: () => Promise<void>): Promise<void> {
  const now = Date.now.bind(Date);
  let waited = 0;
  netSuite.onWrite = () => {
    waited += 30_000;
  };
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + waited);
  try {
    await work();
  } finally {
    clock.mockRestore();
    netSuite.onWrite = () => {};
  }
}

const DOCUMENT = /* GraphQL */ `
  fragment Document on NetSuiteDocument {
    id
    recordType
    purpose
    source
    employeeName
    businessTripName
    number
    date
    dueDate
    total {
      raw
      currency
    }
    open {
      raw
    }
    syncState
    error
    warning
    netSuiteStatus
    paidAt
    netSuiteUrl
    expenses {
      id
      status
    }
  }
`;

type Document = {
  id: string;
  recordType: string;
  purpose: string;
  source: string;
  employeeName: string;
  businessTripName: string | null;
  number: string | null;
  date: string;
  dueDate: string | null;
  total: { raw: number; currency: string } | null;
  open: { raw: number } | null;
  syncState: string;
  error: string | null;
  warning: string | null;
  netSuiteStatus: string | null;
  paidAt: string | null;
  netSuiteUrl: string | null;
  expenses: Array<{ id: string; status: string }>;
};

/** An approved expense of an employee. The owner may approve it without the employee's manager. */
async function approvedExpense(
  input: Record<string, unknown>,
  employeeId = WORKER_A,
): Promise<string> {
  const { saveEmployeeExpense } = await execute<{
    saveEmployeeExpense: { id: string; updatedAt: string };
  }>(
    ACCOUNTANT,
    `mutation ($input: EmployeeExpenseInput!, $employeeId: UUID!) {
      saveEmployeeExpense(input: $input, employeeId: $employeeId) { id updatedAt }
    }`,
    { employeeId, input },
  );
  await execute(
    OWNER,
    `mutation ($expenses: [ExpenseToApproveInput!]!) {
      approveEmployeeExpenses(expenses: $expenses) { id }
    }`,
    { expenses: [saveEmployeeExpense] },
  );
  return saveEmployeeExpense.id;
}

async function send(expenseIds: string[]): Promise<Document[]> {
  const { sendExpensesToNetSuite } = await execute<{ sendExpensesToNetSuite: Document[] }>(
    ACCOUNTANT,
    `${DOCUMENT} mutation ($ids: [UUID!]!) { sendExpensesToNetSuite(expenseIds: $ids) { ...Document } }`,
    { ids: expenseIds },
  );
  return sendExpensesToNetSuite;
}

async function statusOf(expenseId: string): Promise<{ status: string; paidAt: string | null }> {
  const { employeeExpenses } = await execute<{
    employeeExpenses: Array<{ id: string; status: string; paidAt: string | null }>;
  }>(ACCOUNTANT, `{ employeeExpenses { id status paidAt } }`);
  const { status, paidAt } = employeeExpenses.find(({ id }) => id === expenseId)!;
  return { status, paidAt };
}

const ON_ITS_WAY =
  'This document is on its way to NetSuite at this moment, so try again in a few minutes';
const UNANSWERED = 'NetSuite did not answer. Try again in a few minutes';
/** NetSuite is there, and something in it breaks */
const outOfOrder = () => new Response('', { status: 500 });

const SAVE_SETTINGS = `mutation ($input: NetSuiteSettingsInput!) {
  saveNetSuiteSettings(input: $input) { expenseTarget dueRule dueValue missing }
}`;

const saveSettings = (input: Record<string, unknown>) =>
  execute<{ saveNetSuiteSettings: Record<string, unknown> }>(ACCOUNTANT, SAVE_SETTINGS, { input });

beforeAll(async () => {
  netSuite.employees.push(
    { id: ALPHA, name: 'Alpha Example', firstName: 'Alpha', lastName: 'Example', subsidiary: '2', supervisor: BRAVO },
    { id: BRAVO, name: 'Bravo Example', firstName: 'Bravo', lastName: 'Example', subsidiary: '2' },
    { id: DANA, name: 'Dana Example', firstName: 'Dana', lastName: 'Example', email: 'dana@example.com', subsidiary: '2' },
  );
  const passThrough = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) =>
      (await netSuite.fetch(input, init)) ?? passThrough(input, init),
  );
  vi.spyOn(ProviderCredentialsProvider.prototype, 'getNetSuiteCredentials').mockImplementation(
    async () =>
      connected
        ? {
            accountId: ACCOUNT_ID,
            clientId: 'example-client',
            certificateId: 'example-certificate',
            privateKey: FAKE_NETSUITE_KEY,
          }
        : null,
  );
  vi.spyOn(ExchangeProvider.prototype, 'getExchangeRates').mockImplementation(
    async (from, to) => {
      const inShekels: Record<string, number> = { ILS: 1, USD: 3.5, EUR: 4 };
      return from === to ? 1 : inShekels[from]! / inShekels[to]!;
    },
  );
  await business.start(async (client: PoolClient) => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Example business trips', 'tax_category', $2)`,
      [TRIP_CATEGORY, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
      [TRIP_CATEGORY, OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET business_trip_tax_category_id = $1, ledger_lock = '2026-02-28'
       WHERE id = $2`,
      [TRIP_CATEGORY, OWNER_ID],
    );
  });
  const { setUpEmployeeExpenses } = await execute<{
    setUpEmployeeExpenses: Array<{ id: string; name: string }>;
  }>(ACCOUNTANT, `mutation { setUpEmployeeExpenses(language: ENGLISH) { id name } }`);
  types = new Map(setUpEmployeeExpenses.map(type => [type.name, type.id]));
}, 120_000);

afterAll(async () => {
  await business.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a business with no NetSuite account', () => {
  it('has no settings, employees or documents, and is told so when it sends', async () => {
    connected = false;
    expect(
      await execute(
        OWNER,
        `{ netSuiteSettings { id } netSuiteEmployees { id } netSuiteDocuments { id } }`,
      ),
    ).toEqual({ netSuiteSettings: null, netSuiteEmployees: [], netSuiteDocuments: [] });
    expect(await refusal(OWNER, `mutation { refreshNetSuiteDocuments { updated } }`)).toContain(
      'NetSuite',
    );
    connected = true;
  });
});

describe('setting NetSuite up', () => {
  it('starts with everything missing, and reads the lists of the account', async () => {
    const { netSuiteSettings } = await execute<{ netSuiteSettings: Record<string, unknown> }>(
      ACCOUNTANT,
      `{ netSuiteSettings { accountId expenseTarget payIn missing accounts { id } } }`,
    );
    expect(netSuiteSettings).toEqual({
      accountId: ACCOUNT_ID,
      expenseTarget: 'EXPENSE_REPORT',
      payIn: 'LOCAL',
      missing: ['LISTS', 'EXPENSE_MAPPINGS', 'EMPLOYEES'],
      accounts: [],
    });

    const { refreshNetSuiteLists } = await execute<{
      refreshNetSuiteLists: {
        accounts: Array<{ number: string }>;
        taxCodes: Array<{ name: string; rate: number; subsidiaryIds: string[] }>;
        forms: Array<{ name: string; recordType: string; isDefault: boolean }>;
      };
    }>(
      ACCOUNTANT,
      `mutation { refreshNetSuiteLists {
        subsidiaries { id name countryCode currency }
        accounts { number name type }
        expenseCategories { name accountName }
        taxCodes { name rate subsidiaryIds }
        forms { name recordType isDefault }
      } }`,
    );
    expect(refreshNetSuiteLists).toMatchObject({
      subsidiaries: [
        { id: '1', name: 'Example Holdings', countryCode: 'US', currency: 'USD' },
        { id: '2', name: 'Example Israel', countryCode: 'IL', currency: 'ILS' },
      ],
      expenseCategories: [
        { name: 'Flight', accountName: 'Travel: Flights' },
        { name: 'Hotel', accountName: 'Travel: Hotels' },
        { name: 'Meals', accountName: 'Travel: Meals' },
        { name: 'Meals of Holdings', accountName: 'Travel: Meals' },
        { name: 'Office supplies', accountName: 'Office Supplies' },
      ],
    });
    expect(refreshNetSuiteLists.accounts[0]).toMatchObject({ number: '1000' });
    // each with the companies that can use it on what they buy
    expect(refreshNetSuiteLists.taxCodes).toEqual([
      { name: 'No tax', rate: 0, subsidiaryIds: ['1', '2'] },
      { name: 'Petty cash', rate: 18, subsidiaryIds: ['2'] },
      { name: 'Regular input', rate: 18, subsidiaryIds: ['2'] },
      { name: 'Regular output', rate: 18, subsidiaryIds: [] },
    ]);
    // the Israeli form of each kind of record is the one used until another is chosen
    expect(refreshNetSuiteLists.forms).toEqual([
      { name: 'IL Bill Payment', recordType: 'BILL_PAYMENT', isDefault: true },
      { name: 'IL Expense Report', recordType: 'EXPENSE_REPORT', isDefault: true },
      { name: 'IL Journal Entry', recordType: 'JOURNAL_ENTRY', isDefault: true },
      { name: 'Standard Bill Payment', recordType: 'BILL_PAYMENT', isDefault: false },
      { name: 'Standard Expense Report', recordType: 'EXPENSE_REPORT', isDefault: false },
      { name: 'Standard Journal Entry', recordType: 'JOURNAL_ENTRY', isDefault: false },
    ]);
  });

  it('knows the tax codes in use when the role may not read them all', async () => {
    const read = async () =>
      (
        await execute<{ refreshNetSuiteLists: { taxCodes: unknown[] } }>(
          ACCOUNTANT,
          `mutation { refreshNetSuiteLists { taxCodes { name rate subsidiaryIds } } }`,
        )
      ).refreshNetSuiteLists.taxCodes;
    netSuite.taxCodesReadable = false;
    try {
      expect(await read()).toEqual([{ name: 'Petty cash', rate: 18, subsidiaryIds: ['2'] }]);
    } finally {
      netSuite.taxCodesReadable = true;
    }
    expect(await read()).toHaveLength(4);
  });

  it('checks what is chosen against the lists', async () => {
    const save = `mutation ($input: NetSuiteSettingsInput!) { saveNetSuiteSettings(input: $input) { id } }`;
    expect(
      await refusal(ACCOUNTANT, save, { input: { employeePayableAccountId: '60' } }),
    ).toMatch(/payable/i);
    expect(await refusal(ACCOUNTANT, save, { input: { subsidiaryId: '99' } })).toMatch(/NetSuite/);
    expect(
      await refusal(ACCOUNTANT, save, { input: { dueRule: 'NEXT_MONTH_DAY', dueValue: 40 } }),
    ).toMatch(/day/i);
    expect(
      await saveSettings({
        subsidiaryId: '2',
        employeePayableAccountId: '21',
        localTaxCodeId: '101',
        approveOnSend: true,
        dueRule: 'NEXT_MONTH_DAY',
        dueValue: 9,
        excessAccountId: '69',
      }),
    ).toEqual({
      saveNetSuiteSettings: {
        expenseTarget: 'EXPENSE_REPORT',
        dueRule: 'NEXT_MONTH_DAY',
        dueValue: 9,
        missing: ['EXPENSE_MAPPINGS', 'EMPLOYEES'],
      },
    });
  });

  it('links employees to the people it finds, adds the others, and takes their manager', async () => {
    const { importNetSuiteEmployees } = await execute<{ importNetSuiteEmployees: unknown[] }>(
      ACCOUNTANT,
      `mutation ($ids: [ID!]!) {
        importNetSuiteEmployees(netSuiteEmployeeIds: $ids) { id employee { id name managerName } }
      }`,
      { ids: [ALPHA, BRAVO, DANA] },
    );
    expect(importNetSuiteEmployees).toEqual([
      { id: ALPHA, employee: { id: WORKER_A, name: 'Alpha Example', managerName: 'Bravo Example' } },
      { id: BRAVO, employee: { id: WORKER_B, name: 'Bravo Example', managerName: null } },
      { id: DANA, employee: { id: expect.any(String), name: 'Dana Example', managerName: null } },
    ]);
  });

  it('maps the types of expense', async () => {
    const mapping = (type: string, categoryId: string) => ({ typeId: types.get(type), categoryId });
    const { saveNetSuiteExpenseMappings } = await execute<{
      saveNetSuiteExpenseMappings: { expenseMappings: unknown[] };
    }>(
      ACCOUNTANT,
      `mutation ($mappings: [NetSuiteExpenseMappingInput!]!) {
        saveNetSuiteExpenseMappings(mappings: $mappings) {
          expenseMappings { type { name } categoryId accountId }
        }
      }`,
      { mappings: [mapping('Hotel', '1'), mapping('Flight', '2'), mapping('Office supplies', '3')] },
    );
    expect(saveNetSuiteExpenseMappings.expenseMappings).toContainEqual({
      type: { name: 'Hotel' },
      categoryId: '1',
      accountId: '60',
    });
  });

  it('keeps the choices about a type that are left out, and clears those that are null', async () => {
    const change = async (changes: Record<string, unknown>) => {
      const { saveNetSuiteExpenseMappings } = await execute<{
        saveNetSuiteExpenseMappings: {
          expenseMappings: Array<Record<string, unknown> & { type: { name: string } }>;
        };
      }>(
        ACCOUNTANT,
        `mutation ($mappings: [NetSuiteExpenseMappingInput!]!) {
          saveNetSuiteExpenseMappings(mappings: $mappings) {
            expenseMappings { type { name } categoryId localTaxCodeId }
          }
        }`,
        { mappings: [{ typeId: types.get('Office supplies'), ...changes }] },
      );
      const { type: _, ...chosen } = saveNetSuiteExpenseMappings.expenseMappings.find(
        ({ type }) => type.name === 'Office supplies',
      )!;
      return chosen;
    };
    expect(await change({ localTaxCodeId: '102' })).toEqual({
      categoryId: '3',
      localTaxCodeId: '102',
    });
    expect(await change({ localTaxCodeId: null })).toEqual({
      categoryId: '3',
      localTaxCodeId: null,
    });
    expect(await change({ categoryId: null })).toEqual({ categoryId: null, localTaxCodeId: null });
    expect(await change({ categoryId: '3' })).toEqual({ categoryId: '3', localTaxCodeId: null });
  });

  it('offers no expense category that NetSuite would refuse from the subsidiary', async () => {
    const { saveNetSuiteExpenseMappings: settings } = await execute<{
      saveNetSuiteExpenseMappings: {
        expenseCategories: Array<{ name: string }>;
        expenseMappings: Array<{ type: { name: string }; categoryId: string | null }>;
      };
    }>(
      ACCOUNTANT,
      `mutation ($typeId: UUID!) {
        saveNetSuiteExpenseMappings(mappings: [{ typeId: $typeId, categoryId: "5" }]) {
          expenseCategories { name }
          expenseMappings { type { name } categoryId }
        }
      }`,
      { typeId: types.get('Meals') },
    );
    expect(settings.expenseCategories.map(({ name }) => name)).not.toContain('Meals of Holdings');
    expect(settings.expenseMappings).toContainEqual({ type: { name: 'Meals' }, categoryId: null });
  });

  it('is closed to employees, and its employees to agents', async () => {
    for (const query of [`{ netSuiteSettings { id } }`, `{ netSuiteDocuments { id } }`]) {
      const { errors } = await request(EMPLOYEE, query);
      expect(errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    }
    const { errors } = await request(ASSISTANT, `{ netSuiteEmployees { id } }`);
    expect(errors).toHaveLength(1);
  });
});

describe('sending expenses', () => {
  let tripId: string;
  let hotel: string;
  let taxi: string;
  let supplies: string;

  it('refuses what cannot be booked yet, and says why', async () => {
    const { insertBusinessTrip } = await execute<{ insertBusinessTrip: string }>(
      ACCOUNTANT,
      `mutation ($fields: InsertBusinessTripInput!) { insertBusinessTrip(fields: $fields) }`,
      {
        fields: {
          name: 'Example fair 2026',
          destinationCode: 'DEU',
          destinationCity: 'Berlin',
          tripPurpose: 'Example fair',
        },
      },
    );
    tripId = insertBusinessTrip;
    await execute(
      ACCOUNTANT,
      `mutation ($fields: InsertBusinessTripAttendeeInput!) {
        insertBusinessTripAttendee(fields: $fields)
      }`,
      {
        fields: {
          businessTripId: tripId,
          attendeeId: WORKER_A,
          arrivalDate: '2026-05-03',
          departureDate: '2026-05-07',
        },
      },
    );
    hotel = await approvedExpense({
      typeId: types.get('Hotel'),
      businessTripId: tripId,
      date: '2026-05-05',
      amount: { raw: 500, currency: 'EUR' },
      merchant: 'Example Hotel',
      nights: 4,
    });
    supplies = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-20',
      amount: { raw: 118, currency: 'ILS' },
      vat: 18,
      merchant: 'Example Stationery',
    });
    taxi = await approvedExpense({
      typeId: types.get('Taxi and public transport'),
      businessTripId: tripId,
      date: '2026-05-04',
      amount: { raw: 100, currency: 'ILS' },
    });

    // the bookkeeper sees how NetSuite will book each expense before it is sent
    const { employeeExpenses } = await execute<{
      employeeExpenses: Array<{ id: string; netSuiteBooking: unknown }>;
    }>(
      ACCOUNTANT,
      `{ employeeExpenses(filters: { businessTripIds: ["${tripId}"] }) {
        id netSuiteBooking { category accountNumber accountName taxCodeId taxCode }
      } }`,
    );
    const bookingOf = (id: string) =>
      employeeExpenses.find(expense => expense.id === id)!.netSuiteBooking;
    expect(bookingOf(hotel)).toEqual({
      category: 'Hotel',
      accountNumber: '6000',
      accountName: expect.any(String),
      taxCodeId: null,
      taxCode: null,
    });
    // nobody said yet what taxis are in NetSuite
    expect(bookingOf(taxi)).toBeNull();

    const refused = `mutation ($ids: [UUID!]!) { sendExpensesToNetSuite(expenseIds: $ids) { id } }`;
    expect(await refusal(ACCOUNTANT, refused, { ids: [taxi] })).toBe(
      'Choose the NetSuite expense category of "Taxi and public transport" in the NetSuite settings before sending its expenses',
    );
  });

  it('sends one report for the trip, with its Travel Record, and one for the office', async () => {
    await execute(
      ACCOUNTANT,
      `mutation ($id: UUID!) {
        saveNetSuiteExpenseMappings(mappings: [{ typeId: $id, categoryId: "4" }]) { id }
      }`,
      { id: types.get('Taxi and public transport') },
    );
    const documents = await send([hotel, supplies, taxi]);
    expect(documents.map(({ syncState, error }) => ({ syncState, error }))).toEqual([
      { syncState: 'SYNCED', error: null },
      { syncState: 'SYNCED', error: null },
    ]);
    const [trip, office] = documents.toSorted((a, b) => a.date.localeCompare(b.date));
    expect(trip).toMatchObject({
      recordType: 'EXPENSE_REPORT',
      source: 'ACCOUNTER',
      employeeName: 'Alpha Example',
      businessTripName: 'Example fair 2026',
      date: '2026-05-05',
      dueDate: '2026-06-09',
      total: { raw: 2100, currency: 'ILS' },
      open: { raw: 2100 },
      netSuiteStatus: 'Approved by Accounting',
      expenses: [{ id: taxi }, { id: hotel }],
    });
    expect(trip!.netSuiteUrl).toMatch(
      /^https:\/\/tstdrv1234567\.app\.netsuite\.com\/app\/accounting\/transactions\/exprept\.nl\?id=\d+$/,
    );
    expect(office).toMatchObject({
      businessTripName: null,
      total: { raw: 118 },
      expenses: [{ id: supplies }],
    });

    const [travelRecord] = netSuite.travelRecords.values();
    expect(travelRecord).toMatchObject({
      name: 'AlphaE030526',
      employee: ALPHA,
      countryname: 'Germany',
      city: 'Berlin',
      fromdate: '2026-05-03',
      todate: '2026-05-07',
      comments: 'Example fair',
    });
    const reports = netSuite.writes.filter(({ type }) => type === 'expenseReport');
    expect(reports).toHaveLength(2);
    // the purpose of a report is the trip as NetSuite knows it, and what the trip was for
    expect(reports.map(({ body }) => body.memo)).toContain('AlphaE030526, Example fair');
    const lines = reports.flatMap(
      ({ body }) => (body.expense as { items: Record<string, unknown>[] }).items,
    );
    expect(lines).toContainEqual({
      category: { id: '1' },
      expensedate: '2026-05-05',
      currency: { id: '4' },
      foreignamount: 500,
      exchangerate: 4,
      amount: 2000,
      memo: expect.stringContaining('EUR 500.00 at 4'),
      receipt: false,
      custcol_il_travel: { id: travelRecord!.id },
    });
    expect(lines).toContainEqual({
      category: { id: '3' },
      expensedate: '2026-05-20',
      currency: { id: '5' },
      foreignamount: 100,
      exchangerate: 1,
      amount: 100,
      taxCode: { id: '101' },
      tax1Amt: 18,
      grossAmt: 118,
      memo: expect.stringContaining('Example Stationery'),
      receipt: false,
    });
  });

  it('does not send an expense twice, or let it be changed behind NetSuite', async () => {
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation ($ids: [UUID!]!) { sendExpensesToNetSuite(expenseIds: $ids) { id } }`,
        { ids: [hotel] },
      ),
    ).toBe('This expense was already sent to NetSuite');
    for (const mutation of [
      `mutation { undoEmployeeExpenseApproval(id: "${hotel}") { id } }`,
      `mutation { setExpenseTaxCode(expenseIds: ["${hotel}"], taxCodeId: "100") { id } }`,
    ]) {
      expect(await refusal(ACCOUNTANT, mutation)).toContain('NetSuite');
    }
  });

  it('marks what NetSuite paid as paid', async () => {
    const report = [...netSuite.transactions.values()].find(({ memo }) =>
      memo?.startsWith('AlphaE030526'),
    )!;
    netSuite.pay(report.id, '2026-06-09');
    expect(
      await execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { updated paid gone } }`),
    ).toEqual({ refreshNetSuiteDocuments: { updated: 2, paid: 1, gone: 0 } });
    expect(await statusOf(hotel)).toEqual({ status: 'PAID', paidAt: '2026-06-09' });
    expect(await statusOf(supplies)).toEqual({ status: 'APPROVED', paidAt: null });
    const { netSuiteDocuments } = await execute<{ netSuiteDocuments: Document[] }>(
      ACCOUNTANT,
      `${DOCUMENT} { netSuiteDocuments(filters: { openOnly: true }) { ...Document } }`,
    );
    expect(netSuiteDocuments.map(({ expenses }) => expenses.map(({ id }) => id))).toEqual([
      [supplies],
    ]);
    // and it is NetSuite that says so, not somebody here
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { markEmployeeExpensesPaid(ids: ["${hotel}"], paidAt: null) { id } }`,
      ),
    ).toBe('NetSuite says this expense was paid back, so change that there');
    // what was paid is not asked about again
    expect(
      await execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { updated paid gone } }`),
    ).toEqual({ refreshNetSuiteDocuments: { updated: 1, paid: 0, gone: 0 } });
  });

  it('forgets a report that was deleted in NetSuite, so that its expenses can go again', async () => {
    const report = [...netSuite.transactions.values()].find(
      ({ type, memo }) => type === 'ExpRept' && memo?.startsWith('Expenses 2026-05-20'),
    )!;
    netSuite.transactions.delete(report.id);
    expect(
      await execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { updated paid gone } }`),
    ).toEqual({ refreshNetSuiteDocuments: { updated: 0, paid: 0, gone: 1 } });
    const [again] = await send([supplies]);
    expect(again).toMatchObject({ syncState: 'SYNCED', expenses: [{ id: supplies }] });
  });

  it('does not take a report that it may no longer see for a deleted one', async () => {
    const report = [...netSuite.transactions.values()].findLast(({ type }) => type === 'ExpRept')!;
    report.hidden = true;
    const hidden = `NetSuite does not let Accounter see record ${report.number} any more, so there is no telling whether it was deleted. Check the permissions and the subsidiaries of the integration role in NetSuite`;
    expect(await refusal(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { gone } }`)).toBe(hidden);
    const { netSuiteDocuments } = await execute<{ netSuiteDocuments: Document[] }>(
      ACCOUNTANT,
      `${DOCUMENT} { netSuiteDocuments(filters: { openOnly: true }) { ...Document } }`,
    );
    const [document] = netSuiteDocuments;
    expect(document).toMatchObject({ syncState: 'SYNCED', expenses: [{ id: supplies }] });
    expect(
      await refusal(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${document!.id}") }`),
    ).toBe(hidden);
    report.hidden = false;
  });

  it('says so when a report that is sent again was voided in NetSuite', async () => {
    const lamp = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-21',
      amount: { raw: 35, currency: 'ILS' },
      merchant: 'Example Lamps',
    });
    const [sent] = await send([lamp]);
    netSuite.void([...netSuite.transactions.values()].find(({ number }) => number === sent!.number)!.id);
    expect(
      await refusal(ACCOUNTANT, `mutation { resendNetSuiteDocument(id: "${sent!.id}") { id } }`),
    ).toBe(
      'This document was voided in NetSuite, so it was removed from the list. Its expenses can be sent again',
    );
    const [again] = await send([lamp]);
    expect(again).toMatchObject({ syncState: 'SYNCED', expenses: [{ id: lamp }] });
    expect(again!.number).not.toBe(sent!.number);
  });

  it('sends a long list in parts, and says what still waits', async () => {
    await saveSettings({ payIn: 'SPENT' });
    const expenseIds: string[] = [];
    for (const currency of ['ILS', 'USD', 'EUR']) {
      expenseIds.push(
        await approvedExpense({
          typeId: types.get('Office supplies'),
          date: '2026-05-26',
          amount: { raw: 30, currency },
          merchant: 'Example Kiosk',
        }),
      );
    }
    await withSlowWrites(async () => {
      const documents = await send(expenseIds);
      expect(documents.map(({ syncState }) => syncState).sort()).toEqual([
        'PENDING',
        'SYNCED',
        'SYNCED',
      ]);
      const { id } = documents.find(({ syncState }) => syncState === 'PENDING')!;
      expect(
        await execute(
          ACCOUNTANT,
          `mutation { resendNetSuiteDocument(id: "${id}") { syncState } }`,
        ),
      ).toEqual({ resendNetSuiteDocument: { syncState: 'SYNCED' } });
    });
    await saveSettings({ payIn: 'LOCAL' });
  });

  it('does not let go of a document on its way, nor send one that was let go', async () => {
    await saveSettings({ payIn: 'SPENT' });
    const expenseIds: string[] = [];
    for (const currency of ['ILS', 'USD', 'EUR']) {
      expenseIds.push(
        await approvedExpense({
          typeId: types.get('Office supplies'),
          date: '2026-05-26',
          amount: { raw: 35, currency },
          merchant: 'Example Kiosk',
        }),
      );
    }
    let refused = '';
    netSuite.onWrite = async externalId => {
      // two are sent at a time, and the third must not start before it is gone
      const { promise: isGone, resolve: go } = Promise.withResolvers<void>();
      netSuite.onWrite = () => isGone;
      const documents = qualifyTable('netsuite_expense_documents');
      await rows(
        `DELETE FROM ${documents}
         WHERE owner_id = $1 AND sync_state = 'PENDING' AND sending_since IS NULL`,
        [OWNER_ID],
      );
      netSuite.onWrite = () => {};
      go();
      const [onItsWay] = await rows<{ id: string }>(
        `SELECT id FROM ${documents} WHERE owner_id = $1 AND external_id = $2`,
        [OWNER_ID, externalId],
      );
      refused = await refusal(
        ACCOUNTANT,
        `mutation { removeNetSuiteDocument(id: "${onItsWay!.id}") }`,
      );
    };
    const documents = await send(expenseIds);
    expect(refused).toBe(ON_ITS_WAY);
    expect(documents.map(({ syncState }) => syncState)).toEqual(['SYNCED', 'SYNCED']);

    // the expense of the one that was let go is free again
    const sent = documents.flatMap(({ expenses }) => expenses.map(({ id }) => id));
    const [last] = await send(expenseIds.filter(id => !sent.includes(id)));
    expect(last).toMatchObject({ syncState: 'SYNCED', total: { raw: 35 } });
    await saveSettings({ payIn: 'LOCAL' });
  });

  it('keeps what NetSuite refused, with its words, until it is sent again', async () => {
    const snacks = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-21',
      amount: { raw: 59, currency: 'ILS' },
      merchant: 'Example Kiosk',
    });
    netSuite.refuseNext('expenseReport', 'The posting period is closed.');
    const [failed] = await send([snacks]);
    expect(failed).toMatchObject({
      syncState: 'FAILED',
      error: 'NetSuite API returned status 400: USER_ERROR: The posting period is closed.',
      number: null,
      netSuiteUrl: null,
    });
    const { resendNetSuiteDocument } = await execute<{ resendNetSuiteDocument: Document }>(
      ACCOUNTANT,
      `${DOCUMENT} mutation ($id: UUID!) { resendNetSuiteDocument(id: $id) { ...Document } }`,
      { id: failed!.id },
    );
    expect(resendNetSuiteDocument).toMatchObject({
      id: failed!.id,
      syncState: 'SYNCED',
      error: null,
      total: { raw: 59 },
    });
  });

  it('sees a report paid although NetSuite refused it the last time it was sent', async () => {
    const lamp = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-23',
      amount: { raw: 70, currency: 'ILS' },
      merchant: 'Example Lamps',
    });
    const [sent] = await send([lamp]);
    netSuite.refuseNext('expenseReport', 'The posting period is closed.');
    const { resendNetSuiteDocument: refused } = await execute<{ resendNetSuiteDocument: Document }>(
      ACCOUNTANT,
      `${DOCUMENT} mutation { resendNetSuiteDocument(id: "${sent!.id}") { ...Document } }`,
    );
    expect(refused).toMatchObject({ syncState: 'FAILED', number: sent!.number });

    // it is still there as it was, so it cannot be forgotten here, and the refusal stays in sight
    expect(
      await refusal(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${sent!.id}") }`),
    ).toBe('This document is still in NetSuite, so delete or void it there first');
    const inNetSuite = [...netSuite.transactions.values()].find(
      ({ number }) => number === sent!.number,
    )!;
    netSuite.pay(inNetSuite.id, '2026-06-15');
    await execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { paid } }`);
    expect(await statusOf(lamp)).toEqual({ status: 'PAID', paidAt: '2026-06-15' });
    const { employeeExpenses } = await execute<{
      employeeExpenses: Array<{ id: string; netSuiteDocument: Partial<Document> | null }>;
    }>(ACCOUNTANT, `{ employeeExpenses { id netSuiteDocument { syncState error } } }`);
    expect(employeeExpenses.find(({ id }) => id === lamp)!.netSuiteDocument).toEqual({
      syncState: 'FAILED',
      error: expect.stringContaining('The posting period is closed.'),
    });
  });

  it('keeps a report that somebody sent again while it was looked for', async () => {
    const chair = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-24',
      amount: { raw: 90, currency: 'ILS' },
      merchant: 'Example Chairs',
    });
    const [sent] = await send([chair]);
    const first = [...netSuite.transactions.values()].find(
      ({ number }) => number === sent!.number,
    )!;
    netSuite.transactions.delete(first.id);
    let again: string | undefined;
    netSuite.onRead = async what => {
      if (what.endsWith(`/${first.id}`)) {
        // NetSuite is about to say that there is no such report
        netSuite.onRead = () => {};
        const { resendNetSuiteDocument } = await execute<{ resendNetSuiteDocument: Document }>(
          ACCOUNTANT,
          `mutation { resendNetSuiteDocument(id: "${sent!.id}") { syncState } }`,
        );
        again = resendNetSuiteDocument.syncState;
      }
    };
    expect(
      await refusal(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${sent!.id}") }`),
    ).toBe(ON_ITS_WAY);
    expect(again).toBe('SYNCED');
    expect(
      await refusal(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${sent!.id}") }`),
    ).toBe('This document is still in NetSuite, so delete or void it there first');
  });

  it('explains a missing permission, and lets a document that never arrived be removed', async () => {
    const paper = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-22',
      amount: { raw: 30, currency: 'ILS' },
      merchant: 'Example Paper',
    });
    netSuite.refuseNext('expenseReport', 'Permission Violation', 'INSUFFICIENT_PERMISSION', 403);
    const [failed] = await send([paper]);
    expect(failed!.error).toBe(
      'The NetSuite integration role may not write expense reports. Give the role Edit access to them in NetSuite and try again',
    );
    expect(
      await execute(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${failed!.id}") }`),
    ).toEqual({ removeNetSuiteDocument: true });
    const [sent] = await send([paper]);
    expect(sent!.syncState).toBe('SYNCED');
    expect(
      await refusal(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${sent!.id}") }`),
    ).toBe('This document is still in NetSuite, so delete or void it there first');
  });

  it('has NetSuite count every receipt of a report, and says so when a form loses that', async () => {
    const receipts = await Promise.all(
      ['2026-06-02', '2026-06-03'].map(date =>
        approvedExpense({
          typeId: types.get('Office supplies'),
          date,
          amount: { raw: 118, currency: 'ILS' },
          vat: 18,
          merchant: 'Example Stationery',
        }),
      ),
    );
    const [report] = await send(receipts);
    expect(report).toMatchObject({ syncState: 'SYNCED', total: { raw: 236 }, warning: null });
    const inNetSuite = () => netSuite.byExternalId(netSuite.writes.at(-1)!.externalId)!;
    expect(inNetSuite()).toMatchObject({ form: '202', israeli: { receipts: 2 } });

    const again = async () =>
      (
        await execute<{ resendNetSuiteDocument: Document }>(
          ACCOUNTANT,
          `${DOCUMENT} mutation ($id: UUID!) { resendNetSuiteDocument(id: $id) { ...Document } }`,
          { id: report!.id },
        )
      ).resendNetSuiteDocument;
    await saveSettings({ expenseReportFormId: '201' });
    expect(await again()).toMatchObject({
      syncState: 'SYNCED',
      warning: expect.stringMatching(
        /^This record has 2 receipts with VAT, but the detailed VAT file of NetSuite counts 1\. /,
      ),
    });
    expect(inNetSuite()).toMatchObject({ form: '201', israeli: {} });

    // a localization without the field is no reason not to read where the report stands
    netSuite.receiptsReadable = false;
    expect(await again()).toMatchObject({ netSuiteStatus: 'Approved by Accounting', warning: null });
    netSuite.receiptsReadable = true;

    await saveSettings({ expenseReportFormId: null });
    expect(await again()).toMatchObject({ syncState: 'SYNCED', warning: null });
    expect(await refusal(ACCOUNTANT, SAVE_SETTINGS, { input: { journalFormId: '202' } })).toBe(
      'One of the forms is not in your NetSuite account, so refresh the lists and choose again',
    );
  });

  it('sends a journal entry instead when the business works with those', async () => {
    await saveSettings({ expenseTarget: 'JOURNAL_ENTRY' });
    const toner = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-23',
      amount: { raw: 236, currency: 'ILS' },
      vat: 36,
      merchant: 'Example Toner',
    });
    const [entry] = await send([toner]);
    expect(entry).toMatchObject({
      recordType: 'JOURNAL_ENTRY',
      syncState: 'SYNCED',
      total: { raw: 236 },
      open: { raw: 236 },
      paidAt: null,
    });
    expect(entry!.netSuiteUrl).toContain('/journal.nl?id=');
    expect(await statusOf(toner)).toEqual({ status: 'APPROVED', paidAt: null });
    const { body } = netSuite.writes.at(-1)!;
    expect(body).toMatchObject({ subsidiary: { id: '2' }, currency: { id: '5' }, approved: true });
    expect((body.line as { items: unknown[] }).items).toEqual([
      {
        account: { id: '62' },
        debit: 200,
        taxCode: { id: '101' },
        tax1Amt: 36,
        grossAmt: 236,
        memo: expect.stringContaining('Example Toner'),
      },
      { account: { id: '21' }, credit: 236, entity: { id: ALPHA }, memo: expect.any(String) },
    ]);
    netSuite.pay(netSuite.byExternalId(netSuite.writes.at(-1)!.externalId)!.id, '2026-06-20');
    await execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { updated } }`);
    expect(await statusOf(toner)).toEqual({ status: 'PAID', paidAt: '2026-06-20' });
    await saveSettings({ expenseTarget: 'EXPENSE_REPORT' });
  });

  it.each(['EXPENSE_REPORT', 'JOURNAL_ENTRY'])(
    'says which currency the employee lacks when NetSuite refuses the %s for it',
    async expenseTarget => {
      const alpha = netSuite.employees.find(({ id }) => id === ALPHA)!;
      alpha.currencies = ['5'];
      await saveSettings({ expenseTarget, payIn: 'SPENT' });
      const book = await approvedExpense({
        typeId: types.get('Office supplies'),
        date: '2026-06-10',
        amount: { raw: 40, currency: 'EUR' },
        merchant: 'Example Books',
      });
      const [failed] = await send([book]);
      expect(failed).toMatchObject({
        syncState: 'FAILED',
        error:
          'NetSuite does not pay this employee back in EUR. Add EUR to the expense report currencies of the employee in NetSuite, on the Human Resources tab, and send this again',
      });
      alpha.currencies = ['5', '4'];
      const { resendNetSuiteDocument } = await execute<{ resendNetSuiteDocument: Document }>(
        ACCOUNTANT,
        `${DOCUMENT} mutation ($id: UUID!) { resendNetSuiteDocument(id: $id) { ...Document } }`,
        { id: failed!.id },
      );
      expect(resendNetSuiteDocument).toMatchObject({
        syncState: 'SYNCED',
        error: null,
        total: { raw: 40, currency: 'EUR' },
      });
      await saveSettings({ expenseTarget: 'EXPENSE_REPORT', payIn: 'LOCAL' });
    },
  );
});

describe('bringing in what was entered in NetSuite', () => {
  const TRAVEL_RECORD = '900';
  const IMPORT = `mutation ($from: TimelessDate!, $to: TimelessDate!) {
    importNetSuiteExpenses(fromDate: $from, toDate: $to) {
      businessTripIds businessTripsCreated employeesCreated expensesCreated companyCostsCreated
      skippedLines { documentNumber line reason detail }
    }
  }`;
  const range = { from: '2026-04-01', to: '2026-04-30' };
  let tripId: string;
  let reportId: string;

  type Imported = {
    businessTripIds: string[];
    businessTripsCreated: number;
    employeesCreated: number;
    expensesCreated: number;
    companyCostsCreated: number;
    skippedLines: unknown[];
  };
  const runImport = async () =>
    (await execute<{ importNetSuiteExpenses: Imported }>(ACCOUNTANT, IMPORT, range))
      .importNetSuiteExpenses;

  beforeAll(() => {
    netSuite.vendors.push({ id: '700', name: 'Example Airlines' });
    netSuite.employees.push({
      id: '304',
      name: 'Eli Example',
      firstName: 'Eli',
      lastName: 'Example',
      subsidiary: '2',
    });
    netSuite.travelRecords.set(TRAVEL_RECORD, {
      id: TRAVEL_RECORD,
      name: 'EliE120426',
      employee: '304',
      countryname: 'France',
      city: 'Paris',
      fromdate: '2026-04-12',
      todate: '2026-04-15',
      comments: 'Example conference',
    });
    reportId = netSuite.add({
      type: 'ExpRept',
      number: 'EXP100',
      date: '2026-04-20',
      dueDate: '2026-05-10',
      entity: '304',
      subsidiary: '2',
      currency: '5',
      memo: 'Paris and office',
      status: 'Approved by Accounting',
      posted: true,
      lines: [
        { line: 1, account: '60', amount: 1200, travel: TRAVEL_RECORD },
        { line: 2, account: '62', amount: 100, tax: 18 },
        { line: 3, account: '61', amount: 800, travel: TRAVEL_RECORD },
        { line: 4, account: '21', amount: -1318, unpaid: 1318, entity: '304' },
      ],
      expenseItems: [
        {
          line: 1,
          expensedate: '2026-04-13',
          category: { id: '1', refName: 'Hotel' },
          amount: 1200,
          foreignamount: 300,
          exchangerate: 4,
          currency: { id: '4', refName: 'Euro' },
          memo: 'Example Hotel Paris',
          custcol_il_travel: { id: TRAVEL_RECORD },
        },
        {
          line: 2,
          expensedate: '2026-04-18',
          category: { id: '3', refName: 'Office supplies' },
          amount: 100,
          foreignamount: 100,
          exchangerate: 1,
          currency: { id: '5', refName: 'Israeli Shekel' },
          taxCode: { id: '101', refName: 'Petty cash' },
          tax1Amt: 18,
          grossAmt: 118,
          memo: 'Cables',
        },
        {
          line: 3,
          expensedate: '2026-04-12',
          category: { id: '2', refName: 'Flight' },
          amount: 800,
          foreignamount: 800,
          exchangerate: 1,
          currency: { id: '5', refName: 'Israeli Shekel' },
          corporatecreditcard: true,
          custcol_il_travel: { id: TRAVEL_RECORD },
        },
      ],
    }).id;
    netSuite.add({
      type: 'ExpRept',
      number: 'EXP101',
      date: '2026-04-21',
      entity: DANA,
      subsidiary: '2',
      currency: '5',
      status: 'Pending Accounting Approval',
      posted: false,
      lines: [{ line: 1, account: '62', amount: 50 }],
      expenseItems: [
        {
          line: 1,
          expensedate: '2026-04-21',
          category: { id: '3', refName: 'Office supplies' },
          amount: 50,
          currency: { id: '5' },
        },
      ],
    });
    // another subsidiary's report is not this business's
    netSuite.add({
      type: 'ExpRept',
      number: 'EXP102',
      date: '2026-04-21',
      entity: DANA,
      subsidiary: '1',
      currency: '1',
      status: 'Approved by Accounting',
      posted: true,
      lines: [{ line: 1, account: '62', amount: 50 }],
      expenseItems: [{ line: 1, expensedate: '2026-04-21', amount: 50, currency: { id: '1' } }],
    });
    netSuite.add({
      type: 'VendBill',
      number: 'INV-77',
      date: '2026-04-02',
      entity: '700',
      subsidiary: '2',
      currency: '1',
      exchangeRate: 3.5,
      status: 'Open',
      posted: true,
      lines: [
        { line: 0, account: '20', amount: -400, unpaid: 400, entity: '700' },
        { line: 1, account: '61', amount: 400, travel: TRAVEL_RECORD, memo: 'Return flight' },
      ],
    });
    netSuite.add({
      type: 'Journal',
      number: 'JE50',
      date: '2026-04-25',
      subsidiary: '2',
      currency: '5',
      memo: 'Kitchen',
      status: 'Approved for Posting',
      posted: true,
      lines: [
        { line: 0, account: '62', amount: 40, memo: 'Coffee' },
        { line: 1, account: '21', amount: -40, unpaid: 40, entity: BRAVO },
      ],
    });
  });

  it('turns Travel Records into trips, and lines into expenses and costs of the trip', async () => {
    const imported = await runImport();
    expect(imported).toEqual({
      businessTripIds: [expect.any(String)],
      businessTripsCreated: 1,
      employeesCreated: 1,
      expensesCreated: 3,
      companyCostsCreated: 2,
      skippedLines: [
        {
          documentNumber: 'EXP101',
          line: 1,
          reason: 'NOT_APPROVED',
          detail: 'Pending Accounting Approval',
        },
      ],
    });
    [tripId] = imported.businessTripIds as [string];

    const { businessTrip } = await execute<{ businessTrip: Record<string, unknown> }>(
      ACCOUNTANT,
      `{ businessTrip(id: "${tripId}") {
        name destinationCity destination { code } dates { start end }
        attendees { name travelNumber }
        accommodationExpenses {
          payedByEmployee isFromEmployeeExpense nightsCount paidAmount { raw currency }
        }
        flightExpenses { payedByEmployee paidAmount { raw currency } }
        employeeExpenses { employeeName status source amount { raw currency } }
      } }`,
    );
    expect(businessTrip).toEqual({
      name: 'EliE120426',
      destinationCity: 'Paris',
      destination: { code: 'FRA' },
      dates: { start: '2026-04-12', end: '2026-04-15' },
      attendees: [{ name: 'Eli Example', travelNumber: 'EliE120426' }],
      // the only hotel bill of the trip, so it is for all its nights
      accommodationExpenses: [
        {
          payedByEmployee: true,
          isFromEmployeeExpense: true,
          nightsCount: 3,
          paidAmount: { raw: 300, currency: 'EUR' },
        },
      ],
      flightExpenses: expect.arrayContaining([
        { payedByEmployee: false, paidAmount: { raw: 800, currency: 'ILS' } },
        { payedByEmployee: false, paidAmount: { raw: 400, currency: 'USD' } },
      ]),
      employeeExpenses: [
        {
          employeeName: 'Eli Example',
          status: 'APPROVED',
          source: 'NETSUITE',
          amount: { raw: 300, currency: 'EUR' },
        },
      ],
    });
  });

  it('books each expense with an invoice from the employee', async () => {
    const { netSuiteDocuments } = await execute<{ netSuiteDocuments: unknown[] }>(
      ACCOUNTANT,
      `{ netSuiteDocuments(filters: { fromDate: "2026-04-01", toDate: "2026-04-30" }) {
        number source recordType employeeName dueDate total { raw } open { raw } netSuiteStatus
        expenses {
          description vat { raw } netSuiteTaxCodeId
          charge { additionalDocuments { ... on Invoice { serialNumber amount { raw currency } } } }
        }
      } }`,
    );
    expect(netSuiteDocuments).toEqual([
      {
        number: 'JE50',
        source: 'NETSUITE',
        recordType: 'JOURNAL_ENTRY',
        employeeName: 'Bravo Example',
        dueDate: null,
        total: { raw: 40 },
        open: { raw: 40 },
        netSuiteStatus: 'Approved for Posting',
        expenses: [
          {
            description: 'Coffee',
            vat: null,
            netSuiteTaxCodeId: null,
            charge: {
              additionalDocuments: [
                { serialNumber: 'NS-JE50-0', amount: { raw: 40, currency: 'ILS' } },
              ],
            },
          },
        ],
      },
      {
        number: 'EXP100',
        source: 'NETSUITE',
        recordType: 'EXPENSE_REPORT',
        employeeName: 'Eli Example',
        dueDate: '2026-05-10',
        total: { raw: 1318 },
        open: { raw: 1318 },
        netSuiteStatus: 'Approved by Accounting',
        expenses: [
          {
            description: 'Example Hotel Paris',
            vat: null,
            netSuiteTaxCodeId: null,
            charge: {
              additionalDocuments: [
                { serialNumber: 'NS-EXP100-1', amount: { raw: 300, currency: 'EUR' } },
              ],
            },
          },
          {
            description: 'Cables',
            vat: { raw: 18 },
            netSuiteTaxCodeId: '101',
            charge: {
              additionalDocuments: [
                { serialNumber: 'NS-EXP100-2', amount: { raw: 118, currency: 'ILS' } },
              ],
            },
          },
        ],
      },
    ]);
  });

  it('adds nothing the second time, and not what Accounter itself sent', async () => {
    expect(await runImport()).toMatchObject({
      businessTripsCreated: 0,
      employeesCreated: 0,
      expensesCreated: 0,
      companyCostsCreated: 0,
    });
    const may = await execute<{ importNetSuiteExpenses: Imported }>(ACCOUNTANT, IMPORT, {
      from: '2026-05-01',
      to: '2026-05-31',
    });
    expect(may.importNetSuiteExpenses).toMatchObject({ expensesCreated: 0, companyCostsCreated: 0 });
  });

  it('knows what it sent itself, also when the answer of NetSuite was lost', async () => {
    const nothingNew = {
      businessTripsCreated: 0,
      employeesCreated: 0,
      expensesCreated: 0,
      companyCostsCreated: 0,
    };
    const importMay = async () =>
      (
        await execute<{ importNetSuiteExpenses: Imported }>(ACCOUNTANT, IMPORT, {
          from: '2026-05-01',
          to: '2026-05-31',
        })
      ).importNetSuiteExpenses;
    const { insertBusinessTrip: ownTripId } = await execute<{ insertBusinessTrip: string }>(
      ACCOUNTANT,
      `mutation { insertBusinessTrip(fields: { name: "Example fair", destinationCode: "DEU" }) }`,
    );
    const stay = (change: 'insert' | 'update', departureDate: string) =>
      execute(
        ACCOUNTANT,
        `mutation { ${change}BusinessTripAttendee(fields: {
          businessTripId: "${ownTripId}", attendeeId: "${WORKER_A}",
          arrivalDate: "2026-05-11", departureDate: "${departureDate}"
        }) }`,
      );
    await stay('insert', '2026-05-13');
    const hotel = await approvedExpense({
      typeId: types.get('Hotel'),
      businessTripId: ownTripId,
      date: '2026-05-12',
      amount: { raw: 640, currency: 'ILS' },
      merchant: 'Example Fair Hotel',
      nights: 2,
    });

    const travelRecordArrives = netSuite.loseNextAnswer('customrecord_il_travel_record');
    const [document] = await send([hotel]);
    expect(document).toMatchObject({ syncState: 'FAILED', error: UNANSWERED, number: null });
    travelRecordArrives();
    // a day longer, which NetSuite does not know yet
    await stay('update', '2026-05-14');
    expect(await importMay()).toMatchObject(nothingNew);

    const reportArrives = netSuite.loseNextAnswer('expenseReport');
    const { resendNetSuiteDocument } = await execute<{ resendNetSuiteDocument: Document }>(
      ACCOUNTANT,
      `${DOCUMENT} mutation ($id: UUID!) { resendNetSuiteDocument(id: $id) { ...Document } }`,
      { id: document!.id },
    );
    expect(resendNetSuiteDocument).toMatchObject({ syncState: 'FAILED', error: UNANSWERED });
    // it may still arrive, so nobody forgets it here
    expect(
      await refusal(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${document!.id}") }`),
    ).toBe(ON_ITS_WAY);
    reportArrives();
    expect(await importMay()).toMatchObject(nothingNew);

    const { businessTrip } = await execute<{ businessTrip: unknown }>(
      ACCOUNTANT,
      `{ businessTrip(id: "${ownTripId}") {
        dates { end } accommodationExpenses { paidAmount { raw } }
        employeeExpenses { source netSuiteDocument { syncState error } }
      } }`,
    );
    expect(businessTrip).toEqual({
      dates: { end: '2026-05-14' },
      accommodationExpenses: [{ paidAmount: { raw: 640 } }],
      employeeExpenses: [
        { source: 'ACCOUNTER', netSuiteDocument: { syncState: 'SYNCED', error: null } },
      ],
    });
  });

  it('knows a report that it sent again after somebody deleted it in NetSuite', async () => {
    const pens = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-25',
      amount: { raw: 45, currency: 'ILS' },
      merchant: 'Example Pens',
    });
    const [sent] = await send([pens]);
    const own = () =>
      [...netSuite.transactions.values()].find(({ memo }) => memo === inNetSuite.memo);
    const inNetSuite = [...netSuite.transactions.values()].find(
      ({ number }) => number === sent!.number,
    )!;
    netSuite.transactions.delete(inNetSuite.id);
    const reportArrives = netSuite.loseNextAnswer('expenseReport', 502);
    const { resendNetSuiteDocument } = await execute<{ resendNetSuiteDocument: Document }>(
      ACCOUNTANT,
      `${DOCUMENT} mutation { resendNetSuiteDocument(id: "${sent!.id}") { ...Document } }`,
    );
    expect(resendNetSuiteDocument).toMatchObject({
      syncState: 'FAILED',
      error: 'NetSuite API returned status 502',
    });
    const remove = `mutation { removeNetSuiteDocument(id: "${sent!.id}") }`;
    expect(await refusal(ACCOUNTANT, remove)).toBe(ON_ITS_WAY);
    reportArrives();
    expect(own()!.id).not.toBe(inNetSuite.id);
    expect(await refusal(ACCOUNTANT, remove)).toBe(
      'This document is still in NetSuite, so delete or void it there first',
    );
    const { importNetSuiteExpenses } = await execute<{ importNetSuiteExpenses: Imported }>(
      ACCOUNTANT,
      IMPORT,
      { from: '2026-05-01', to: '2026-05-31' },
    );
    expect(importNetSuiteExpenses.expensesCreated).toBe(0);
  });

  it('lets a person move what it put under the wrong category', async () => {
    type Moved = {
      businessTrip: Record<string, Array<{ id: string }>> & {
        employeeExpenses: Array<{ type: { name: string } }>;
      };
    };
    const read = async () =>
      (
        await execute<Moved>(
          ACCOUNTANT,
          `{ businessTrip(id: "${tripId}") {
            accommodationExpenses { id }
            flightExpenses { id companyCost { reference } }
            carRentalExpenses { id companyCost { reference } canChangeCategory }
            otherExpenses { id description canChangeCategory }
            employeeExpenses { type { name } }
          } }`,
        )
      ).businessTrip;
    const move = (id: string, category: string) =>
      execute(
        ACCOUNTANT,
        `mutation { moveBusinessTripExpense(businessTripExpenseId: "${id}", category: ${category}) }`,
      );
    const before = await read();
    const [hotel] = before['accommodationExpenses']!;
    const bill = before['flightExpenses']!.find(
      flight => (flight as { companyCost?: { reference: string } }).companyCost?.reference === 'INV-77',
    )!;

    await move(hotel!.id, 'OTHER');
    await move(bill.id, 'CAR_RENTAL');
    const after = await read();
    expect(after).toMatchObject({
      accommodationExpenses: [],
      carRentalExpenses: [
        { id: bill.id, companyCost: { reference: 'INV-77' }, canChangeCategory: true },
      ],
      otherExpenses: [{ id: hotel!.id, canChangeCategory: true }],
    });
    // what the employee paid gets a type of its new category too
    expect(after.employeeExpenses).toEqual([{ type: { name: 'Conference' } }]);

    // and another import leaves it there
    await runImport();
    expect(await read()).toEqual(after);
  });

  it('refuses to send back what came from NetSuite, or a range that is too long', async () => {
    const { netSuiteDocuments } = await execute<{ netSuiteDocuments: Document[] }>(
      ACCOUNTANT,
      `${DOCUMENT} { netSuiteDocuments(filters: { fromDate: "2026-04-01", toDate: "2026-04-30" }) { ...Document } }`,
    );
    const [entry] = netSuiteDocuments;
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation ($ids: [UUID!]!) { sendExpensesToNetSuite(expenseIds: $ids) { id } }`,
        { ids: [entry!.expenses[0]!.id] },
      ),
    ).toBe('This expense came from NetSuite, so it is already there');
    expect(
      await refusal(ACCOUNTANT, `mutation { resendNetSuiteDocument(id: "${entry!.id}") { id } }`),
    ).toBe('This document was made in NetSuite, so it can only be changed there');
    expect(
      await refusal(ACCOUNTANT, IMPORT, { from: '2025-01-01', to: '2026-12-31' }),
    ).toBe('Bring in at most 366 days at once');
  });

  it('takes the expenses of a voided report out of the books, once a person says so', async () => {
    netSuite.transactions.get(reportId)!.voided = true;
    await execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { gone } }`);
    const list = `${DOCUMENT} { netSuiteDocuments(filters: { fromDate: "2026-04-01", toDate: "2026-04-30" }) { ...Document } }`;
    const report = (
      await execute<{ netSuiteDocuments: Document[] }>(ACCOUNTANT, list)
    ).netSuiteDocuments.find(({ number }) => number === 'EXP100')!;
    expect(report).toMatchObject({
      syncState: 'FAILED',
      error: 'This document is no longer in NetSuite, or was voided there',
    });
    const charges = async () =>
      rows(
        `SELECT serial_number FROM ${qualifyTable('documents')}
         WHERE owner_id = $1 AND serial_number LIKE 'NS-EXP100-%'`,
        [OWNER_ID],
      );
    expect(await charges()).toHaveLength(2);
    await execute(ACCOUNTANT, `mutation { removeNetSuiteDocument(id: "${report.id}") }`);
    expect(await charges()).toEqual([]);
    const { businessTrip } = await execute<{ businessTrip: unknown }>(
      ACCOUNTANT,
      `{ businessTrip(id: "${tripId}") { accommodationExpenses { id } employeeExpenses { id } } }`,
    );
    expect(businessTrip).toEqual({ accommodationExpenses: [], employeeExpenses: [] });
  });
});

describe('the excess expenses of a trip', () => {
  let tripId: string;
  let hotel: string;
  const sendExcess = async () =>
    (
      await execute<{ sendExcessExpensesToNetSuite: Document[] }>(
        ACCOUNTANT,
        `${DOCUMENT} mutation ($id: UUID!) {
          sendExcessExpensesToNetSuite(businessTripId: $id) { ...Document }
        }`,
        { id: tripId },
      )
    ).sendExcessExpensesToNetSuite;

  beforeAll(async () => {
    const { insertBusinessTrip } = await execute<{ insertBusinessTrip: string }>(
      ACCOUNTANT,
      `mutation { insertBusinessTrip(fields: { name: "Example roadshow", destinationCode: "USA" }) }`,
    );
    tripId = insertBusinessTrip;
    await execute(
      ACCOUNTANT,
      `mutation { insertBusinessTripAttendee(fields: {
        businessTripId: "${tripId}", attendeeId: "${WORKER_A}",
        arrivalDate: "2026-06-07", departureDate: "2026-06-09"
      }) }`,
    );
  });

  it('has none while the trip is within the ceilings', async () => {
    expect(await sendExcess()).toEqual([]);
  });

  it('moves the part above the ceilings to its own account, for each traveller', async () => {
    hotel = await approvedExpense({
      typeId: types.get('Hotel'),
      businessTripId: tripId,
      date: '2026-06-08',
      amount: { raw: 2000, currency: 'USD' },
      merchant: 'Example Grand Hotel',
      nights: 2,
    });
    await send([hotel]);
    // two nights at up to 365 dollars each are recognised, and the rest is not
    const excess = (2000 - 2 * 365) * 3.5;
    const [entry, ...others] = await sendExcess();
    expect(others).toEqual([]);
    expect(entry).toMatchObject({
      recordType: 'JOURNAL_ENTRY',
      purpose: 'EXCESS',
      employeeName: 'Alpha Example',
      businessTripName: 'Example roadshow',
      date: '2026-06-09',
      dueDate: null,
      total: { raw: excess, currency: 'ILS' },
      open: null,
      syncState: 'SYNCED',
      expenses: [],
    });
    const { body } = netSuite.writes.at(-1)!;
    const travel = { id: expect.any(String) };
    expect((body.line as { items: unknown[] }).items).toEqual([
      {
        account: { id: '69' },
        debit: excess,
        memo: 'Excess expenses of Alpha Example, Example roadshow',
        custcol_il_travel: travel,
      },
      {
        account: { id: '60' },
        credit: excess,
        memo: 'Excess lodging, Example roadshow',
        custcol_il_travel: travel,
      },
    ]);
  });

  it('updates the same entry when the trip changed', async () => {
    const [before] = await sendExcess();
    await execute(
      ACCOUNTANT,
      `mutation { updateBusinessTripAttendee(fields: {
        businessTripId: "${tripId}", attendeeId: "${WORKER_A}",
        arrivalDate: "2026-06-06", departureDate: "2026-06-09"
      }) }`,
    );
    await approvedExpense({
      typeId: types.get('Hotel'),
      businessTripId: tripId,
      date: '2026-06-07',
      amount: { raw: 465, currency: 'USD' },
      merchant: 'Example Small Hotel',
      nights: 1,
    });
    const [after] = await sendExcess();
    expect(after).toMatchObject({
      id: before!.id,
      number: before!.number,
      total: { raw: before!.total!.raw + 100 * 3.5 },
      syncState: 'SYNCED',
    });
    expect(
      [...netSuite.transactions.values()].filter(({ memo }) =>
        memo?.startsWith('Excess expenses of Alpha Example, Example roadshow'),
      ),
    ).toHaveLength(1);
  });

  it('is in the travel report, with the entry that moved it', async () => {
    const { netSuiteTravelReport } = await execute<{
      netSuiteTravelReport: { trips: Array<Record<string, unknown>> };
    }>(
      ACCOUNTANT,
      `{ netSuiteTravelReport(fromDate: "2026-06-01", toDate: "2026-06-30") {
        trips {
          businessTripId excess { raw } excessProblem
          excessDocument { purpose number total { raw } }
        }
      } }`,
    );
    const [entry] = await sendExcess();
    expect(netSuiteTravelReport.trips).toEqual([
      {
        businessTripId: tripId,
        excess: { raw: entry!.total!.raw },
        excessProblem: null,
        excessDocument: {
          purpose: 'EXCESS',
          number: entry!.number,
          total: { raw: entry!.total!.raw },
        },
      },
    ]);
  });

  it('is not brought back in as a cost of the trip', async () => {
    const { importNetSuiteExpenses } = await execute<{
      importNetSuiteExpenses: { companyCostsCreated: number; expensesCreated: number };
    }>(
      ACCOUNTANT,
      `mutation { importNetSuiteExpenses(fromDate: "2026-06-01", toDate: "2026-06-30") {
        companyCostsCreated expensesCreated
      } }`,
    );
    expect(importNetSuiteExpenses).toEqual({ companyCostsCreated: 0, expensesCreated: 0 });
  });
});

describe('paying what is open', () => {
  const CATERER = '401';
  const PRINTER = '402';
  const COURIER = '403';
  const CLOUD = '404';
  const PAY_ON = '2090-01-10';

  type Batch = {
    id: string;
    name: string;
    status: string;
    totals: Array<{ currency: string; amount: number; withheld: number }>;
    items: Array<Record<string, unknown> & { entityName: string; error: string | null }>;
  };

  const BATCH = /* GraphQL */ `
    fragment Batch on NetSuitePaymentBatch {
      id
      name
      status
      totals {
        currency
        amount
        withheld
      }
      items {
        entityName
        type
        number
        bankAccount
        open
        withholdingRate
        withheld
        amount
        paymentUrl
        error
      }
    }
  `;

  const CREATE = `${BATCH} mutation ($input: NetSuitePaymentBatchInput!) {
    createNetSuitePaymentBatch(input: $input) { ...Batch }
  }`;

  const bill = (number: string, vendor: string, amount: number, currency = '5') =>
    netSuite.add({
      type: 'VendBill',
      number,
      date: '2026-07-01',
      dueDate: '2026-07-31',
      entity: vendor,
      subsidiary: '2',
      currency,
      status: 'Open',
      posted: true,
      lines: [
        { line: 0, account: '20', amount: -amount, entity: vendor, unpaid: amount },
        { line: 1, account: '62', amount },
      ],
    });

  async function openPayables() {
    const { netSuiteOpenPayables } = await execute<{
      netSuiteOpenPayables: Array<Record<string, unknown> & { id: string; number: string }>;
    }>(
      ACCOUNTANT,
      `{ netSuiteOpenPayables(dueBy: "2026-12-31") {
        id type number entityName legalName isEmployee bankAccount payableAccountNumber currency
        total open unusedCredit paymentMethod batchName problems netSuiteUrl
        withholding { rate certificateUntil group }
      } }`,
    );
    return new Map(netSuiteOpenPayables.map(payable => [payable.number, payable]));
  }

  const create = async (input: Record<string, unknown>) =>
    (
      await execute<{ createNetSuitePaymentBatch: Batch }>(ACCOUNTANT, CREATE, {
        input: { paymentDate: PAY_ON, ...input },
      })
    ).createNetSuitePaymentBatch;

  const post = async (id: string) =>
    (
      await execute<{ postNetSuitePaymentBatch: Batch }>(
        ACCOUNTANT,
        `${BATCH} mutation ($id: UUID!) { postNetSuitePaymentBatch(id: $id) { ...Batch } }`,
        { id },
      )
    ).postNetSuitePaymentBatch;

  const CANCEL = `${BATCH} mutation ($id: UUID!) {
    cancelNetSuitePaymentBatch(id: $id) { ...Batch }
  }`;

  const cancel = async (id: string) =>
    (await execute<{ cancelNetSuitePaymentBatch: Batch }>(ACCOUNTANT, CANCEL, { id }))
      .cancelNetSuitePaymentBatch;

  const MAY_STILL_ARRIVE =
    'NetSuite did not answer when it was told about this payment batch, so a payment may still arrive there. Try again in a few minutes';

  /** What a batch says without asking NetSuite again */
  async function stored(id: string): Promise<Batch> {
    const { netSuitePaymentBatches } = await execute<{ netSuitePaymentBatches: Batch[] }>(
      ACCOUNTANT,
      `${BATCH} { netSuitePaymentBatches { ...Batch } }`,
    );
    return netSuitePaymentBatches.find(batch => batch.id === id)!;
  }

  const MAKE_FILE = `mutation ($id: UUID!) { createNetSuitePaymentFile(id: $id) {
    fileName paymentCount total warnings encodedContent batch { status fileCreatedAt }
  } }`;

  const paymentsTo = (vendor: string) =>
    netSuite.writes.filter(
      ({ type, body }) =>
        type === 'vendorPayment' && (body.entity as { id: string }).id === vendor,
    );

  let expenseId: string;
  let report: Document;

  beforeAll(async () => {
    netSuite.vendors.push(
      {
        id: CATERER,
        name: 'Example Caterer',
        legalName: 'Example Caterer Ltd',
        taxId: '000000026',
        bankCode: '12',
        branch: '001',
        account: '222333',
        method: 'EFT',
        withholding: 'WHT30',
      },
      {
        id: PRINTER,
        name: 'Example Printer',
        legalName: 'דפוס 12',
        taxId: '000000034',
        bankCode: '10',
        branch: '800',
        account: '444555',
        method: 'EFT',
        withholding: 'WHT0',
      },
      { id: COURIER, name: 'Example Courier', method: 'Check' },
      {
        id: CLOUD,
        name: 'Example Cloud',
        taxId: '000000042',
        bankCode: '10',
        branch: '800',
        account: '666777',
        method: 'Wire',
      },
    );
    netSuite.employeeBanks.set(ALPHA, {
      id: ALPHA,
      name: 'Alpha Example',
      legalName: 'Alpha Example',
      taxId: '000000018',
      bankCode: '20',
      branch: '412',
      account: '123456',
    });
    bill('BILL-1', CATERER, 1000);
    bill('BILL-2', CATERER, 180);
    bill('BILL-3', PRINTER, 590);
    bill('BILL-4', COURIER, 75);
    bill('BILL-5', CLOUD, 300, '1');
    await saveSettings({ approveOnSend: true, expenseTarget: 'EXPENSE_REPORT' });
    expenseId = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-07-05',
      amount: { raw: 118, currency: 'ILS' },
      merchant: 'Example Stationery',
    });
    [report] = (await send([expenseId])) as [Document];
  });

  it('lists what is owed, to whom, and what stands in the way of a bank file', async () => {
    const payables = await openPayables();
    expect(payables.get('BILL-1')).toEqual({
      id: expect.stringMatching(/^\d+:0$/),
      type: 'BILL',
      number: 'BILL-1',
      entityName: 'Example Caterer',
      legalName: 'Example Caterer Ltd',
      isEmployee: false,
      bankAccount: '12/001/222333',
      payableAccountNumber: '2000',
      currency: 'ILS',
      total: 1000,
      open: 1000,
      unusedCredit: 0,
      paymentMethod: 'EFT',
      withholding: { rate: 30, certificateUntil: null, group: 'WHT30' },
      batchName: null,
      problems: [],
      netSuiteUrl: expect.stringContaining('/vendbill.nl?id='),
    });
    expect(payables.get('BILL-4')).toMatchObject({
      bankAccount: null,
      problems: ['OTHER_METHOD', 'NO_BANK_ACCOUNT', 'NO_TAX_ID'],
    });
    expect(payables.get('BILL-5')).toMatchObject({
      currency: 'USD',
      problems: ['OTHER_CURRENCY', 'OTHER_METHOD'],
    });
    expect(payables.get(report.number!)).toMatchObject({
      type: 'EXPENSE_REPORT',
      isEmployee: true,
      entityName: 'Alpha Example',
      bankAccount: '20/412/123456',
      open: 118,
      withholding: { rate: 0, certificateUntil: null, group: null },
      problems: [],
    });
  });

  it('says what a vendor owes back in the same currency, and nobody set off yet', async () => {
    const credit = (changes: Partial<Parameters<typeof netSuite.add>[0]>) =>
      netSuite.add({
        type: 'VendCred',
        number: 'CRED-1',
        date: '2026-07-02',
        entity: CATERER,
        subsidiary: '2',
        currency: '5',
        status: 'Open',
        posted: true,
        lines: [],
        ...changes,
      });
    const credits = [
      credit({ unused: 50 }),
      credit({ type: 'VPrep', unused: 20.5 }),
      credit({ unused: 7, currency: '1' }),
      credit({ unused: 9, subsidiary: '3' }),
      credit({ unused: 11, voided: true }),
      credit({ unused: 0 }),
    ];
    try {
      const payables = await openPayables();
      expect(payables.get('BILL-1')).toMatchObject({ open: 1000, unusedCredit: 70.5, problems: [] });
      expect(payables.get('BILL-2')).toMatchObject({ unusedCredit: 70.5 });
      expect(payables.get('BILL-3')).toMatchObject({ unusedCredit: 0 });
    } finally {
      for (const { id } of credits) {
        netSuite.transactions.delete(id);
      }
    }
  });

  it('withholds by the certificate that is valid on the payment date', async () => {
    netSuite.certificates.push(
      { vendor: CATERER, from: '2025-04-01', to: '2026-03-31', rate: 0.2 },
      { vendor: CATERER, from: '2089-04-01', to: PAY_ON, rate: 0.07 },
    );
    try {
      const dates = await execute<{
        netSuiteOpenPayables: Array<{ number: string; onThatDay: unknown; later: unknown }>;
      }>(
        ACCOUNTANT,
        `{ netSuiteOpenPayables(dueBy: "2026-12-31") {
          number
          onThatDay: withholding(on: "${PAY_ON}") { rate certificateUntil group }
          later: withholding(on: "2090-01-11") { rate certificateUntil group }
        } }`,
      );
      expect(dates.netSuiteOpenPayables.find(({ number }) => number === 'BILL-1')).toEqual({
        number: 'BILL-1',
        onThatDay: { rate: 7, certificateUntil: PAY_ON, group: null },
        later: { rate: 30, certificateUntil: PAY_ON, group: 'WHT30' },
      });

      const { id } = (await openPayables()).get('BILL-1')!;
      const batch = await create({
        name: 'by-certificate',
        paymentAccountId: '11',
        items: [{ payableId: id }],
      });
      expect(batch.totals).toEqual([{ currency: 'ILS', amount: 930, withheld: 70 }]);
      await execute(
        ACCOUNTANT,
        `mutation { cancelNetSuitePaymentBatch(id: "${batch.id}") { id } }`,
      );

      netSuite.certificatesReadable = false;
      const unseen = await openPayables();
      expect(unseen.get('BILL-1')).toMatchObject({
        withholding: { rate: 30, certificateUntil: null, group: 'WHT30' },
        problems: ['CERTIFICATE_UNREADABLE'],
      });
      expect(unseen.get(report.number!)).toMatchObject({ problems: [] });
    } finally {
      netSuite.certificatesReadable = true;
      netSuite.certificates.length = 0;
    }
  });

  it('is closed to employees and to agents', async () => {
    const query = `{ netSuiteOpenPayables(dueBy: "2026-12-31") { id } }`;
    expect(await refusal(EMPLOYEE, query)).toMatch(/Requires one of roles/);
    expect(await refusal(ASSISTANT, query)).toMatch(/not available to agents/);
  });

  it('refuses a batch that could not be paid, and says why', async () => {
    const payables = await openPayables();
    const id = (number: string) => payables.get(number)!.id;
    const refused = (input: Record<string, unknown>) =>
      refusal(ACCOUNTANT, CREATE, {
        input: { name: 'refused', paymentDate: PAY_ON, items: [{ payableId: id('BILL-1') }], ...input },
      });
    expect(await refused({})).toBe(
      'Choose the bank or clearing account that the payment is made from',
    );
    expect(await refused({ paymentAccountId: '62' })).toBe(
      'Payments can only be made from an account of the type Bank or Credit Card in NetSuite',
    );
    await saveSettings({ paymentAccountId: '11' });
    expect(await refused({ name: ' ' })).toBe('Give the payment batch a name');
    expect(await refused({ items: [] })).toBe('Choose at least one bill or expense to pay');
    expect(await refused({ paymentDate: '2026-01-01' })).toBe(
      'A MASAV file cannot pay on a day that has passed',
    );
    expect(await refused({ items: [{ payableId: id('BILL-4') }] })).toBe(
      'Example Courier has no bank details in NetSuite, so add them there or leave them out',
    );
    expect(await refused({ items: [{ payableId: id('BILL-5') }] })).toBe(
      'Example Cloud is owed USD, and a MASAV file pays shekels only',
    );
    expect(await refused({ items: [{ payableId: id('BILL-1'), amount: 1000.01 }] })).toBe(
      'What is paid to Example Caterer has to be above 0 and at most 1000.00 ILS, which is what is still owed',
    );
    expect(await refused({ items: [{ payableId: id('BILL-1'), withholdingRate: 100 }] })).toBe(
      'The rate of withheld tax has to be from 0 to below 100 percent',
    );
    expect(await refused({ items: [{ payableId: '1:1' }] })).toBe(
      'One of the chosen bills or expenses is no longer open in NetSuite, so load the list again',
    );
    expect(await refused({ items: [{ payableId: 'anything' }] })).toBe(
      'One of the chosen bills or expenses was not found, so load the list again',
    );
  });

  it('pays a MASAV file from a clearing account of the type Credit Card too', async () => {
    const payables = await openPayables();
    const { id, status } = await create({
      name: 'masav-clearing',
      paymentAccountId: '12',
      items: [{ payableId: payables.get('BILL-1')!.id }],
    });
    expect(status).toBe('DRAFT');
    await execute(ACCOUNTANT, `mutation { cancelNetSuitePaymentBatch(id: "${id}") { id } }`);
  });

  it('pays a batch: a bank file, one payment for each payee, and tax withheld', async () => {
    const payables = await openPayables();
    const items = ['BILL-1', 'BILL-2', 'BILL-3', report.number!].map(number => ({
      payableId: payables.get(number)!.id,
    }));
    const batch = await create({ name: 'masav-january', items });
    expect(batch).toMatchObject({
      status: 'DRAFT',
      // 1,000 and 180 less 30%, 590 and 118
      totals: [{ currency: 'ILS', amount: 826 + 590 + 118, withheld: 354 }],
    });
    expect(netSuite.writes.filter(({ type }) => type === 'vendorPayment')).toEqual([]);

    // nobody pays the same bill twice
    expect((await openPayables()).get('BILL-1')).toMatchObject({
      batchName: 'masav-january',
      problems: ['IN_ANOTHER_BATCH'],
    });
    expect(
      await refusal(ACCOUNTANT, CREATE, {
        input: { name: 'masav-again', paymentDate: PAY_ON, items: items.slice(0, 1) },
      }),
    ).toBe('What is owed to Example Caterer is already in the payment batch "masav-january"');

    expect(await refusal(ACCOUNTANT, MAKE_FILE, { id: batch.id })).toBe(
      'A MASAV file needs the institution and sender codes in the NetSuite settings',
    );
    await saveSettings({ masavInstitutionCode: '12345678', masavSenderCode: '12345' });
    const { createNetSuitePaymentFile } = await execute<{
      createNetSuitePaymentFile: Record<string, unknown> & { encodedContent: string };
    }>(ACCOUNTANT, MAKE_FILE, { id: batch.id });
    expect(createNetSuitePaymentFile).toMatchObject({
      fileName: `masav_${PAY_ON}.msv`,
      // the two bills of one vendor are one transfer
      paymentCount: 3,
      total: 1534,
      warnings: [],
      batch: { status: 'FILE_CREATED', fileCreatedAt: expect.any(String) },
    });
    const records = Buffer.from(createNetSuitePaymentFile.encodedContent, 'base64')
      .toString('latin1')
      .split('\r\n');
    expect(records[0]).toContain('12345678');
    expect(records.filter(record => record.startsWith('1'))).toHaveLength(3);
    expect(records.find(record => record.includes('000222333'))).toContain('0000000082600');

    // the bank reads Hebrew names in one encoding, which the business chooses
    const nameOfPrinter = async () => {
      const again = await execute<{ createNetSuitePaymentFile: { encodedContent: string } }>(
        ACCOUNTANT,
        MAKE_FILE,
        { id: batch.id },
      );
      return Buffer.from(again.createNetSuitePaymentFile.encodedContent, 'base64')
        .toString('latin1')
        .split('\r\n')
        .find(record => record.includes('000444555'))!
        .slice(45, 61);
    };
    expect(await nameOfPrinter()).toBe('12 QETC'.padStart(16));
    await saveSettings({ masavTextEncoding: 'WINDOWS_1255' });
    expect(await nameOfPrinter()).toBe('\u00e3\u00f4\u00e5\u00f1 12'.padStart(16));

    const posted = await post(batch.id);
    expect(posted.status).toBe('POSTED');
    expect(posted.items.map(({ error, paymentUrl }) => [error, paymentUrl])).toEqual(
      items.map(() => [null, expect.stringContaining('/vendpymt.nl?id=')]),
    );
    const [caterer, ...more] = paymentsTo(CATERER);
    expect(more).toEqual([]);
    expect(caterer!.body).toMatchObject({
      customForm: { id: '222' },
      apAcct: { id: '20' },
      account: { id: '11' },
      tranDate: PAY_ON,
      custbody_il_eft_name: 'masav-january',
      custbody_il_wht_totalamount: 354,
      apply: {
        items: [
          { apply: true, amount: 700, disc: 300 },
          { apply: true, amount: 126, disc: 54 },
        ],
      },
    });
    expect(paymentsTo(PRINTER)[0]!.body).not.toHaveProperty('custbody_il_wht_totalamount');

    // NetSuite owes none of it any more, and the employee sees their expense as paid
    const left = await openPayables();
    expect([...left.keys()].filter(number => number.startsWith('BILL')).sort()).toEqual([
      'BILL-4',
      'BILL-5',
    ]);
    expect(await statusOf(expenseId)).toEqual({ status: 'PAID', paidAt: PAY_ON });
    expect(
      await refusal(ACCOUNTANT, `mutation { cancelNetSuitePaymentBatch(id: "${batch.id}") { id } }`),
    ).toBe('This payment batch is already in NetSuite');
  });

  it('keeps what NetSuite refused, and posts only that the second time', async () => {
    bill('BILL-6', CATERER, 200);
    bill('BILL-7', PRINTER, 400);
    const payables = await openPayables();
    const batch = await create({
      name: 'masav-february',
      items: [
        { payableId: payables.get('BILL-6')!.id, withholdingRate: 0 },
        // part of a bill
        { payableId: payables.get('BILL-7')!.id, amount: 150 },
      ],
    });
    const before = { caterer: paymentsTo(CATERER).length, printer: paymentsTo(PRINTER).length };
    netSuite.refuseNext('vendorPayment', 'The bank account is not of this subsidiary.');
    const refused = await post(batch.id);
    expect(refused.status).toBe('DRAFT');
    expect(refused.items.map(({ entityName, error }) => [entityName, error])).toEqual([
      [
        'Example Caterer',
        'NetSuite API returned status 400: USER_ERROR: The bank account is not of this subsidiary.',
      ],
      ['Example Printer', null],
    ]);

    const posted = await post(batch.id);
    expect(posted.status).toBe('POSTED');
    expect(paymentsTo(CATERER)).toHaveLength(before.caterer + 1);
    expect(paymentsTo(PRINTER)).toHaveLength(before.printer + 1);
    expect((await openPayables()).get('BILL-7')).toMatchObject({ total: 400, open: 250 });
  });

  it('sends no payment of more than is still owed, which NetSuite would lower in silence', async () => {
    const credited = bill('BILL-40', CATERER, 200);
    const other = bill('BILL-41', CATERER, 50);
    const fine = bill('BILL-42', PRINTER, 70);
    const batch = await create({
      name: 'masav-credited',
      items: [credited, other, fine].map(({ id }) => ({
        payableId: `${id}:0`,
        withholdingRate: 30,
      })),
    });
    // somebody set a credit off against one of the bills in the meantime
    const owed = credited.lines[0]!;
    owed.unpaid = 140;
    const before = paymentsTo(CATERER).length;
    const reason =
      'This batch paid 200.00 ILS for BILL-40, and only 140.00 ILS of it is still open in NetSuite. Undo there what was paid or credited in the meantime and send again, or give up the rest of this batch here and enter the payment there by hand';
    const held = await post(batch.id);
    expect(held.status).toBe('DRAFT');
    // the bank made one transfer for both bills of the caterer, so neither is told alone
    expect(held.items.map(({ error, paymentUrl }) => [error, paymentUrl !== null])).toEqual([
      [reason, false],
      [reason, false],
      [null, true],
    ]);
    expect(paymentsTo(CATERER)).toHaveLength(before);
    expect(owed.unpaid).toBe(140);

    owed.unpaid = 200;
    expect(await post(batch.id)).toMatchObject({ status: 'POSTED' });
    expect(paymentsTo(CATERER).at(-1)!.body).toMatchObject({
      apply: {
        items: expect.arrayContaining([
          expect.objectContaining({ amount: 140, disc: 60 }),
          expect.objectContaining({ amount: 35, disc: 15 }),
        ]),
      },
    });
  });

  it('gives up a payment for a bill that was paid in NetSuite in the meantime', async () => {
    const { id } = bill('BILL-43', PRINTER, 60);
    const batch = await create({ name: 'masav-paid', items: [{ payableId: `${id}:0` }] });
    netSuite.pay(id, '2026-07-30');
    const before = paymentsTo(PRINTER).length;
    expect(await post(batch.id)).toMatchObject({
      status: 'DRAFT',
      items: [
        { error: expect.stringContaining('Nothing is open for BILL-43 in NetSuite any more: ') },
      ],
    });
    expect(await cancel(batch.id)).toMatchObject({ status: 'CANCELLED' });
    expect(paymentsTo(PRINTER)).toHaveLength(before);
  });

  it('says that a bill is on payment hold, and pays it once it is not', async () => {
    const held = bill('BILL-44', PRINTER, 60);
    held.onHold = true;
    expect((await openPayables()).has('BILL-44')).toBe(false);
    const input = { name: 'masav-held', items: [{ payableId: `${held.id}:0` }] };
    const reason =
      'BILL-44 is on payment hold in NetSuite, so take the hold off there or create a batch without it';
    expect(await refusal(ACCOUNTANT, CREATE, { input: { paymentDate: PAY_ON, ...input } })).toBe(
      reason,
    );

    held.onHold = false;
    const batch = await create(input);
    held.onHold = true;
    expect(await refusal(ACCOUNTANT, MAKE_FILE, { id: batch.id })).toBe(reason);
    const before = paymentsTo(PRINTER).length;
    expect(await post(batch.id)).toMatchObject({
      status: 'DRAFT',
      items: [
        {
          error:
            'NetSuite has BILL-44 on payment hold, and takes no payment for it. Take the hold off there and send again',
        },
      ],
    });
    expect(paymentsTo(PRINTER)).toHaveLength(before);

    held.onHold = false;
    expect(await post(batch.id)).toMatchObject({ status: 'POSTED', items: [{ error: null }] });
  });

  it('pays an employee the line of a journal entry that is theirs', async () => {
    const { id } = netSuite.add({
      type: 'Journal',
      number: 'ENTRY-1',
      date: '2026-07-10',
      subsidiary: '2',
      currency: '5',
      status: 'Approved for Posting',
      posted: true,
      lines: [
        { line: 0, account: '62', amount: 300 },
        { line: 1, account: '21', amount: -200, entity: ALPHA, unpaid: 200 },
        { line: 2, account: '21', amount: -100, entity: BRAVO, unpaid: 100 },
      ],
    });
    const batch = await create({ name: 'masav-entry', items: [{ payableId: `${id}:1` }] });
    expect(batch.items).toEqual([
      expect.objectContaining({ type: 'JOURNAL_ENTRY', entityName: 'Alpha Example', open: 200 }),
    ]);
    expect((await post(batch.id)).status).toBe('POSTED');
    expect(paymentsTo(ALPHA).at(-1)!.body).toMatchObject({
      apAcct: { id: '21' },
      apply: { items: [{ doc: { id }, line: 1, apply: true, amount: 200 }] },
    });
    // it still owes the other employee
    expect((await openPayables()).get('ENTRY-1')).toMatchObject({
      id: `${id}:2`,
      entityName: 'Bravo Example',
      open: 100,
    });
  });

  it('does not pay an employee again who already got the money, and lets NetSuite know', async () => {
    const paper = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-07-12',
      amount: { raw: 80, currency: 'ILS' },
      merchant: 'Example Paper',
    });
    const [sent] = await send([paper]);
    const waiting = await create({
      name: 'masav-before-salary',
      items: [{ payableId: (await openPayables()).get(sent!.number!)!.id }],
    });
    await execute(
      ACCOUNTANT,
      `mutation { markEmployeeExpensesPaid(ids: ["${paper}"], paidAt: "2026-07-20") { id } }`,
    );
    expect(await refusal(ACCOUNTANT, MAKE_FILE, { id: waiting.id })).toBe(
      'Alpha Example already got back money that is in this batch, so cancel the batch and create a new one',
    );
    await execute(ACCOUNTANT, CANCEL, { id: waiting.id });

    const payable = (await openPayables()).get(sent!.number!)!;
    expect(payable).toMatchObject({ open: 80, problems: ['ALREADY_PAID'] });
    const items = [{ payableId: payable.id }];
    expect(
      await refusal(ACCOUNTANT, CREATE, {
        input: { name: 'masav-twice', paymentDate: PAY_ON, items },
      }),
    ).toBe(
      'Alpha Example already got this money back, so put it in a batch that is paid another way, which only tells NetSuite about it',
    );
    const batch = await create({
      name: 'paid-with-salary',
      method: 'OTHER',
      paymentDate: '2026-07-20',
      items,
    });
    expect((await post(batch.id)).status).toBe('POSTED');
    expect((await openPayables()).has(sent!.number!)).toBe(false);
    expect(await statusOf(paper)).toEqual({ status: 'PAID', paidAt: '2026-07-20' });
  });

  it('makes no bank file for what NetSuite does not owe any more', async () => {
    const late = bill('BILL-8', PRINTER, 60);
    const batch = await create({ name: 'masav-late', items: [{ payableId: `${late.id}:0` }] });
    netSuite.pay(late.id, '2026-07-30');
    expect(await refusal(ACCOUNTANT, MAKE_FILE, { id: batch.id })).toBe(
      'What is owed to Example Printer in NetSuite is now less than this batch pays, so cancel the batch and create a new one',
    );
    await execute(ACCOUNTANT, CANCEL, { id: batch.id });
  });

  it('keeps others from a batch while NetSuite is told about it', async () => {
    const { id } = bill('BILL-9', PRINTER, 60);
    const batch = await create({ name: 'masav-busy', items: [{ payableId: `${id}:0` }] });
    const refusals: string[] = [];
    netSuite.onWrite = async () => {
      netSuite.onWrite = () => {};
      const again = `mutation ($id: UUID!) { postNetSuitePaymentBatch(id: $id) { status } }`;
      for (const mutation of [CANCEL, again, MAKE_FILE]) {
        refusals.push(await refusal(ACCOUNTANT, mutation, { id: batch.id }));
      }
    };
    const before = paymentsTo(PRINTER).length;
    expect((await post(batch.id)).status).toBe('POSTED');
    const busy =
      'NetSuite is being told about this payment batch at this moment, so try again in a few minutes';
    expect(refusals).toEqual([busy, busy, busy]);
    expect(paymentsTo(PRINTER)).toHaveLength(before + 1);
  });

  it('finds a payment that NetSuite made although its answer was lost', async () => {
    const { id } = bill('BILL-10', PRINTER, 60);
    const batch = await create({ name: 'masav-lost', items: [{ payableId: `${id}:0` }] });
    const before = paymentsTo(PRINTER).length;
    const paymentArrives = netSuite.loseNextAnswer('vendorPayment');
    expect(await post(batch.id)).toMatchObject({
      status: 'DRAFT',
      items: [{ error: UNANSWERED, paymentUrl: null }],
    });
    // it may still arrive, so what it pays is not free to be paid again
    expect(await refusal(ACCOUNTANT, CANCEL, { id: batch.id })).toBe(MAY_STILL_ARRIVE);
    paymentArrives();
    expect(await post(batch.id)).toMatchObject({
      status: 'POSTED',
      items: [{ error: null, paymentUrl: expect.stringContaining('/vendpymt.nl?id=') }],
    });
    expect(paymentsTo(PRINTER)).toHaveLength(before + 1);
  });

  it('finds a payment that arrives while it looks what is open', async () => {
    const { id } = bill('BILL-45', PRINTER, 60);
    const batch = await create({ name: 'masav-arriving', items: [{ payableId: `${id}:0` }] });
    const paymentArrives = netSuite.loseNextAnswer('vendorPayment');
    await post(batch.id);
    netSuite.onRead = what => {
      if (what.includes("a.accttype = 'AcctPay'")) {
        netSuite.onRead = () => {};
        paymentArrives();
      }
    };
    expect(await post(batch.id)).toMatchObject({
      status: 'POSTED',
      items: [{ error: null, paymentUrl: expect.any(String) }],
    });
  });

  it('does not cancel a payment that NetSuite has after all', async () => {
    const { id } = bill('BILL-11', PRINTER, 60);
    const batch = await create({ name: 'masav-gateway', items: [{ payableId: `${id}:0` }] });
    // the gateway in front of NetSuite gave up, and NetSuite did not
    const paymentArrives = netSuite.loseNextAnswer('vendorPayment', 502);
    expect(await post(batch.id)).toMatchObject({
      items: [{ error: 'NetSuite API returned status 502', paymentUrl: null }],
    });
    expect(await refusal(ACCOUNTANT, CANCEL, { id: batch.id })).toBe(MAY_STILL_ARRIVE);
    paymentArrives();
    expect(await cancel(batch.id)).toMatchObject({
      status: 'POSTED',
      items: [{ error: null, paymentUrl: expect.stringContaining('/vendpymt.nl?id=') }],
    });
    expect((await openPayables()).has('BILL-11')).toBe(false);
  });

  it('gives up a payment that never arrived, once it cannot arrive any more', async () => {
    const lost = bill('BILL-12', PRINTER, 60);
    const batch = await create({ name: 'masav-never', items: [{ payableId: `${lost.id}:0` }] });
    netSuite.loseNextAnswer('vendorPayment');
    await post(batch.id);
    // an attempt that cannot see what is open, or look for it, changes nothing about that
    for (const query of ["a.accttype = 'AcctPay'", 't.externalid IN']) {
      netSuite.onRead = what => (what.includes(query) ? outOfOrder() : undefined);
      expect(
        await refusal(ACCOUNTANT, `mutation { postNetSuitePaymentBatch(id: "${batch.id}") { id } }`),
      ).toBe('NetSuite API returned status 500');
    }
    netSuite.onRead = () => {};
    expect(await stored(batch.id)).toMatchObject({ status: 'DRAFT', items: [{ error: UNANSWERED }] });
    expect(await refusal(ACCOUNTANT, CANCEL, { id: batch.id })).toBe(MAY_STILL_ARRIVE);

    const minutesPass = (minutes: number) =>
      rows(
        `UPDATE ${qualifyTable('netsuite_payment_batch_items')}
         SET unanswered_at = unanswered_at - make_interval(mins => $2) WHERE batch_id = $1`,
        [batch.id, minutes],
      );
    await minutesPass(9);
    // nor does one that sends nothing begin the wait again
    lost.onHold = true;
    expect(await post(batch.id)).toMatchObject({
      items: [{ error: expect.stringContaining('on payment hold') }],
    });
    lost.onHold = false;
    expect(await refusal(ACCOUNTANT, CANCEL, { id: batch.id })).toBe(MAY_STILL_ARRIVE);
    await minutesPass(2);
    expect(await cancel(batch.id)).toMatchObject({ status: 'CANCELLED' });
    expect((await openPayables()).get('BILL-12')).toMatchObject({ open: 60, batchName: null });
  });

  it('gives up the rest of a batch, and leaves the payments that NetSuite has', async () => {
    const [good, bad] = [bill('BILL-13', CATERER, 100), bill('BILL-14', PRINTER, 70)];
    const batch = await create({
      name: 'masav-rest',
      items: [good, bad].map(({ id }) => ({ payableId: `${id}:0`, withholdingRate: 0 })),
    });
    // somebody paid the second one in NetSuite in the meantime
    netSuite.onWrite = externalId => {
      if (externalId.includes(`-${CATERER}-`)) {
        netSuite.onWrite = () => netSuite.refuseNext('vendorPayment', 'Nothing is owed.');
      }
    };
    expect(await post(batch.id)).toMatchObject({ status: 'DRAFT' });
    netSuite.onWrite = () => {};
    expect(await cancel(batch.id)).toMatchObject({
      status: 'POSTED',
      items: [
        { entityName: 'Example Caterer', error: null, paymentUrl: expect.any(String) },
        {
          entityName: 'Example Printer',
          error: expect.stringContaining('Nothing is owed.'),
          paymentUrl: null,
        },
      ],
    });
    const open = await openPayables();
    expect(open.has('BILL-13')).toBe(false);
    expect(open.get('BILL-14')).toMatchObject({ open: 70, batchName: null, problems: [] });
  });

  it('does not take a payment that was voided in NetSuite for one', async () => {
    const [voided, refused] = [bill('BILL-15', CATERER, 100), bill('BILL-16', PRINTER, 70)];
    const batch = await create({
      name: 'masav-voided',
      items: [voided, refused].map(({ id }) => ({ payableId: `${id}:0`, withholdingRate: 0 })),
    });
    const paymentArrives = netSuite.loseNextAnswer('vendorPayment');
    netSuite.onWrite = externalId => {
      if (externalId.includes(`-${PRINTER}-`)) {
        netSuite.refuseNext('vendorPayment', 'The period is closed.');
      }
    };
    await post(batch.id);
    paymentArrives();
    const payment = [...netSuite.transactions.values()].findLast(({ type }) => type === 'VendPymt')!;
    netSuite.void(payment.id);
    const before = netSuite.writes.length;
    expect(await post(batch.id)).toMatchObject({
      status: 'DRAFT',
      items: [
        {
          entityName: 'Example Caterer',
          error:
            'This payment was voided in NetSuite. Give up the rest of this batch here, and pay it in a new one',
          paymentUrl: null,
        },
        { entityName: 'Example Printer', error: expect.stringContaining('The period is closed.') },
      ],
    });
    netSuite.onWrite = () => {};
    // only the other one was sent again
    expect(netSuite.writes).toHaveLength(before);
    expect(await cancel(batch.id)).toMatchObject({ status: 'CANCELLED' });
    expect((await openPayables()).get('BILL-15')).toMatchObject({ open: 100, batchName: null });
  });

  it('cancels a batch whose payments were all voided or deleted in NetSuite', async () => {
    const bills = ['BILL-17', 'BILL-18'].map(number => bill(number, CATERER, 100));
    const left = bill('BILL-19', PRINTER, 70);
    const euros = bill('BILL-20', CLOUD, 30, '1');
    const batch = await create({
      name: 'other-voided',
      method: 'OTHER',
      items: [...bills, left, euros].map(({ id }) => ({ payableId: `${id}:0`, withholdingRate: 0 })),
    });
    netSuite.onWrite = externalId => {
      if (externalId.includes(`-${PRINTER}-`)) {
        netSuite.refuseNext('vendorPayment', 'The period is closed.');
      }
    };
    const posted = await post(batch.id);
    netSuite.onWrite = () => {};
    expect(posted.items.filter(({ paymentUrl }) => !!paymentUrl)).toHaveLength(3);
    const [toCaterer, toCloud] = [CATERER, CLOUD].map(
      vendor =>
        [...netSuite.transactions.values()].findLast(
          ({ type, entity }) => type === 'VendPymt' && entity === vendor,
        )!,
    );
    netSuite.void(toCaterer!.id);
    netSuite.void(toCloud!.id);
    netSuite.transactions.delete(toCloud!.id);
    expect(await cancel(batch.id)).toMatchObject({ status: 'CANCELLED' });
    const open = await openPayables();
    expect(open.get('BILL-17')).toMatchObject({ open: 100, problems: [] });
    expect(open.get('BILL-19')).toMatchObject({ open: 70, problems: [] });
  });

  it('tells NetSuite about one batch at a time', async () => {
    const batches: Batch[] = [];
    for (const number of ['BILL-21', 'BILL-22']) {
      const { id } = bill(number, PRINTER, 60);
      batches.push(await create({ name: `masav-${number}`, items: [{ payableId: `${id}:0` }] }));
    }
    const [first, second] = batches as [Batch, Batch];
    let refused = '';
    netSuite.onWrite = async () => {
      netSuite.onWrite = () => {};
      refused = await refusal(
        ACCOUNTANT,
        `mutation { postNetSuitePaymentBatch(id: "${second.id}") { id } }`,
      );
    };
    expect(await post(first.id)).toMatchObject({ status: 'POSTED' });
    expect(refused).toBe(
      'NetSuite is being told about the payment batch "masav-BILL-21" at this moment, so try again in a few minutes',
    );
    expect(await post(second.id)).toMatchObject({ status: 'POSTED' });
  });

  it('has a batch as paid also when the expenses in it cannot be read afterwards', async () => {
    const tape = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-07-13',
      amount: { raw: 25, currency: 'ILS' },
      merchant: 'Example Tape',
    });
    const [sent] = await send([tape]);
    const batch = await create({
      name: 'masav-tape',
      items: [{ payableId: (await openPayables()).get(sent!.number!)!.id }],
    });
    netSuite.onRead = what =>
      what.includes("accountinglinetype = 'ACCOUNTSPAYABLE'") ? outOfOrder() : undefined;
    expect(await post(batch.id)).toMatchObject({ status: 'POSTED', items: [{ error: null }] });
    netSuite.onRead = () => {};
    expect((await statusOf(tape)).status).toBe('APPROVED');
    await execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { paid } }`);
    expect(await statusOf(tape)).toEqual({ status: 'PAID', paidAt: PAY_ON });
  });

  it('knows when an entry that Accounter sent is due, which NetSuite has no field for', async () => {
    await saveSettings({ expenseTarget: 'JOURNAL_ENTRY', dueRule: 'NEXT_MONTH_DAY', dueValue: 9 });
    const stapler = await approvedExpense({
      typeId: types.get('Office supplies'),
      date: '2026-05-26',
      amount: { raw: 60, currency: 'ILS' },
      merchant: 'Example Staplers',
    });
    const [entry] = await send([stapler]);
    await saveSettings({ expenseTarget: 'EXPENSE_REPORT' });
    const { number, dueDate } = entry!;
    expect(dueDate).toBe('2026-06-09');

    const dueBy = async (day: string) => {
      const { netSuiteOpenPayables } = await execute<{
        netSuiteOpenPayables: Array<{ number: string; date: string; dueDate: string | null }>;
      }>(ACCOUNTANT, `{ netSuiteOpenPayables(dueBy: "${day}") { number date dueDate } }`);
      return netSuiteOpenPayables;
    };
    expect((await dueBy('2026-06-08')).map(payable => payable.number)).not.toContain(number);
    expect(await dueBy('2026-06-09')).toContainEqual({ number, date: '2026-05-26', dueDate });
    // the most urgent first, by the day each is due
    const days = (await dueBy('2026-12-31')).map(payable => payable.dueDate ?? payable.date);
    expect(days).toEqual(days.toSorted());
  });

  it('posts a long batch in parts, and comes back to what was refused at the end', async () => {
    const ids = [CATERER, PRINTER, COURIER].map(
      (vendor, index) => `${bill(`LONG-${index}`, vendor, 100).id}:0`,
    );
    const batch = await create({
      name: 'long-may',
      method: 'OTHER',
      items: ids.map(payableId => ({ payableId, withholdingRate: 0 })),
    });
    const progress = ({ status, items }: Batch) => ({
      status,
      paid: items.filter(({ paymentUrl }) => paymentUrl).length,
      refused: items.filter(({ error }) => error).length,
    });
    await withSlowWrites(async () => {
      netSuite.refuseNext('vendorPayment', 'The period is closed.');
      expect(progress(await post(batch.id))).toEqual({ status: 'DRAFT', paid: 0, refused: 1 });
      expect(progress(await post(batch.id))).toEqual({ status: 'DRAFT', paid: 1, refused: 1 });
      expect(progress(await post(batch.id))).toEqual({ status: 'DRAFT', paid: 2, refused: 1 });
      expect(progress(await post(batch.id))).toEqual({ status: 'POSTED', paid: 3, refused: 0 });
    });
  });

  it('lets go of a cancelled batch, and keeps the name of each batch its own', async () => {
    const payables = await openPayables();
    const items = [{ payableId: payables.get('BILL-7')!.id }];
    const batch = await create({ name: 'masav-march', items });
    const { cancelNetSuitePaymentBatch } = await execute<{ cancelNetSuitePaymentBatch: Batch }>(
      ACCOUNTANT,
      `mutation { cancelNetSuitePaymentBatch(id: "${batch.id}") { status } }`,
    );
    expect(cancelNetSuitePaymentBatch.status).toBe('CANCELLED');
    expect(
      await refusal(ACCOUNTANT, `mutation { postNetSuitePaymentBatch(id: "${batch.id}") { id } }`),
    ).toBe('This payment batch was cancelled');
    expect((await openPayables()).get('BILL-7')).toMatchObject({ batchName: null, problems: [] });
    expect(
      await refusal(ACCOUNTANT, CREATE, {
        input: { name: 'masav-march', paymentDate: PAY_ON, items },
      }),
    ).toBe('There is already a payment batch named "masav-march"');

    const { netSuitePaymentBatches } = await execute<{ netSuitePaymentBatches: Batch[] }>(
      ACCOUNTANT,
      `{ netSuitePaymentBatches { name status } }`,
    );
    expect(netSuitePaymentBatches).toEqual(
      expect.arrayContaining([
        { name: 'masav-january', status: 'POSTED' },
        { name: 'masav-february', status: 'POSTED' },
        { name: 'masav-march', status: 'CANCELLED' },
      ]),
    );
  });

  it('records a wire transfer in another currency without a file', async () => {
    const payables = await openPayables();
    const batch = await create({
      name: 'wire-april',
      method: 'OTHER',
      paymentDate: '2026-08-01',
      items: [{ payableId: payables.get('BILL-5')!.id }],
    });
    expect(batch.totals).toEqual([{ currency: 'USD', amount: 300, withheld: 0 }]);
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { createNetSuitePaymentFile(id: "${batch.id}") { id } }`,
      ),
    ).toBe('This batch is not paid with a MASAV file');
    expect((await post(batch.id)).status).toBe('POSTED');
    expect(paymentsTo(CLOUD).at(-1)!.body).toMatchObject({
      currency: { id: '1' },
      tranDate: '2026-08-01',
    });
  });
});

describe('the travel report', () => {
  const TRAVEL_RECORD = '950';

  type Report = {
    trips: Array<Record<string, unknown> & { id: string }>;
    events: Array<{ name: string; tripIds: string[] }>;
    lines: Array<Record<string, unknown> & { memo: string }>;
  };

  const report = async (wholeTrips = false): Promise<Report> => {
    const { netSuiteTravelReport } = await execute<{ netSuiteTravelReport: Report }>(
      ACCOUNTANT,
      `query ($wholeTrips: Boolean) {
        netSuiteTravelReport(
          fromDate: "2026-11-01", toDate: "2026-11-30", wholeTrips: $wholeTrips
        ) {
          trips {
            id name employeeName destination fromDate toDate comments businessTripId
            excess { raw currency } excessProblem
          }
          events { name tripIds }
          lines {
            tripId employeeName isMissingTrip transactionType transactionNumber date entityName
            accountNumber accountName memo debit credit booksCurrency amount currency exchangeRate
            subsidiaryName netSuiteUrl
          }
        }
      }`,
      { wholeTrips },
    );
    return netSuiteTravelReport;
  };

  const summaryOf = ({ lines }: Report) =>
    lines.map(({ memo, employeeName, debit, tripId, isMissingTrip }) => [
      memo,
      employeeName,
      debit,
      tripId,
      isMissingTrip,
    ]);

  beforeAll(() => {
    netSuite.travelRecords.set(TRAVEL_RECORD, {
      id: TRAVEL_RECORD,
      name: 'DanaE081126',
      employee: DANA,
      countryname: 'Germany',
      city: 'Berlin',
      fromdate: '2026-11-08',
      todate: '2026-11-11',
      comments: 'Example fair',
    });
    const owed = { account: '21', entity: DANA };
    netSuite.add({
      type: 'VendBill',
      number: 'INV-90',
      date: '2026-10-05',
      entity: '700',
      subsidiary: '2',
      currency: '5',
      status: 'Open',
      posted: true,
      lines: [
        { line: 0, account: '20', amount: -2000, unpaid: 2000, entity: '700' },
        { line: 1, account: '61', amount: 2000, travel: TRAVEL_RECORD, memo: 'Flight' },
      ],
    });
    netSuite.add({
      type: 'ExpRept',
      number: 'EXP200',
      date: '2026-11-15',
      entity: DANA,
      subsidiary: '2',
      currency: '4',
      exchangeRate: 4,
      status: 'Approved by Accounting',
      posted: true,
      lines: [
        { line: 1, account: '60', amount: 250, entity: DANA, travel: TRAVEL_RECORD, memo: 'Hotel' },
        { line: 2, account: '63', amount: 20, entity: DANA, memo: 'Lunch' },
        { line: 3, account: '60', amount: 75, entity: DANA, memo: 'Hotel, no trip chosen' },
        { line: 4, ...owed, amount: -345, unpaid: 345 },
      ],
      expenseItems: [
        {
          line: 1,
          expensedate: '2026-11-08',
          category: { id: '1', refName: 'Hotel' },
          amount: 250,
          foreignamount: 250,
          exchangerate: 1,
          currency: { id: '4', refName: 'Euro' },
          memo: 'Hotel',
          custcol_il_travel: { id: TRAVEL_RECORD },
        },
      ],
    });
    netSuite.add({
      type: 'Journal',
      number: 'JE90',
      date: '2026-11-20',
      subsidiary: '2',
      currency: '5',
      status: 'Approved for Posting',
      posted: true,
      lines: [
        { line: 0, account: '62', amount: 40, memo: 'Pens' },
        { line: 1, account: '21', amount: -40, unpaid: 40, entity: BRAVO },
      ],
    });
  });

  it('lists what trips and employees cost, and what has no trip although it should', async () => {
    const own = await report();
    expect(own.trips).toEqual([
      {
        id: TRAVEL_RECORD,
        name: 'DanaE081126',
        employeeName: 'Dana Example',
        destination: 'Germany, Berlin',
        fromDate: '2026-11-08',
        toDate: '2026-11-11',
        comments: 'Example fair',
        businessTripId: null,
        excess: null,
        excessProblem: null,
      },
    ]);
    expect(own.events).toEqual([{ name: 'Example fair', tripIds: [TRAVEL_RECORD] }]);
    expect(summaryOf(own)).toEqual([
      ['Hotel', 'Dana Example', 1000, TRAVEL_RECORD, false],
      ['Lunch', 'Dana Example', 80, null, false],
      ['Hotel, no trip chosen', 'Dana Example', 300, null, true],
      ['Pens', 'Bravo Example', 40, null, false],
    ]);
    expect(own.lines[0]).toMatchObject({
      transactionType: 'Expense Report',
      transactionNumber: 'EXP200',
      accountNumber: '6000',
      booksCurrency: 'ILS',
      amount: 250,
      currency: 'EUR',
      exchangeRate: 4,
      subsidiaryName: 'Example Israel',
      netSuiteUrl: expect.stringContaining('/exprept.nl?id='),
    });
  });

  it('takes whole trips when asked to, also what was booked before', async () => {
    expect(summaryOf(await report(true))[0]).toEqual([
      'Flight',
      'Dana Example',
      2000,
      TRAVEL_RECORD,
      false,
    ]);
  });

  it('has the excess expenses of a trip once it is in Accounter', async () => {
    await execute(
      ACCOUNTANT,
      `mutation { importNetSuiteExpenses(fromDate: "2026-10-01", toDate: "2026-11-30") { id } }`,
    );
    const [trip] = (await report()).trips;
    expect(trip).toMatchObject({ businessTripId: expect.any(String) });
    // NetSuite does not say in which class they flew, so a person has to add it
    expect([trip!.excess, trip!.excessProblem]).toEqual([
      null,
      'A flight of this trip has no class yet',
    ]);
  });

  it('is an Excel file too', async () => {
    const { netSuiteTravelReportXlsx } = await execute<{
      netSuiteTravelReportXlsx: { fileName: string; encodedContent: string };
    }>(
      ACCOUNTANT,
      `{ netSuiteTravelReportXlsx(fromDate: "2026-11-01", toDate: "2026-11-30") {
        fileName encodedContent
      } }`,
    );
    expect(netSuiteTravelReportXlsx.fileName).toBe('travel_2026-11-01_2026-11-30.xlsx');
    const workbook = readWorkbook(
      Buffer.from(netSuiteTravelReportXlsx.encodedContent, 'base64'),
    );
    const rowsOf = (sheet: string, group: string) =>
      workbook[sheet]!.map(row => [row[group], row.Account, row.Memo, row.Debit, row.Balance]);
    expect(rowsOf('By trip', 'Travel ID')).toEqual([
      ['DanaE081126', '6000', 'Hotel', 1000, 1000],
      ['Total - DanaE081126', null, null, 1000, 1000],
      ['Unassigned', '6000', 'Hotel, no trip chosen', 300, 300],
      ['Total - Unassigned', null, null, 300, 300],
    ]);
    expect(rowsOf('By event', 'Event')).toEqual([
      ['Example fair', '6000', 'Hotel', 1000, 1000],
      ['Total - Example fair', null, null, 1000, 1000],
      ['Unassigned', '6000', 'Hotel, no trip chosen', 300, 300],
      ['Total - Unassigned', null, null, 300, 300],
    ]);
    expect(rowsOf('By employee', 'Employee')).toEqual([
      ['Bravo Example', '6020', 'Pens', 40, 40],
      ['Total - Bravo Example', null, null, 40, 40],
      ['Dana Example', '6000', 'Hotel', 1000, 1000],
      ['Dana Example', '6030', 'Lunch', 80, 1080],
      ['Dana Example', '6000', 'Hotel, no trip chosen', 300, 1380],
      ['Total - Dana Example', null, null, 1380, 1380],
    ]);
    expect(workbook.Trips).toEqual([
      expect.objectContaining({
        'Travel ID': 'DanaE081126',
        Destination: 'Germany, Berlin',
        Event: 'Example fair',
        'Cost in the period': 1000,
        'Excess expenses of the whole trip (ILS)': null,
        'Why there is no excess amount': expect.any(String),
      }),
    ]);
  });

  it('refuses a range that is the wrong way round or longer than a year', async () => {
    const query = (from: string, to: string) =>
      `{ netSuiteTravelReport(fromDate: "${from}", toDate: "${to}") { id } }`;
    expect(await refusal(ACCOUNTANT, query('2026-11-30', '2026-11-01'))).toBe(
      'The start date is after the end date',
    );
    expect(await refusal(ACCOUNTANT, query('2025-01-01', '2026-11-01'))).toBe(
      'A travel report covers at most 366 days',
    );
  });
});

describe('charging a trip to another company of the group', () => {
  const HOLDINGS = '1';
  const ISRAEL = '2';
  const OWED_BY_GROUP = '90';
  const OWED_TO_GROUP = '91';
  type Charge = Document & { chargedCompanyName: string | null };
  let tripId: string;

  const SAVE_COMPANY = `mutation ($input: NetSuiteGroupCompanyInput!) {
    saveNetSuiteGroupCompany(input: $input) {
      groupCompanies { id name currency receivableAccountId payableAccountId }
    }
  }`;
  const chooseAccounts = (
    accounts: { receivableAccountId?: string | null; payableAccountId?: string | null },
    subsidiaryId = HOLDINGS,
  ) =>
    execute<{ saveNetSuiteGroupCompany: { groupCompanies: unknown[] } }>(ACCOUNTANT, SAVE_COMPANY, {
      input: { subsidiaryId, ...accounts },
    });
  const BOTH_ACCOUNTS = { receivableAccountId: OWED_BY_GROUP, payableAccountId: OWED_TO_GROUP };

  const CHARGE = `${DOCUMENT} mutation ($id: UUID!, $to: ID!, $who: [UUID!]) {
    chargeBusinessTripToCompany(businessTripId: $id, subsidiaryId: $to, employeeIds: $who) {
      ...Document chargedCompanyId chargedCompanyName
    }
  }`;
  const charge = async (who?: string[], to = HOLDINGS): Promise<Charge[]> => {
    const { chargeBusinessTripToCompany } = await execute<{
      chargeBusinessTripToCompany: Charge[];
    }>(ACCOUNTANT, CHARGE, { id: tripId, to, who });
    return chargeBusinessTripToCompany.toSorted((a, b) =>
      a.employeeName.localeCompare(b.employeeName),
    );
  };
  const refusedCharge = () => refusal(ACCOUNTANT, CHARGE, { id: tripId, to: HOLDINGS });
  const SEND_EXCESS = `${DOCUMENT} mutation ($id: UUID!) {
    sendExcessExpensesToNetSuite(businessTripId: $id) { ...Document }
  }`;
  const sendExcess = async () =>
    (
      await execute<{ sendExcessExpensesToNetSuite: Document[] }>(ACCOUNTANT, SEND_EXCESS, {
        id: tripId,
      })
    ).sendExcessExpensesToNetSuite;
  const refusedExcess = () => refusal(ACCOUNTANT, SEND_EXCESS, { id: tripId });

  /** What each trip costs this business in NetSuite, and what the report says of its entry */
  const trips = async ({ wholeTrips = false, month = '2026-08' } = {}) => {
    const { netSuiteTravelReport } = await execute<{
      netSuiteTravelReport: {
        trips: Array<{
          id: string;
          employeeName: string;
          travellerId: string;
          chargeDocument: { number: string; chargedCompanyName: string } | null;
          isChargeOutdated: boolean;
        }>;
        lines: Array<{ tripId: string | null; debit: number; credit: number }>;
      };
    }>(
      ACCOUNTANT,
      `query ($wholeTrips: Boolean) {
        netSuiteTravelReport(
          fromDate: "${month}-01", toDate: "${month}-30", wholeTrips: $wholeTrips
        ) {
          trips {
            id employeeName travellerId chargeDocument { number chargedCompanyName } isChargeOutdated
          }
          lines { tripId debit credit }
        }
      }`,
      { wholeTrips },
    );
    const { trips: ofReport, lines } = netSuiteTravelReport;
    return ofReport
      .map(({ id, ...trip }) => ({
        ...trip,
        cost: lines
          .filter(line => line.tripId === id)
          .reduce((sum, { debit, credit }) => sum + debit - credit, 0),
      }))
      .toSorted((a, b) => a.employeeName.localeCompare(b.employeeName));
  };
  const linesOf = ({ body }: { body: Record<string, unknown> }) =>
    (body.line as { items: Array<Record<string, unknown>> }).items;
  const entries = () =>
    [...netSuite.transactions.values()].filter(({ memo }) =>
      memo?.endsWith('Example summit, charged to Example Holdings'),
    );

  beforeAll(async () => {
    const { insertBusinessTrip } = await execute<{ insertBusinessTrip: string }>(
      ACCOUNTANT,
      `mutation { insertBusinessTrip(fields: { name: "Example summit", destinationCode: "USA" }) }`,
    );
    tripId = insertBusinessTrip;
    for (const attendeeId of [WORKER_A, WORKER_B]) {
      await execute(
        ACCOUNTANT,
        `mutation { insertBusinessTripAttendee(fields: {
          businessTripId: "${tripId}", attendeeId: "${attendeeId}",
          arrivalDate: "2026-08-10", departureDate: "2026-08-12"
        }) }`,
      );
    }
  });

  it('knows the other companies, and the accounts that book what they owe', async () => {
    const { netSuiteSettings } = await execute<{ netSuiteSettings: unknown }>(
      ACCOUNTANT,
      `{ netSuiteSettings {
        groupCompanies { id name currency receivableAccountId payableAccountId }
      } }`,
    );
    const holdings = { id: HOLDINGS, name: 'Example Holdings', currency: 'USD' };
    expect(netSuiteSettings).toEqual({
      groupCompanies: [{ ...holdings, receivableAccountId: null, payableAccountId: null }],
    });

    const refused = (input: Record<string, unknown>) => refusal(ACCOUNTANT, SAVE_COMPANY, { input });
    const unknown =
      'One of the choices is not in your NetSuite account, so refresh the lists and choose again';
    expect(await refused({ subsidiaryId: '99' })).toBe(unknown);
    expect(await refused({ subsidiaryId: HOLDINGS, payableAccountId: '999' })).toBe(unknown);
    expect(await refused({ subsidiaryId: ISRAEL })).toBe(
      'Choose another company than the one whose books these are',
    );
    expect(await refused({ subsidiaryId: HOLDINGS, receivableAccountId: '60' })).toBe(
      'What companies owe each other goes on a receivable or payable account, or on another account of assets or liabilities',
    );

    const chosen = (accounts: object) => ({
      saveNetSuiteGroupCompany: { groupCompanies: [{ ...holdings, ...accounts }] },
    });
    expect(await chooseAccounts({ receivableAccountId: OWED_BY_GROUP })).toEqual(
      chosen({ receivableAccountId: OWED_BY_GROUP, payableAccountId: null }),
    );
    expect(await refusedCharge()).toBe(
      'Choose the accounts for charging Example Holdings in the NetSuite settings first',
    );
    // the other one stays as it is, and null clears one
    expect(await chooseAccounts({ payableAccountId: OWED_TO_GROUP })).toEqual(chosen(BOTH_ACCOUNTS));
    expect(await chooseAccounts({ receivableAccountId: null })).toEqual(
      chosen({ receivableAccountId: null, payableAccountId: OWED_TO_GROUP }),
    );
    await chooseAccounts(BOTH_ACCOUNTS);
    expect(await refusal(ACCOUNTANT, CHARGE, { id: tripId, to: ISRAEL })).toBe(
      'Choose another company than the one whose books these are',
    );
  });

  it('has nothing to charge while the trip has no costs in NetSuite', async () => {
    expect(await charge()).toEqual([]);
    expect(entries()).toEqual([]);
  });

  it('takes the costs of each traveller out of these books, and puts them in the others', async () => {
    const hotel = await approvedExpense({
      typeId: types.get('Hotel'),
      businessTripId: tripId,
      date: '2026-08-11',
      amount: { raw: 300, currency: 'USD' },
      merchant: 'Example Summit Hotel',
      nights: 1,
    });
    const taxi = await approvedExpense(
      {
        typeId: types.get('Taxi and public transport'),
        businessTripId: tripId,
        date: '2026-08-10',
        amount: { raw: 100, currency: 'ILS' },
      },
      WORKER_B,
    );
    await send([hotel, taxi]);

    const charges = await charge();
    expect(charges).toEqual([
      expect.objectContaining({
        recordType: 'INTERCOMPANY_ENTRY',
        purpose: 'RECHARGE',
        employeeName: 'Alpha Example',
        businessTripName: 'Example summit',
        date: '2026-08-11',
        dueDate: null,
        total: { raw: 1050, currency: 'ILS' },
        open: null,
        syncState: 'SYNCED',
        error: null,
        netSuiteUrl: expect.stringContaining('/journal.nl?id='),
        expenses: [],
        chargedCompanyId: HOLDINGS,
        chargedCompanyName: 'Example Holdings',
      }),
      expect.objectContaining({ employeeName: 'Bravo Example', total: { raw: 100, currency: 'ILS' } }),
    ]);

    const [write] = netSuite.writes.filter(
      ({ type, body }) =>
        type === 'advintercompanyjournalentry' && String(body.memo).includes('Alpha'),
    );
    expect(write!.body).toMatchObject({
      subsidiary: { id: ISRAEL },
      toSubsidiaries: { items: [{ id: HOLDINGS }] },
      tranDate: '2026-08-11',
      approved: true,
    });
    const memo = 'Trip of Alpha Example, Example summit, charged to Example Holdings';
    const travel = { id: expect.any(String) };
    expect(linesOf(write!)).toEqual([
      {
        lineSubsidiary: { id: ISRAEL },
        account: { id: '60' },
        credit: 1050,
        memo,
        custcol_il_travel: travel,
      },
      // the account is marked for elimination, so NetSuite wants to know the other company
      {
        lineSubsidiary: { id: ISRAEL },
        account: { id: OWED_BY_GROUP },
        debit: 1050,
        dueToFromSubsidiary: { id: HOLDINGS },
        memo,
      },
      {
        lineSubsidiary: { id: HOLDINGS },
        account: { id: '60' },
        debit: 1050,
        memo,
        custcol_il_travel: travel,
      },
      // and this one is not, where NetSuite refuses it
      { lineSubsidiary: { id: HOLDINGS }, account: { id: OWED_TO_GROUP }, credit: 1050, memo },
    ]);
  });

  it('leaves a trip that costs nothing here in the travel report', async () => {
    const number = expect.any(String);
    expect(await trips()).toEqual([
      {
        employeeName: 'Alpha Example',
        travellerId: WORKER_A,
        chargeDocument: { number, chargedCompanyName: 'Example Holdings' },
        isChargeOutdated: false,
        cost: 0,
      },
      {
        employeeName: 'Bravo Example',
        travellerId: WORKER_B,
        chargeDocument: { number, chargedCompanyName: 'Example Holdings' },
        isChargeOutdated: false,
        cost: 0,
      },
    ]);

    const { netSuiteTravelReportXlsx } = await execute<{
      netSuiteTravelReportXlsx: { encodedContent: string };
    }>(
      ACCOUNTANT,
      `{ netSuiteTravelReportXlsx(fromDate: "2026-08-01", toDate: "2026-08-31") {
        encodedContent
      } }`,
    );
    const workbook = readWorkbook(Buffer.from(netSuiteTravelReportXlsx.encodedContent, 'base64'));
    expect(workbook.Trips!.map(row => row['Charged to'])).toEqual([
      'Example Holdings',
      'Example Holdings',
    ]);
  });

  it('says when the trip changed since, and brings the same entry up to date', async () => {
    const [before] = await charge([WORKER_A]);
    const suite = await approvedExpense({
      typeId: types.get('Hotel'),
      businessTripId: tripId,
      date: '2026-08-12',
      amount: { raw: 1000, currency: 'USD' },
      merchant: 'Example Summit Suites',
      nights: 1,
    });
    await send([suite]);
    for (const wholeTrips of [false, true]) {
      expect(
        (await trips({ wholeTrips })).map(({ isChargeOutdated, cost }) => [isChargeOutdated, cost]),
      ).toEqual([
        [true, 3500],
        [false, 0],
      ]);
    }

    // the part above the ceilings goes with the rest, on its own account
    const [moved] = await sendExcess();
    const excess = moved!.total!.raw;
    expect(excess).toBeGreaterThan(0);
    const [after, ...others] = await charge([WORKER_A]);
    expect(others).toEqual([]);
    expect(after).toMatchObject({
      id: before!.id,
      number: before!.number,
      date: '2026-08-12',
      total: { raw: 1050 + 3500 },
      syncState: 'SYNCED',
    });
    expect(
      linesOf(netSuite.writes.at(-1)!)
        .slice(0, 2)
        .map(({ account, credit }) => [account, credit]),
    ).toEqual([
      [{ id: '60' }, 1050 + 3500 - excess],
      [{ id: '69' }, excess],
    ]);
    expect(entries()).toHaveLength(2);
    expect((await trips())[0]).toMatchObject({ isChargeOutdated: false, cost: 0 });
  });

  it('is not brought back in as a cost of the trip', async () => {
    const { importNetSuiteExpenses } = await execute<{ importNetSuiteExpenses: unknown }>(
      ACCOUNTANT,
      `mutation { importNetSuiteExpenses(fromDate: "2026-08-01", toDate: "2026-08-31") {
        companyCostsCreated expensesCreated
      } }`,
    );
    expect(importNetSuiteExpenses).toEqual({ companyCostsCreated: 0, expensesCreated: 0 });
  });

  it('names the customer and the vendor that stand for the companies on such accounts', async () => {
    await chooseAccounts({ receivableAccountId: '30', payableAccountId: '20' });
    const missing =
      'Accounter found no customer of Example Israel in NetSuite that represents Example Holdings. Add one there, or choose an account that is not a receivable one';
    expect(await refusedCharge()).toBe(missing);
    netSuite.partners.push({ kind: 'customer', id: '801', company: HOLDINGS, subsidiary: ISRAEL });
    expect(await refusedCharge()).toBe(
      'Accounter found no vendor of Example Holdings in NetSuite that represents Example Israel. Add one there, or choose an account that is not a payable one',
    );
    netSuite.partners.push({ kind: 'vendor', id: '802', company: ISRAEL, subsidiary: HOLDINGS });
    // a role that may not see customers is told the same
    netSuite.partnersReadable = false;
    expect(await refusedCharge()).toBe(missing);
    netSuite.partnersReadable = true;

    const [entry] = await charge([WORKER_B]);
    expect(entry).toMatchObject({ syncState: 'SYNCED', error: null });
    expect(
      linesOf(netSuite.writes.at(-1)!).map(({ account, entity, dueToFromSubsidiary }) => [
        account,
        entity,
        dueToFromSubsidiary,
      ]),
    ).toEqual([
      [{ id: '63' }, undefined, undefined],
      [{ id: '30' }, { id: '801' }, undefined],
      [{ id: '63' }, undefined, undefined],
      [{ id: '20' }, { id: '802' }, undefined],
    ]);
    await chooseAccounts(BOTH_ACCOUNTS);
  });

  it('sends nothing when the other company cannot use one of the accounts', async () => {
    const hotels = netSuite.accounts.find(({ id }) => id === '60')!;
    hotels.subsidiary = ISRAEL;
    const sent = netSuite.writes.length;
    try {
      expect(await refusedCharge()).toBe(
        'Example Holdings cannot use the account 6000 Travel: Hotels in NetSuite. Add the company to the subsidiaries of that account there, and try again',
      );
    } finally {
      hotels.subsidiary = undefined;
    }
    expect(netSuite.writes).toHaveLength(sent);
  });

  it('makes a new entry after somebody voided the last one', async () => {
    const [before] = await charge([WORKER_B]);
    netSuite.void(entries().find(({ number }) => number === before!.number)!.id);
    const { resendNetSuiteDocument: after } = await execute<{ resendNetSuiteDocument: Document }>(
      ACCOUNTANT,
      `${DOCUMENT} mutation ($id: UUID!) { resendNetSuiteDocument(id: $id) { ...Document } }`,
      { id: before!.id },
    );
    expect(after).toMatchObject({ id: before!.id, syncState: 'SYNCED', total: { raw: 100 } });
    expect(after.number).not.toBe(before!.number);
    expect((await trips())[1]).toMatchObject({
      chargeDocument: { number: after.number },
      isChargeOutdated: false,
      cost: 0,
    });
  });

  it('says that an entry is needless once the trip has no costs any more', async () => {
    const report = [...netSuite.transactions.values()].find(
      ({ type, entity, date }) => type === 'ExpRept' && entity === BRAVO && date === '2026-08-10',
    );
    netSuite.transactions.delete(report!.id);
    const [needless] = await charge([WORKER_B]);
    expect(needless).toMatchObject({
      syncState: 'FAILED',
      error: 'This trip has no costs in NetSuite any more, so delete this journal entry there',
    });
    const remove = `mutation { removeNetSuiteDocument(id: "${needless!.id}") }`;
    expect(await refusal(ACCOUNTANT, remove)).toBe(
      'This document is still in NetSuite, so delete or void it there first',
    );
    const entry = entries().find(({ number }) => number === needless!.number)!;
    netSuite.transactions.delete(entry.id);
    await execute(ACCOUNTANT, remove);
    expect((await trips())[1]).toMatchObject({
      employeeName: 'Bravo Example',
      chargeDocument: null,
      cost: 0,
    });
  });

  it('is closed to employees and to agents', async () => {
    const { errors } = await request(EMPLOYEE, CHARGE, { id: tripId, to: HOLDINGS });
    expect(errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect((await request(ASSISTANT, CHARGE, { id: tripId, to: HOLDINGS })).errors).toHaveLength(1);
  });

  describe('when something came in between', () => {
    const LABS = '3';
    const FAY = '305';
    const month = '2026-09';
    const MEMO = 'Example offsite, charged to';
    /** the people of Accounter behind two more NetSuite employees */
    let dana: string;
    let fay: string;
    /** another person since a merge */
    let bravo = WORKER_B;

    const charged = () =>
      [...netSuite.transactions.values()].filter(({ memo }) => memo?.includes(MEMO));
    const standing = () => charged().filter(({ voided }) => !voided);
    const entryOf = (name: string) =>
      standing().find(({ memo }) => memo?.startsWith(`Trip of ${name}`))!;
    const costs = async () =>
      (await trips({ month })).map(({ employeeName, cost, isChargeOutdated }) => [
        employeeName,
        cost,
        isChargeOutdated,
      ]);
    const chargedTo = async () => {
      const { netSuiteTravelReportXlsx } = await execute<{
        netSuiteTravelReportXlsx: { encodedContent: string };
      }>(
        ACCOUNTANT,
        `{ netSuiteTravelReportXlsx(fromDate: "2026-09-01", toDate: "2026-09-30") {
          encodedContent
        } }`,
      );
      return readWorkbook(Buffer.from(netSuiteTravelReportXlsx.encodedContent, 'base64')).Trips!.map(
        row => row['Charged to'],
      );
    };
    const resend = async (id: string) =>
      (
        await execute<{ resendNetSuiteDocument: Document }>(
          ACCOUNTANT,
          `${DOCUMENT} mutation ($id: UUID!) { resendNetSuiteDocument(id: $id) { ...Document } }`,
          { id },
        )
      ).resendNetSuiteDocument;
    const refresh = () =>
      execute(ACCOUNTANT, `mutation { refreshNetSuiteDocuments { updated gone } }`);
    const stored = async (employeeName: string) => {
      const { netSuiteDocuments } = await execute<{ netSuiteDocuments: Document[] }>(
        ACCOUNTANT,
        `${DOCUMENT} { netSuiteDocuments(filters: { purpose: RECHARGE }) { ...Document } }`,
      );
      return netSuiteDocuments.find(
        document =>
          document.businessTripName === 'Example offsite' && document.employeeName === employeeName,
      );
    };
    const taxi = (employeeId: string) =>
      approvedExpense(
        {
          typeId: types.get('Taxi and public transport'),
          businessTripId: tripId,
          date: '2026-09-08',
          amount: { raw: 100, currency: 'ILS' },
        },
        employeeId,
      );
    /** A night above the ceiling, for 3,500 shekels */
    const suite = (employeeId: string, date = '2026-09-09') =>
      approvedExpense(
        {
          typeId: types.get('Hotel'),
          businessTripId: tripId,
          date,
          amount: { raw: 1000, currency: 'USD' },
          merchant: 'Example Offsite Suites',
          nights: 1,
        },
        employeeId,
      );

    beforeAll(async () => {
      netSuite.accounts.push({
        id: '64',
        number: '6040',
        name: 'Travel: Apartments',
        type: 'Expense',
      });
      netSuite.subsidiaries.push({
        id: LABS,
        name: 'Example Labs',
        country: 'IL',
        currency: 'ILS',
        parent: HOLDINGS,
      });
      netSuite.employees.push({
        id: FAY,
        name: 'Fay Example',
        firstName: 'Fay',
        lastName: 'Example',
        subsidiary: HOLDINGS,
      });
      await execute(ACCOUNTANT, `mutation { refreshNetSuiteLists { id } }`);
      await chooseAccounts(BOTH_ACCOUNTS, LABS);
      const { saveEmployeeExpenseType: apartment } = await execute<{
        saveEmployeeExpenseType: { id: string };
      }>(
        ACCOUNTANT,
        `mutation { saveEmployeeExpenseType(input: {
          name: "Apartment", tripCategory: ACCOMMODATION, scope: TRIP
        }) { id } }`,
      );
      await execute(
        ACCOUNTANT,
        `mutation { saveNetSuiteExpenseMappings(
          mappings: [{ typeId: "${apartment.id}", accountId: "64" }]
        ) { id } }`,
      );
      const { importNetSuiteEmployees } = await execute<{
        importNetSuiteEmployees: Array<{ id: string; employee: { id: string } }>;
      }>(
        ACCOUNTANT,
        `mutation { importNetSuiteEmployees(netSuiteEmployeeIds: ["${DANA}", "${FAY}"]) {
          id employee { id }
        } }`,
      );
      const people = new Map(
        importNetSuiteEmployees.map(({ id, employee }) => [id, employee.id] as const),
      );
      dana = people.get(DANA)!;
      fay = people.get(FAY)!;
      const { insertBusinessTrip } = await execute<{ insertBusinessTrip: string }>(
        ACCOUNTANT,
        `mutation { insertBusinessTrip(fields: { name: "Example offsite", destinationCode: "USA" }) }`,
      );
      tripId = insertBusinessTrip;
      for (const attendeeId of [WORKER_A, WORKER_B, dana]) {
        await execute(
          ACCOUNTANT,
          `mutation { insertBusinessTripAttendee(fields: {
            businessTripId: "${tripId}", attendeeId: "${attendeeId}",
            arrivalDate: "2026-09-07", departureDate: "2026-09-10"
          }) }`,
        );
      }
      const hotel = await approvedExpense({
        typeId: types.get('Hotel'),
        businessTripId: tripId,
        date: '2026-09-08',
        amount: { raw: 300, currency: 'USD' },
        merchant: 'Example Offsite Hotel',
        nights: 1,
      });
      await send([hotel, await taxi(WORKER_B), await taxi(dana)]);
    });

    it('does not take an entry whose answer was lost for a cost of the trip', async () => {
      const arrives = netSuite.loseNextAnswer('advintercompanyjournalentry');
      const [lost] = await charge([WORKER_A]);
      expect(lost).toMatchObject({ syncState: 'FAILED', error: UNANSWERED, number: null });
      // nobody bears it as far as anybody knows
      expect(await chargedTo()).toEqual([null, null, null]);
      expect((await costs())[0]).toEqual(['Alpha Example', 1050, false]);

      arrives();
      expect((await costs())[0]).toEqual(['Alpha Example', 0, false]);
      const [again] = await charge([WORKER_A]);
      expect(again).toMatchObject({
        id: lost!.id,
        syncState: 'SYNCED',
        error: null,
        number: entryOf('Alpha').number,
        total: { raw: 1050, currency: 'ILS' },
      });
      expect(charged()).toHaveLength(1);
      expect(await costs()).toEqual([
        ['Alpha Example', 0, false],
        ['Bravo Example', 100, false],
        ['Dana Example', 100, false],
      ]);
      expect(await chargedTo()).toEqual(['Example Holdings', null, null]);
    });

    it('charges another company with the same entry', async () => {
      const { id, number } = (await stored('Alpha Example'))!;
      const [moved] = await charge([WORKER_A], LABS);
      expect(moved).toMatchObject({
        id,
        number,
        chargedCompanyId: LABS,
        chargedCompanyName: 'Example Labs',
        syncState: 'SYNCED',
        total: { raw: 1050 },
      });
      expect(charged()).toHaveLength(1);
      expect([...new Set(entryOf('Alpha').lines.map(({ subsidiary }) => subsidiary))]).toEqual([
        ISRAEL,
        LABS,
      ]);
      expect((await costs())[0]).toEqual(['Alpha Example', 0, false]);
      expect((await chargedTo())[0]).toBe('Example Labs');
      await charge([WORKER_A]);
    });

    it('does not show a change that NetSuite refused as done', async () => {
      const { id, number } = (await stored('Alpha Example'))!;
      // the currency of the books was another one when it was stored
      await rows(
        `UPDATE ${qualifyTable('netsuite_expense_documents')} SET currency = 'USD' WHERE id = $1`,
        [id],
      );
      const closed = 'The accounting period is closed.';
      netSuite.refuseNext('advintercompanyjournalentry', closed);
      const [refused] = await charge([WORKER_A], LABS);
      const state = {
        id,
        number,
        syncState: 'FAILED',
        error: expect.stringContaining(closed),
        total: { raw: 1050, currency: 'ILS' },
      };
      expect(refused).toMatchObject(state);
      await refresh();
      expect(await stored('Alpha Example')).toMatchObject(state);
      // NetSuite still has the entry as it was
      expect((await chargedTo())[0]).toBe('Example Holdings');
      expect(entryOf('Alpha').memo).toContain('Example Holdings');

      expect(await resend(id)).toMatchObject({ syncState: 'SYNCED', error: null });
      expect((await chargedTo())[0]).toBe('Example Labs');
      expect(entryOf('Alpha').memo).toContain('Example Labs');
      await charge([WORKER_A]);
    });

    it('never makes a second entry, whatever became of the ones before it', async () => {
      const { id } = (await stored('Alpha Example'))!;
      const first = entryOf('Alpha');
      netSuite.void(first.id);
      const [second] = await charge([WORKER_A]);
      expect(second).toMatchObject({ id, syncState: 'SYNCED', total: { raw: 1050 } });
      expect(standing().map(({ externalId }) => externalId)).toEqual([`${first.externalId}-2`]);

      netSuite.transactions.delete(entryOf('Alpha').id);
      const [third] = await charge([WORKER_A]);
      expect(third).toMatchObject({ id, syncState: 'SYNCED', total: { raw: 1050 } });
      expect(standing().map(({ externalId }) => externalId)).toEqual([`${first.externalId}-2`]);
      expect((await costs())[0]).toEqual(['Alpha Example', 0, false]);

      // somebody made one of the voided ones stand again
      const [voided] = charged().filter(({ id: own }) => own === first.id);
      Object.assign(voided!, { voided: false, status: 'Approved for Posting' });
      expect(await refusal(ACCOUNTANT, CHARGE, { id: tripId, to: HOLDINGS, who: [WORKER_A] })).toBe(
        `NetSuite has more than one journal entry of the same kind for this trip of Alpha Example: ${first.number}, ${entryOf('Alpha') === voided ? third!.number : ''}. Delete all but one of them there, and try again`,
      );
      netSuite.transactions.delete(first.id);

      // nothing tells it from an entry of somebody else once its external id is another one
      const entry = entryOf('Alpha');
      const { externalId } = entry;
      entry.externalId = 'something-else';
      expect(await refusal(ACCOUNTANT, CHARGE, { id: tripId, to: HOLDINGS, who: [WORKER_A] })).toBe(
        `The external ID of journal entry ${entry.number} was changed in NetSuite, so Accounter cannot update the entry. Put it back to ${externalId} there, and try again`,
      );
      entry.externalId = externalId;
      expect(charged()).toHaveLength(1);
    });

    it('waits with the rest while NetSuite is slow, and lets go of none', async () => {
      await charge();
      expect(standing()).toHaveLength(3);
      // somebody deletes them all, and they are sent again
      for (const { id } of standing()) {
        netSuite.transactions.delete(id);
      }
      await withSlowWrites(async () => {
        const charges = await charge();
        expect(charges.map(({ syncState }) => syncState).sort()).toEqual([
          'PENDING',
          'SYNCED',
          'SYNCED',
        ]);
        const { id } = charges.find(({ syncState }) => syncState === 'PENDING')!;
        await refresh();
        expect(await resend(id)).toMatchObject({ syncState: 'SYNCED' });
      });
      expect(standing()).toHaveLength(3);
      expect((await costs()).map(([, cost]) => cost)).toEqual([0, 0, 0]);
    });

    it('forgets an entry that never got there, once there is nothing to move', async () => {
      const { id } = (await stored('Dana Example'))!;
      netSuite.transactions.delete(entryOf('Dana').id);
      netSuite.refuseNext('advintercompanyjournalentry', 'The accounting period is closed.');
      expect(await resend(id)).toMatchObject({ syncState: 'FAILED' });
      const report = [...netSuite.transactions.values()].find(
        ({ type, entity, date }) => type === 'ExpRept' && entity === DANA && date === '2026-09-08',
      )!;
      netSuite.transactions.delete(report.id);
      expect(
        await refusal(ACCOUNTANT, `mutation { resendNetSuiteDocument(id: "${id}") { id } }`),
      ).toBe(
        'There is nothing to move for this traveller any more and NetSuite has no such entry, so it was removed from the list',
      );
      expect(await stored('Dana Example')).toBeUndefined();
    });

    it('counts the entries that wait for approval', async () => {
      const ofDana = await suite(dana);
      await send([await suite(WORKER_A)]);
      await saveSettings({ approveOnSend: false });
      try {
        await send([ofDana]);
        const excesses = await sendExcess();
        const excess = excesses.find(({ employeeName }) => employeeName === 'Alpha Example')!.total!
          .raw;
        expect(excess).toBeGreaterThan(0);
        const [entry] = await charge([WORKER_A]);
        expect(entry).toMatchObject({
          total: { raw: 1050 + 3500 },
          netSuiteStatus: 'Pending Approval',
        });
        expect(
          linesOf(netSuite.writes.at(-1)!)
            .slice(0, 2)
            .map(({ account, credit }) => [account, credit]),
        ).toEqual([
          [{ id: '60' }, 1050 + 3500 - excess],
          [{ id: '69' }, excess],
        ]);
        // the costs stay in the books until somebody approves the entry, which has all of them
        expect((await costs())[0]).toEqual(['Alpha Example', 1050 + 3500, false]);

        // an entry of the excess alone is no cost: the report it takes from is not in the books yet
        expect(await charge([dana])).toEqual([]);
        for (const { id } of [...netSuite.transactions.values()].filter(
          ({ date, posted }) => date.startsWith(month) && !posted,
        )) {
          netSuite.approve(id);
        }
        expect((await costs())[0]).toEqual(['Alpha Example', 0, false]);
      } finally {
        await saveSettings({ approveOnSend: true });
      }
      expect(await charge([dana])).toEqual([
        expect.objectContaining({ employeeName: 'Dana Example', total: { raw: 3500, currency: 'ILS' } }),
      ]);
    });

    it('takes what is in these books only, and the excess out of where it was booked', async () => {
      // she works for Holdings, whose books have her hotel; this business only paid for her flight
      await execute(
        ACCOUNTANT,
        `mutation { insertBusinessTripAttendee(fields: {
          businessTripId: "${tripId}", attendeeId: "${fay}",
          arrivalDate: "2026-09-07", departureDate: "2026-09-08"
        }) }`,
      );
      await send([await suite(fay, '2026-09-07')]);
      expect(await charge([fay])).toEqual([]);

      const travel = [...netSuite.travelRecords.values()].find(({ employee }) => employee === FAY)!;
      netSuite.add({
        type: 'VendBill',
        number: 'INV-95',
        date: '2026-09-05',
        entity: '700',
        subsidiary: ISRAEL,
        currency: '5',
        status: 'Open',
        posted: true,
        lines: [
          { line: 0, account: '20', amount: -700, unpaid: 700, entity: '700' },
          { line: 1, account: '61', amount: 700, travel: travel.id, memo: 'Flight' },
        ],
      });
      const [entry] = await charge([fay]);
      expect(entry).toMatchObject({ employeeName: 'Fay Example', total: { raw: 700 } });

      // somebody moved the hotel to another account in the books of Holdings
      const report = [...netSuite.transactions.values()].find(
        ({ type, entity }) => type === 'ExpRept' && entity === FAY,
      )!;
      report.lines[0]!.account = '64';
      const excess = expect.objectContaining({ employeeName: 'Fay Example', syncState: 'SYNCED' });
      for (const attempt of ['first', 'again']) {
        expect(await sendExcess(), attempt).toContainEqual(excess);
        const { body } = netSuite.writes.findLast(({ body: { memo } }) =>
          String(memo).startsWith('Excess expenses of Fay Example'),
        )!;
        expect(body.subsidiary, attempt).toEqual({ id: HOLDINGS });
        expect(
          (body.line as { items: Array<Record<string, unknown>> }).items.map(({ account }) => account),
          attempt,
        ).toEqual([{ id: '69' }, { id: '64' }]);
      }
      // nothing of it is in the books of this business, so there is nothing more to charge
      const [again] = await charge([fay]);
      expect(again).toMatchObject({ id: entry!.id, total: { raw: 700 } });

      // Holdings has none of her costs any more, and NetSuite does not move an entry to other books
      const { number } = [...netSuite.transactions.values()].find(({ memo }) =>
        memo?.startsWith('Excess expenses of Fay Example'),
      )!;
      const sent = netSuite.writes.length;
      report.voided = true;
      expect(await refusedExcess()).toBe(
        `The excess expenses of Fay Example are in the books of Example Holdings, which have none of these costs any more. Delete journal entry ${number} in NetSuite, and try again`,
      );
      expect(netSuite.writes).toHaveLength(sent);
      report.voided = false;
    });

    it('is no cost of an employee, also when what is owed stands on their account', async () => {
      await chooseAccounts({ payableAccountId: '21' });
      const [entry] = await charge([WORKER_B]);
      expect(entry).toMatchObject({ syncState: 'SYNCED' });
      expect(linesOf(netSuite.writes.at(-1)!).at(-1)).toMatchObject({
        account: { id: '21' },
        entity: { id: '802' },
      });
      const { netSuiteTravelReport } = await execute<{
        netSuiteTravelReport: { lines: Array<{ tripId: string | null }> };
      }>(
        ACCOUNTANT,
        `{ netSuiteTravelReport(fromDate: "2026-09-01", toDate: "2026-09-30") {
          lines { tripId accountNumber transactionNumber }
        } }`,
      );
      expect(netSuiteTravelReport.lines.filter(line => line.tripId === null)).toEqual([]);
      await chooseAccounts(BOTH_ACCOUNTS);
      await charge([WORKER_B]);
    });

    it('keeps the entry of somebody who becomes another person here', async () => {
      const before = entryOf('Bravo');
      const { insertNewBusiness } = await execute<{ insertNewBusiness: { id: string } }>(
        ACCOUNTANT,
        `mutation { insertNewBusiness(fields: { name: "Bravo B. Example", country: "ISR" }) {
          ... on LtdFinancialEntity { id }
          ... on CommonError { message }
        } }`,
      );
      bravo = insertNewBusiness.id;
      expect(bravo).toEqual(expect.any(String));
      await execute(
        ACCOUNTANT,
        `mutation {
          mergeBusinesses(targetBusinessId: "${bravo}", businessIdsToMerge: ["${WORKER_B}"]) { id }
        }`,
      );
      const [entry] = await charge([bravo]);
      expect(entry).toMatchObject({
        employeeName: 'Bravo B. Example',
        number: before.number,
        syncState: 'SYNCED',
        total: { raw: 100 },
      });
      expect(standing().filter(({ memo }) => memo?.startsWith('Trip of Bravo'))).toEqual([
        expect.objectContaining({ id: before.id, externalId: before.externalId }),
      ]);
    });

    it('keeps their Travel Record too, for whatever is sent after that', async () => {
      const records = () =>
        [...netSuite.travelRecords.values()].filter(
          ({ employee, fromdate }) => employee === BRAVO && fromdate === '2026-09-07',
        );
      const [{ id, externalid }, ...others] = records() as [{ id: string; externalid?: string }];
      expect(others).toEqual([]);
      const { number } = entryOf('Bravo');
      await send([await suite(bravo)]);
      expect(await sendExcess()).toContainEqual(
        expect.objectContaining({ employeeName: 'Bravo B. Example', syncState: 'SYNCED' }),
      );
      expect(await charge([bravo])).toEqual([
        expect.objectContaining({ number, syncState: 'SYNCED', total: { raw: 100 + 3500, currency: 'ILS' } }),
      ]);
      expect(records()).toEqual([expect.objectContaining({ id, externalid })]);
      expect((await costs())[1]).toEqual(['Bravo Example', 0, false]);
    });

    it('does not put back what an entry was before somebody changed it', async () => {
      await send([await taxi(bravo)]);
      // while NetSuite is asked how far the entries got, somebody charges the trip again
      netSuite.onRead = async what => {
        if (what.includes("accountinglinetype = 'ACCOUNTSPAYABLE'")) {
          netSuite.onRead = () => {};
          await charge([bravo]);
        }
      };
      await refresh();
      expect(await stored('Bravo B. Example')).toMatchObject({
        syncState: 'SYNCED',
        total: { raw: 100 + 3500 + 100 },
      });
    });

  });

  describe('what others have in NetSuite about a trip of this business', () => {
    const month = '2026-09';
    const FAY = '305';
    /** the ids of trips and people of another business in Accounter */
    const elsewhere = (trip: string) => `${uuid('trip', trip)}-${uuid('person', 'elsewhere')}`;
    const NOTHING_NEW = { businessTripsCreated: 0, expensesCreated: 0, companyCostsCreated: 0 };
    /** What one night for 3,500 shekels has above the ceiling of 365 dollars */
    const EXCESS = 3500 - 365 * 3.5;

    const importMonth = async (from = month) =>
      (
        await execute<{
          importNetSuiteExpenses: Record<string, unknown> & {
            skippedLines: Array<{ documentNumber: string; line: number; reason: string }>;
          };
        }>(
          ACCOUNTANT,
          `mutation { importNetSuiteExpenses(fromDate: "${from}-01", toDate: "${from}-30") {
            businessTripsCreated expensesCreated companyCostsCreated
            skippedLines { documentNumber line reason }
          } }`,
        )
      ).importNetSuiteExpenses;
    /** A trip of Fay to the United States, for which there is a Travel Record */
    const travelRecord = (id: string, fromdate: string, todate: string, externalid?: string) =>
      netSuite.travelRecords.set(id, {
        id,
        externalid,
        name: `Example trip ${id}`,
        employee: FAY,
        countryname: 'United States',
        city: 'Boston',
        fromdate,
        todate,
        comments: `Example visit ${id}`,
      });
    const inBooks = { currency: '5', status: 'Approved for Posting', posted: true };
    /** What a supplier billed this business for a trip; a credit is below 0 */
    const bill = (number: string, travel: string, account: string, amount: number) =>
      netSuite.add({
        ...inBooks,
        type: amount < 0 ? 'VendCred' : 'VendBill',
        number,
        date: netSuite.travelRecords.get(travel)!.fromdate as string,
        entity: '700',
        subsidiary: ISRAEL,
        lines: [
          { line: 0, account: '20', amount: -amount, entity: '700' },
          { line: 1, account, amount, travel },
        ],
      });
    /** What Holdings charged to this business for a trip of its own */
    const chargedHere = (
      number: string,
      travel: string,
      trip: string,
      amount: number,
      { account = '60', posted = true } = {},
    ) =>
      netSuite.add({
        ...inBooks,
        type: 'Journal',
        number,
        externalId: `accounter-recharge-${elsewhere(trip)}`,
        date: netSuite.travelRecords.get(travel)!.todate as string,
        subsidiary: HOLDINGS,
        memo: `Trip of Fay Example, Example visit ${travel}, charged to Example Israel`,
        status: posted ? 'Approved for Posting' : 'Pending Approval',
        posted,
        lines: [
          { line: 0, subsidiary: HOLDINGS, account, amount: -amount, travel },
          { line: 1, subsidiary: HOLDINGS, account: '90', amount },
          { line: 2, subsidiary: ISRAEL, account, amount, travel },
          // what this business owes for it can stand on the account that owes employees
          { line: 3, subsidiary: ISRAEL, account: '21', amount: -amount, entity: '802', unpaid: amount },
        ],
      });
    /** Moves what is above the ceilings in the books of Holdings */
    const excessThere = (number: string, travel: string, amount: number, over: object = {}) =>
      netSuite.add({
        ...inBooks,
        type: 'Journal',
        number,
        date: netSuite.travelRecords.get(travel)!.todate as string,
        subsidiary: HOLDINGS,
        memo: 'Above the ceilings',
        lines: [
          { line: 0, account: '69', amount, travel },
          { line: 1, account: '60', amount: -amount, travel },
        ],
        ...over,
      });
    /** NetSuite numbers the lines anew when a record is sent again */
    const sendAgain = ({ lines, expenseItems = [] }: ReturnType<typeof netSuite.add>) => {
      for (const line of [...lines, ...expenseItems]) {
        line.line = Number(line.line) + lines.length;
      }
    };
    /** Makes the trip of a Travel Record the one that is charged, and returns its id */
    const goTo = async (travel: string): Promise<string> => {
      const { allBusinessTrips } = await execute<{
        allBusinessTrips: Array<{ id: string; name: string }>;
      }>(ACCOUNTANT, `{ allBusinessTrips { id name } }`);
      tripId = allBusinessTrips.find(({ name }) => name === `Example trip ${travel}`)!.id;
      return tripId;
    };
    /** What the trip costs by now, below 0 for what came back */
    const costsOfTrip = async () => {
      type Cost = {
        amount: { raw: number };
        paidAmount: { raw: number };
        nightsCount?: number | null;
      };
      const { businessTrip: trip } = await execute<{
        businessTrip: { dates: object } & Record<'hotels' | 'flights' | 'other', Cost[]>;
      }>(
        ACCOUNTANT,
        `{ businessTrip(id: "${tripId}") {
          dates { start end }
          hotels: accommodationExpenses { amount { raw } paidAmount { raw } nightsCount }
          flights: flightExpenses { amount { raw } paidAmount { raw } }
          other: otherExpenses { amount { raw } paidAmount { raw } }
        } }`,
      );
      const costOf = ({ amount, paidAmount, nightsCount = null }: Cost) => ({
        cost: amount.raw > 0 ? -paidAmount.raw : paidAmount.raw,
        nights: nightsCount,
      });
      return {
        dates: trip.dates,
        hotels: trip.hotels.map(costOf).toSorted((a, b) => a.cost - b.cost),
        flights: trip.flights.map(costOf),
        other: trip.other.map(costOf),
      };
    };

    /** A person corrects how many nights the one hotel of the trip was for */
    const setNights = async (nights: number) => {
      const { businessTrip } = await execute<{
        businessTrip: { attendees: [{ id: string }]; accommodationExpenses: [{ id: string }] };
      }>(
        ACCOUNTANT,
        `{ businessTrip(id: "${tripId}") { attendees { id } accommodationExpenses { id } } }`,
      );
      const [[{ id: attendeeId }], [{ id }]] = [
        businessTrip.attendees,
        businessTrip.accommodationExpenses,
      ];
      await execute(
        ACCOUNTANT,
        `mutation { updateBusinessTripAccommodationsExpense(fields: {
          id: "${id}", businessTripId: "${tripId}", nightsCount: ${nights}
          attendeesStay: [{ attendeeId: "${attendeeId}", nightsCount: ${nights} }]
        }) }`,
      );
    };

    beforeAll(async () => {
      // what is there already
      await importMonth();
    });

    it('is a cost of the trip, however often it is charged again', async () => {
      travelRecord('960', '2026-09-15', '2026-09-17');
      const entry = chargedHere('ICJE70', '960', 'paris', 400);
      expect(await importMonth()).toMatchObject({
        businessTripsCreated: 1,
        expensesCreated: 0,
        companyCostsCreated: 1,
      });
      sendAgain(entry);
      expect(await importMonth()).toMatchObject(NOTHING_NEW);

      expect(
        (await trips({ month })).find(({ travellerId, cost }) => travellerId && cost === 400),
      ).toMatchObject({ employeeName: 'Fay Example', chargeDocument: null });
      // and this business can charge it on
      await goTo('960');
      expect(await charge()).toEqual([
        expect.objectContaining({ employeeName: 'Fay Example', total: { raw: 400, currency: 'ILS' } }),
      ]);
    });

    it('follows what the other company changed about it since', async () => {
      const first = [...netSuite.transactions.values()].find(({ number }) => number === 'ICJE70')!;
      netSuite.void(first.id);
      const second = chargedHere('ICJE71', '960', 'paris', 500);
      second.externalId += '-2';
      expect(await importMonth()).toMatchObject(NOTHING_NEW);
      expect(await costsOfTrip()).toMatchObject({ hotels: [{ cost: 500, nights: 2 }], flights: [] });

      // somebody corrected the account of the costs before it was charged again
      for (const line of second.lines.filter(({ account }) => account === '60')) {
        line.account = '61';
      }
      expect(await importMonth()).toMatchObject({ ...NOTHING_NEW, companyCostsCreated: 1 });
      expect(await costsOfTrip()).toMatchObject({ hotels: [], flights: [{ cost: 500 }] });
    });

    it('leaves the Travel Record that another business made to it', async () => {
      const own = `accounter-trip-${elsewhere('boston')}`;
      travelRecord('961', '2026-09-20', '2026-09-22', own);
      chargedHere('ICJE72', '961', 'boston', 3500);
      // the hotel gave something back since, for which nobody has to say how many nights it is
      bill('CRED-1', '961', '60', -300);
      expect(await importMonth()).toMatchObject({ businessTripsCreated: 1, companyCostsCreated: 2 });
      await goTo('961');
      const recordsOf = (fromdate: string) =>
        [...netSuite.travelRecords.values()].filter(record => record.fromdate === fromdate);

      // two nights at up to 365 dollars each are recognised. The excess goes into these books, which
      // have the costs now, and not into those of the company the traveller works for
      const excess = 3500 - 300 - 2 * 365 * 3.5;
      expect(await sendExcess()).toEqual([
        expect.objectContaining({ syncState: 'SYNCED', total: { raw: excess, currency: 'ILS' } }),
      ]);
      expect(netSuite.writes.at(-1)!.body).toMatchObject({ subsidiary: { id: ISRAEL } });
      expect(linesOf(netSuite.writes.at(-1)!)).toEqual([
        expect.objectContaining({ account: { id: '69' }, custcol_il_travel: { id: '961' } }),
        expect.objectContaining({ account: { id: '60' }, custcol_il_travel: { id: '961' } }),
      ]);
      expect(await charge()).toEqual([
        expect.objectContaining({ syncState: 'SYNCED', total: { raw: 3200, currency: 'ILS' } }),
      ]);
      expect(recordsOf('2026-09-20')).toEqual([
        expect.objectContaining({ id: '961', externalid: own }),
      ]);

      // its dates are those that the other business gave it
      netSuite.travelRecords.get('961')!.todate = '2026-09-23';
      expect(await importMonth()).toMatchObject(NOTHING_NEW);
      expect((await costsOfTrip()).dates).toEqual({ start: '2026-09-20', end: '2026-09-23' });
    });

    it('is no cost to charge on while it waits for approval', async () => {
      travelRecord('962', '2026-09-24', '2026-09-25');
      bill('INV-96', '962', '61', 700);
      const waiting = chargedHere('ICJE73', '962', 'chicago', 400, { posted: false });
      expect(await importMonth()).toMatchObject({ businessTripsCreated: 1, companyCostsCreated: 1 });
      await goTo('962');

      // two people press the button at the same moment
      let looked = 0;
      let goOn = () => {};
      const both = new Promise<void>(resolve => {
        goOn = resolve;
      });
      netSuite.onRead = async what => {
        if (what.includes(`accounter-recharge-${tripId}`)) {
          looked += 1;
          if (looked === 2) {
            goOn();
          }
          await both;
        }
      };
      const answers = await Promise.all(
        [1, 2].map(() =>
          request<{ chargeBusinessTripToCompany: Charge[] }>(ACCOUNTANT, CHARGE, {
            id: tripId,
            to: HOLDINGS,
          }),
        ),
      );
      netSuite.onRead = () => {};
      expect(answers.flatMap(({ errors }) => errors?.map(({ message }) => message) ?? [])).toEqual([
        ON_ITS_WAY,
      ]);
      const total = (raw: number) => [expect.objectContaining({ total: { raw, currency: 'ILS' } })];
      expect(await charge()).toEqual(total(700));

      netSuite.approve(waiting.id);
      expect(await importMonth()).toMatchObject({ ...NOTHING_NEW, companyCostsCreated: 1 });
      expect(await charge()).toEqual(total(700 + 400));
    });

    it('measures nothing against the ceilings that somebody moved off already', async () => {
      travelRecord('963', '2026-09-26', '2026-09-27');
      bill('INV-97', '963', '60', 3500);
      const excess = 3500 - 365 * 3.5;
      const moved = (number: string, account: string, amount: number, externalId?: string) =>
        netSuite.add({
          ...inBooks,
          type: 'Journal',
          number,
          externalId,
          date: '2026-09-27',
          subsidiary: ISRAEL,
          memo: 'Above the ceilings',
          lines: [
            { line: 0, account, amount, travel: '963' },
            { line: 1, account: '60', amount: -amount, travel: '963' },
          ],
        });
      // by hand, and by another business in Accounter that has another account for it
      moved('JE80', '69', excess - 100);
      const entry = moved('JE81', '64', 100, `accounter-excess-${elsewhere('denver')}`);
      const { skippedLines, ...imported } = await importMonth();
      expect(imported).toEqual({
        businessTripsCreated: 1,
        expensesCreated: 0,
        companyCostsCreated: 3,
      });
      const already = ['JE80', 'JE81'].map(documentNumber => ({
        documentNumber,
        line: 0,
        reason: 'EXCESS_ALREADY',
      }));
      expect(skippedLines).toEqual(expect.arrayContaining(already));
      sendAgain(entry);
      expect(await importMonth()).toMatchObject(NOTHING_NEW);

      await goTo('963');
      // the nights are those of the bill, and what lowers it has none
      expect(await costsOfTrip()).toMatchObject({
        hotels: [
          { cost: 100 - excess, nights: null },
          { cost: -100, nights: null },
          { cost: 3500, nights: 1 },
        ],
        other: [],
      });
      expect(await sendExcess()).toEqual([]);
    });

    it('takes an expense for the same one when its record is sent again', async () => {
      travelRecord('964', '2026-09-28', '2026-09-29');
      const item = (line: number, category: string, amount: number, more: object = {}) => ({
        line,
        expensedate: '2026-09-28',
        category: { id: category },
        amount,
        foreignamount: amount,
        exchangerate: 1,
        currency: { id: '5' },
        ...more,
      });
      const onTrip = { custcol_il_travel: { id: '964' } };
      const report = netSuite.add({
        ...inBooks,
        type: 'ExpRept',
        number: 'EXP190',
        externalId: `accounter-exp-${uuid('document', 'report')}`,
        date: '2026-09-29',
        entity: BRAVO,
        subsidiary: ISRAEL,
        status: 'Approved by Accounting',
        lines: [
          { line: 0, account: '21', amount: -80, unpaid: 80, entity: BRAVO },
          { line: 1, account: '62', amount: 80 },
          { line: 2, account: '61', amount: 900, travel: '964' },
        ],
        expenseItems: [item(1, '3', 80), item(2, '2', 900, { corporatecreditcard: true, ...onTrip })],
      });
      const entry = netSuite.add({
        ...inBooks,
        type: 'Journal',
        number: 'JE90',
        externalId: `accounter-exp-${uuid('document', 'entry')}`,
        date: '2026-09-29',
        subsidiary: ISRAEL,
        lines: [
          { line: 0, account: '62', amount: 40, memo: 'Coffee' },
          { line: 1, account: '21', amount: -40, unpaid: 40, entity: BRAVO },
        ],
      });
      expect(await importMonth()).toMatchObject({
        businessTripsCreated: 1,
        expensesCreated: 2,
        companyCostsCreated: 1,
      });
      sendAgain(report);
      sendAgain(entry);
      expect(await importMonth()).toMatchObject(NOTHING_NEW);
    });

    it('charges and moves nothing for somebody who is not on the trip', async () => {
      const notOnTrip = 'The employee is not a traveller of this trip, so add them to it first';
      expect(await refusal(ACCOUNTANT, CHARGE, { id: tripId, to: HOLDINGS, who: [WORKER_A] })).toBe(
        notOnTrip,
      );

      await goTo('961');
      const [entry] = await sendExcess();
      const { businessTrip } = await execute<{ businessTrip: { attendees: [{ id: string }] } }>(
        ACCOUNTANT,
        `{ businessTrip(id: "${tripId}") { attendees { id } } }`,
      );
      await execute(
        ACCOUNTANT,
        `mutation { deleteBusinessTripAttendee(fields: {
          businessTripId: "${tripId}", attendeeId: "${businessTrip.attendees[0].id}"
        }) }`,
      );
      expect(
        await refusal(ACCOUNTANT, `mutation { resendNetSuiteDocument(id: "${entry!.id}") { id } }`),
      ).toBe(notOnTrip);
    });

    describe('and what became of it since', () => {
      // a month of its own, as nights of trips that follow each other are counted together
      const december = () => importMonth('2026-12');

      it('has its excess in these books, also when the employer still has costs of its own', async () => {
        travelRecord('971', '2026-12-02', '2026-12-03');
        // of what Holdings paid for the hotel, it charged all but the last 900
        chargedHere('ICJE81', '971', 'austin', 3500);
        netSuite.add({
          ...inBooks,
          type: 'VendBill',
          number: 'INV-98',
          date: '2026-12-04',
          entity: '700',
          subsidiary: HOLDINGS,
          lines: [
            { line: 0, account: '20', amount: -4400, entity: '700' },
            { line: 1, account: '60', amount: 4400, travel: '971' },
          ],
        });
        await december();
        await goTo('971');
        expect(await sendExcess()).toEqual([
          expect.objectContaining({ syncState: 'SYNCED', total: { raw: EXCESS, currency: 'ILS' } }),
        ]);
        expect(netSuite.writes.at(-1)!.body).toMatchObject({ subsidiary: { id: ISRAEL } });
      });

      it('is measured once when the company that charged it books the excess later', async () => {
        travelRecord('972', '2026-12-05', '2026-12-06');
        const entry = chargedHere('ICJE82', '972', 'miami', 3500);
        await december();
        await goTo('972');
        excessThere('JE92', '972', EXCESS, {
          externalId: `accounter-excess-${elsewhere('miami')}`,
          // an account that this business does not have for it
          lines: [
            { line: 0, account: '64', amount: EXCESS, travel: '972' },
            { line: 1, account: '60', amount: -EXCESS, travel: '972' },
          ],
        });
        expect(await refusedExcess()).toBe(
          'Example Holdings booked the excess expenses of Fay Example in journal entry JE92, after it charged this trip to you. Ask it to charge the trip again, so that they come along, and then bring the expenses from NetSuite in',
        );

        // it does, and what is above the ceilings is on a line of its own
        sendAgain(entry);
        const place = Math.max(...entry.lines.map(({ line }) => Number(line))) + 1;
        for (const [index, line] of entry.lines.filter(({ account }) => account === '60').entries()) {
          const excess = Math.sign(line.amount) * EXCESS;
          line.amount -= excess;
          entry.lines.push({
            ...line,
            line: place + index,
            account: '64',
            amount: excess,
            memo: 'Excess expenses',
          });
        }
        const imported = await december();
        expect(imported).toMatchObject(NOTHING_NEW);
        expect(imported.skippedLines).toContainEqual({
          documentNumber: 'ICJE82',
          line: place + 1,
          reason: 'EXCESS_ALREADY',
        });
        expect(await costsOfTrip()).toMatchObject({
          hotels: [{ cost: 3500 - EXCESS, nights: 1 }],
          other: [],
        });
        expect(await sendExcess()).toEqual([]);
      });

      it('is measured once when the company it was charged to has the excess already', async () => {
        travelRecord('973', '2026-12-08', '2026-12-09');
        bill('INV-99', '973', '60', 3500);
        await december();
        await goTo('973');
        await charge();
        const there = excessThere('JE93', '973', EXCESS);
        expect(await refusedExcess()).toBe(
          'Example Holdings, which this trip was charged to, has the excess expenses of Fay Example in its books already: journal entry JE93. To book them here instead, delete that entry in NetSuite first, and try again',
        );

        netSuite.transactions.delete(there.id);
        expect(await sendExcess()).toEqual([
          expect.objectContaining({ syncState: 'SYNCED', total: { raw: EXCESS, currency: 'ILS' } }),
        ]);
        // from now on it goes along, and says what it is
        await charge();
        const hotel = 3500 - EXCESS;
        expect(
          linesOf(netSuite.writes.at(-1)!).map(({ account, memo, credit, debit }) => [
            (account as { id: string }).id,
            memo === 'Excess expenses',
            Number(debit ?? 0) - Number(credit ?? 0),
          ]),
        ).toEqual([
          ['60', false, -hotel],
          ['69', true, -EXCESS],
          ['90', false, 3500],
          ['60', false, hotel],
          ['69', true, EXCESS],
          ['91', false, -3500],
        ]);
      });

      it('keeps the nights a person gave it, on whatever entry and account it is later', async () => {
        travelRecord('974', '2026-12-11', '2026-12-15');
        const first = chargedHere('ICJE84', '974', 'dallas', 2000);
        await december();
        await goTo('974');
        expect(await costsOfTrip()).toMatchObject({ hotels: [{ cost: 2000, nights: 4 }] });
        await setNights(3);

        // over there the traveller is another person by now, and hotels have another account
        netSuite.void(first.id);
        const second = chargedHere('ICJE85', '974', 'dallas', 2100, { account: '64' });
        second.externalId = `accounter-recharge-${uuid('trip', 'dallas')}-${uuid('person', 'merged')}`;
        expect(await december()).toMatchObject(NOTHING_NEW);
        expect(await costsOfTrip()).toMatchObject({
          hotels: [{ cost: 2100, nights: 3 }],
          other: [],
        });
      });

      it('is an expense of the employee once the account that owes them is chosen', async () => {
        travelRecord('975', '2026-12-17', '2026-12-20');
        netSuite.add({
          ...inBooks,
          type: 'Journal',
          number: 'JE95',
          date: '2026-12-20',
          subsidiary: ISRAEL,
          lines: [
            { line: 0, account: '60', amount: 800, travel: '975', memo: 'Hotel' },
            { line: 1, account: '21', amount: -800, unpaid: 800, entity: FAY },
          ],
        });
        const importWith = async (employeePayableAccountId: string | null) => {
          await saveSettings({ employeePayableAccountId });
          const { expensesCreated, companyCostsCreated } = await december();
          await goTo('975');
          return { expensesCreated, companyCostsCreated, ...(await costsOfTrip()) };
        };
        expect(await importWith(null)).toMatchObject({
          expensesCreated: 0,
          companyCostsCreated: 1,
          hotels: [{ cost: 800, nights: 3 }],
        });
        await setNights(2);
        const once = { companyCostsCreated: 0, hotels: [{ cost: 800, nights: 2 }], other: [] };
        expect(await importWith('21')).toMatchObject({ expensesCreated: 1, ...once });
        // and it stays one
        expect(await importWith(null)).toMatchObject({ expensesCreated: 0, ...once });
        expect(await importWith('21')).toMatchObject({ expensesCreated: 0, ...once });
      });
    });
  });
});

describe('the bank feed', () => {
  // the raw tables have no owner, so the suite's rows are told apart by these numbers
  const CARD_NUMBER = '7391';
  const OTHER_CARD_NUMBER = '5557391';
  const BANK_NUMBER = 'netsuite-1';
  const CUSTOMER = uuid('business', 'customer');
  const OTHER_CARD = uuid('financial-account', 'other-card');
  /** what the plug-in in NetSuite signs in with; the owner makes the key below */
  const BANK_FEED_KEY: Reader = { name: 'the bank feed key', userId: '' };

  type Statement = {
    currency: string | null;
    failureReason: string | null;
    closingBalance: number | null;
    continueFrom: string | null;
    transactions: Array<Record<string, unknown>>;
  };
  type FeedRequest = {
    accountMappingKey: string;
    fromDate: string;
    toDate: string;
    continueFrom?: string | null;
  };

  const statements = async (
    requests: FeedRequest[],
    { reader = ACCOUNTANT, netSuiteAccountId }: { reader?: Reader; netSuiteAccountId?: string } = {},
  ): Promise<Statement[]> => {
    const { netSuiteBankFeedTransactions } = await execute<{
      netSuiteBankFeedTransactions: Statement[];
    }>(
      reader,
      `query ($requests: [NetSuiteBankFeedRequest!]!, $netSuiteAccountId: String) {
        netSuiteBankFeedTransactions(requests: $requests, netSuiteAccountId: $netSuiteAccountId) {
          currency failureReason closingBalance continueFrom
          transactions {
            date amount transactionTypeCode payee memo reference customerName customerId
            invoiceNumbers
          }
        }
      }`,
      { requests, netSuiteAccountId },
    );
    return netSuiteBankFeedTransactions;
  };
  const statement = async (accountMappingKey: string): Promise<Statement> => {
    const [one] = await statements([
      { accountMappingKey, fromDate: '2026-12-01', toDate: '2026-12-31' },
    ]);
    return one!;
  };

  /** A purchase as the card reports it, in shekels; the days are DD/MM/YYYY */
  async function addPurchase(id: string, merchant: string, boughtOn: string, chargedOn: string) {
    await rows(
      `INSERT INTO ${qualifyTable('cal_creditcard_transactions')}
         (card, trn_int_id, merchant_name, trn_purchase_date, deb_crd_date, trn_amt,
          trn_currency_symbol, amt_before_conv_and_index, deb_crd_currency_symbol)
       VALUES ($1, $2, $3, $4, $5, 50, 'ILS', 50, '₪')`,
      [CARD_NUMBER, id, merchant, boughtOn, chargedOn],
    );
  }

  /** Everything so far reached Accounter an hour before it did */
  const cameEarlier = () =>
    rows(
      `UPDATE ${qualifyTable('transactions')} SET created_at = created_at - INTERVAL '1 hour'
       WHERE owner_id = $1`,
      [OWNER_ID],
    );

  async function removeRawRows() {
    await rows(`DELETE FROM ${qualifyTable('bank_discount_transactions')} WHERE account_number = $1`, [
      BANK_NUMBER,
    ]);
    await rows(`DELETE FROM ${qualifyTable('cal_creditcard_transactions')} WHERE card = ANY ($1)`, [
      [CARD_NUMBER, OTHER_CARD_NUMBER],
    ]);
  }

  beforeAll(async () => {
    await removeRawRows();
    await rows(
      `UPDATE ${qualifyTable('financial_accounts')} SET owner = $1
       WHERE owner_id = $1 AND account_number = $2`,
      [OWNER_ID, BANK_NUMBER],
    );
    await rows(
      `INSERT INTO ${qualifyTable('financial_accounts')} (account_number, type, owner, owner_id)
       VALUES ($1, 'CREDIT_CARD', $2, $2)`,
      [CARD_NUMBER, OWNER_ID],
    );
    // another card with the same last digits, which came later
    await rows(
      `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner, owner_id)
       VALUES ($1, $2, 'CREDIT_CARD', $3, $3)`,
      [OTHER_CARD, OTHER_CARD_NUMBER, OWNER_ID],
    );
    await rows(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Example Shoes', 'business', $2)`,
      [CUSTOMER, OWNER_ID],
    );
    await rows(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
      [CUSTOMER, OWNER_ID],
    );

    // the database makes a charge and a transaction of each row that a bank or a card sends
    await rows(
      `INSERT INTO ${qualifyTable('bank_discount_transactions')}
         (account_number, operation_date, value_date, operation_description, operation_amount,
          balance_after_operation, urn, operation_order)
       VALUES ($1, '03/12/2026', '03/12/2026', 'Transfer from Example Shoes', -500, 1500, 'ref-1', 1),
              ($1, '10/12/2026', '10/12/2026', 'Transfer', -1170, 2670, 'ref-2', 2),
              ($1, '12/12/2026', '12/12/2026', 'Example Boots', -3000, 5670, 'ref-3', 3),
              ($1, '14/12/2026', '14/12/2026', 'Standing order', 420, 5250, 'ref-4', 4)`,
      [BANK_NUMBER],
    );
    // bought in dollars, and charged in shekels
    for (const [card, id, merchant] of [
      [CARD_NUMBER, 'netsuite-suite-1', 'Example Books'],
      [OTHER_CARD_NUMBER, 'netsuite-suite-2', 'Example Garage'],
    ]) {
      await rows(
        `INSERT INTO ${qualifyTable('cal_creditcard_transactions')}
           (card, trn_int_id, merchant_name, trn_purchase_date, deb_crd_date, trn_amt,
            trn_currency_symbol, amt_before_conv_and_index, deb_crd_currency_symbol)
         VALUES ($1, $2, $3, '05/12/2026', '10/01/2027', 100, 'USD', 360.4, '₪')`,
        [card, id, merchant],
      );
    }
    const [invoiced] = await rows<{ charge_id: string }>(
      `UPDATE ${qualifyTable('transactions')} SET business_id = $1
       WHERE owner_id = $2 AND source_reference = 'ref-1' RETURNING charge_id`,
      [CUSTOMER, OWNER_ID],
    );
    // the business's own invoice for it, and a bill of the customer that is none of it
    await rows(
      `INSERT INTO ${qualifyTable('documents')}
         (charge_id, owner_id, creditor_id, debtor_id, type, serial_number)
       VALUES ($1, $2, $2, $3, 'INVOICE', '2001'), ($1, $2, $3, $2, 'INVOICE', '999')`,
      [invoiced!.charge_id, OWNER_ID, CUSTOMER],
    );
    netSuite.customers.push({ id: '800', name: 'Example Hats Ltd' });
    netSuite.add({
      type: 'CustInvc',
      number: 'INV500',
      date: '2026-12-01',
      entity: '800',
      subsidiary: '2',
      currency: '5',
      status: 'Open',
      posted: true,
      lines: [{ line: 0, account: '30', amount: 1170, unpaid: 1170, entity: '800' }],
    });
    netSuite.customers.push({ id: '801', name: 'Example Boots Ltd' });
    netSuite.vendors.push({ id: '701', name: 'Example Rentals' });
    netSuite.add({
      type: 'SalesOrd',
      number: 'SO118',
      date: '2026-12-02',
      entity: '801',
      subsidiary: '2',
      currency: '5',
      status: 'B',
      posted: false,
      lines: [{ line: 0, account: '30', amount: 9000 }],
    });
    netSuite.add({
      type: 'VendBill',
      number: '4711',
      date: '2026-12-01',
      dueDate: '2027-01-31',
      entity: '701',
      subsidiary: '2',
      currency: '5',
      status: 'Open',
      posted: true,
      lines: [{ line: 0, account: '20', amount: -420, unpaid: 420, entity: '701' }],
    });
    // the same amounts, open at another company of the account
    const elsewhere = { date: '2026-12-01', subsidiary: '1', currency: '5', status: 'Open' };
    netSuite.add({
      ...elsewhere,
      type: 'CustInvc',
      number: 'INV900',
      entity: '801',
      posted: true,
      lines: [{ line: 0, account: '30', amount: 1170, unpaid: 1170, entity: '801' }],
    });
    netSuite.add({
      ...elsewhere,
      type: 'VendBill',
      number: '9000',
      entity: '701',
      posted: true,
      lines: [{ line: 0, account: '20', amount: -420, unpaid: 420, entity: '701' }],
    });
    await cameEarlier();
    const { generateApiKey } = await execute<{ generateApiKey: { apiKey: string } }>(
      OWNER,
      `mutation {
        generateApiKey(name: "NetSuite", roleId: "netsuite_bank_feed") { apiKey }
      }`,
    );
    BANK_FEED_KEY.headers = { 'x-api-key': generateApiKey.apiKey };
  });

  afterAll(removeRawRows);

  it('offers bank accounts and cards, a card in the currency it is charged in', async () => {
    const { netSuiteBankFeedAccounts } = await execute<{ netSuiteBankFeedAccounts: unknown[] }>(
      ACCOUNTANT,
      `{ netSuiteBankFeedAccounts { accountMappingKey accountType displayName groupName currency } }`,
    );
    expect(netSuiteBankFeedAccounts).toEqual([
      expect.objectContaining({ accountMappingKey: 'netsuite-1-ILS', accountType: 'BANK' }),
      {
        accountMappingKey: `card-7391-ILS-${OTHER_CARD.slice(-6)}`,
        accountType: 'CREDIT_CARD',
        displayName: `Cal 7391 ILS (${OTHER_CARD.slice(-6)})`,
        groupName: 'Cal',
        currency: 'ILS',
      },
      {
        accountMappingKey: 'card-7391-ILS',
        accountType: 'CREDIT_CARD',
        displayName: 'Cal 7391 ILS',
        groupName: 'Cal',
        currency: 'ILS',
      },
    ]);
  });

  it('gives each of two cards with the same last digits its own lines', async () => {
    const merchantsOf = async (key: string) =>
      (await statement(key)).transactions.map(({ memo }) => memo);
    expect(await merchantsOf('card-7391-ILS')).toEqual(['Example Books']);
    expect(await merchantsOf(`card-7391-ILS-${OTHER_CARD.slice(-6)}`)).toEqual(['Example Garage']);
  });

  it('is all that the key of the plug-in opens', async () => {
    const accounts = '{ netSuiteBankFeedAccounts { accountMappingKey } }';
    const { netSuiteBankFeedAccounts } = await execute<{ netSuiteBankFeedAccounts: unknown[] }>(
      BANK_FEED_KEY,
      accounts,
    );
    expect(netSuiteBankFeedAccounts).toHaveLength(3);
    for (const query of [
      '{ allFinancialAccounts { __typename } }',
      '{ userContext { __typename } }',
      'mutation { syncExchangeRates { __typename } }',
    ]) {
      expect(await refusal(BANK_FEED_KEY, query)).toBe(
        'This API key only reads bank lines for NetSuite',
      );
    }
  });

  it('has what a card was charged, and no balance for it', async () => {
    expect(await statement('card-7391-ILS')).toEqual({
      currency: 'ILS',
      failureReason: null,
      closingBalance: null,
      continueFrom: null,
      transactions: [
        expect.objectContaining({
          date: '2026-12-05',
          amount: -360.4,
          transactionTypeCode: 'DEBIT',
          memo: 'Example Books',
        }),
      ],
    });
  });

  it('says what a line pays, by Accounter or by what is open in NetSuite', async () => {
    const { closingBalance, transactions } = await statement('netsuite-1-ILS');
    expect(closingBalance).toBe(5250);
    expect(transactions).toEqual([
      expect.objectContaining({
        amount: 500,
        customerName: 'Example Shoes',
        customerId: null,
        invoiceNumbers: ['2001'],
      }),
      expect.objectContaining({
        amount: 1170,
        customerName: 'Example Hats Ltd',
        customerId: '800',
        invoiceNumbers: ['INV500'],
      }),
      // an advance on an order
      expect.objectContaining({
        amount: 3000,
        memo: 'Example Boots - Sales order SO118',
        customerName: 'Example Boots Ltd',
        customerId: '801',
        invoiceNumbers: [],
      }),
      expect.objectContaining({
        amount: -420,
        memo: 'Standing order - Bill 4711 of Example Rentals',
        customerName: null,
        invoiceNumbers: [],
      }),
    ]);
  });

  it('goes on without hints when the role may not read invoices', async () => {
    netSuite.invoicesReadable = false;
    const { transactions } = await statement('netsuite-1-ILS');
    netSuite.invoicesReadable = true;
    expect(transactions.map(({ invoiceNumbers }) => invoiceNumbers)).toEqual([
      ['2001'],
      [],
      [],
      [],
    ]);
  });

  it('is read in parts when there is more than one answer holds', async () => {
    const setDate = (from: string, to: string) =>
      rows(
        `UPDATE ${qualifyTable('transactions')} SET event_date = $1
         WHERE owner_id = $2 AND source_reference = 'ref-4' AND event_date = $3`,
        [to, OWNER_ID, from],
      );
    // on the day of the line before it: a day is never split between two answers
    await setDate('2026-12-14', '2026-12-12');
    const ask = async (continueFrom: string | null) =>
      (
        await statements(
          ['netsuite-1-ILS', 'card-7391-ILS'].map(accountMappingKey => ({
            accountMappingKey,
            fromDate: '2026-12-01',
            toDate: '2026-12-31',
            continueFrom,
          })),
        )
      ).map(({ transactions, continueFrom }) => [
        transactions.map(({ date }) => date),
        continueFrom,
      ]);
    answerSize.transactions = 3;
    try {
      expect(await ask(null)).toEqual([
        [['2026-12-03', '2026-12-10', '2026-12-12', '2026-12-12'], '2026-12-13'],
        [[], '2026-12-01'],
      ]);
      expect(await ask('2026-12-04')).toEqual([
        [['2026-12-10', '2026-12-12', '2026-12-12'], '2026-12-13'],
        [[], '2026-12-04'],
      ]);
      expect(await ask('2026-12-13')).toEqual([
        [[], null],
        [[], null],
      ]);
    } finally {
      answerSize.transactions = 5000;
      await setDate('2026-12-12', '2026-12-14');
    }
  });

  it('fails only for an account that is gone, which NetSuite then leaves out', async () => {
    const [idle, gone] = await statements([
      // nothing came since the day that the import is to start on
      { accountMappingKey: 'netsuite-1-ILS', fromDate: '2026-12-22', toDate: '2026-12-14' },
      { accountMappingKey: 'gone-ILS', fromDate: '2016-12-01', toDate: '2026-12-31' },
    ]);
    expect(idle).toMatchObject({ failureReason: null, transactions: [], continueFrom: null });
    expect(gone).toMatchObject({
      failureReason: 'Unknown account: it may have been renamed or removed in Accounter',
      transactions: [],
    });
  });

  it('is a file to upload too', async () => {
    const query = `query ($key: String!) {
      netSuiteBankStatementFile(
        request: { accountMappingKey: $key, fromDate: "2026-12-01", toDate: "2026-12-31" }
      ) { fileName transactionCount encodedContent }
    }`;
    const { netSuiteBankStatementFile } = await execute<{
      netSuiteBankStatementFile: {
        fileName: string;
        transactionCount: number;
        encodedContent: string;
      };
    }>(ACCOUNTANT, query, { key: 'netsuite-1-ILS' });
    expect(netSuiteBankStatementFile).toMatchObject({
      fileName: 'bank-netsuite-1-ILS-2026-12-01-2026-12-31.csv',
      transactionCount: 4,
    });
    expect(
      Buffer.from(netSuiteBankStatementFile.encodedContent, 'base64')
        .toString('utf8')
        .split('\r\n')
        .slice(1),
    ).toEqual([
      '12/03/2026,Example Shoes,ref-1,CREDIT,500.00,Transfer from Example Shoes,,Example Shoes,2001',
      '12/10/2026,Example Hats Ltd,ref-2,CREDIT,1170.00,Transfer,800,Example Hats Ltd,INV500',
      '12/12/2026,Example Boots Ltd,ref-3,CREDIT,3000.00,Example Boots - Sales order SO118,801,Example Boots Ltd,',
      '12/14/2026,Example Rentals,ref-4,DEBIT,-420.00,Standing order - Bill 4711 of Example Rentals,,,',
      '',
    ]);
    expect(await refusal(ACCOUNTANT, query, { key: 'gone-ILS' })).toContain('Unknown account');
    expect(
      await refusal(ACCOUNTANT, query.replace('"2026-12-01"', '"2024-12-01"'), {
        key: 'netsuite-1-ILS',
      }),
    ).toBe('The date range is longer than 366 days');
    expect(await refusal(EMPLOYEE, query, { key: 'netsuite-1-ILS' })).toContain('role');
  });

  describe('that NetSuite reads every day', () => {
    const SANDBOX = { reader: BANK_FEED_KEY, netSuiteAccountId: '1234567_SB1' };
    const PRODUCTION = { reader: BANK_FEED_KEY, netSuiteAccountId: '1234567' };

    const linesOf = async (
      asker: Parameters<typeof statements>[1],
      request: Partial<FeedRequest> = {},
    ) => {
      const [{ transactions, continueFrom }] = await statements(
        [
          {
            accountMappingKey: 'card-7391-ILS',
            fromDate: '2026-12-20',
            toDate: '2026-12-31',
            ...request,
          },
        ],
        asker,
      );
      return { lines: transactions.map(({ date, memo }) => `${date} ${memo}`), continueFrom };
    };

    it('gets what reaches Accounter late, whatever its date', async () => {
      // the purchase of 5 December came before NetSuite first asked, for later days only
      expect(await linesOf(SANDBOX)).toEqual({ lines: [], continueFrom: null });

      await addPurchase('netsuite-suite-3', 'Example Sofa 3 of 12', '05/11/2026', '10/01/2027');
      await addPurchase('netsuite-suite-4', 'Example Bakery', '22/12/2026', '10/01/2027');
      // a history loaded later: bought and charged before the first day NetSuite asked for
      await addPurchase('netsuite-suite-5', 'Example Museum', '01/10/2026', '10/11/2026');

      const lines = ['2026-11-05 Example Sofa 3 of 12', '2026-12-22 Example Bakery'];
      expect(await linesOf(SANDBOX)).toEqual({ lines, continueFrom: null });
      // again until NetSuite has moved on: it skips the lines it has by their ids
      expect(await linesOf(SANDBOX)).toEqual({ lines, continueFrom: null });
    });

    it('gets the late lines once, with the first part', async () => {
      answerSize.transactions = 1;
      try {
        expect(await linesOf(SANDBOX)).toEqual({
          lines: ['2026-11-05 Example Sofa 3 of 12'],
          continueFrom: '2026-12-21',
        });
        expect(await linesOf(SANDBOX, { continueFrom: '2026-12-21' })).toEqual({
          lines: ['2026-12-22 Example Bakery'],
          continueFrom: '2026-12-23',
        });
        expect(await linesOf(SANDBOX, { continueFrom: '2026-12-23' })).toEqual({
          lines: [],
          continueFrom: null,
        });
      } finally {
        answerSize.transactions = 5000;
      }
    });

    it('begins anew in another NetSuite account, and not when a person tries it', async () => {
      const inRange = { lines: ['2026-12-22 Example Bakery'], continueFrom: null };
      await cameEarlier();
      expect(await linesOf(PRODUCTION)).toEqual(inRange);
      expect(await linesOf({ netSuiteAccountId: SANDBOX.netSuiteAccountId })).toEqual(inRange);
      expect(
        await rows(
          `SELECT netsuite_account_id, account_mapping_key, from_date::TEXT, to_date::TEXT
           FROM ${qualifyTable('netsuite_bank_feed_reads')}
           WHERE owner_id = $1 ORDER BY netsuite_account_id`,
          [OWNER_ID],
        ),
      ).toEqual(
        ['1234567', '1234567_SB1'].map(netsuite_account_id => ({
          netsuite_account_id,
          account_mapping_key: 'card-7391-ILS',
          from_date: '2026-12-20',
          to_date: '2026-12-31',
        })),
      );
      expect(
        await refusal(
          BANK_FEED_KEY,
          '{ netSuiteBankFeedAccounts(netSuiteAccountId: "not an id") { id } }',
        ),
      ).toBe('This is not the ID of a NetSuite account');
    });

    it('starts anew when it is linked again after a time without it', async () => {
      const again = { reader: BANK_FEED_KEY, netSuiteAccountId: '7654321' };
      const october = { fromDate: '2026-10-05', toDate: '2026-10-31' };
      const december = { fromDate: '2026-12-01', toDate: '2026-12-04' };
      expect(await linesOf(again, october)).toEqual({ lines: [], continueFrom: null });
      // meanwhile the lines go in by files, also this one that is charged after the new first day
      await addPurchase('netsuite-suite-7', 'Example Florist', '15/11/2026', '10/12/2026');
      await cameEarlier();
      expect(await linesOf(again, december)).toEqual({ lines: [], continueFrom: null });

      await addPurchase('netsuite-suite-8', 'Example Opera', '16/11/2026', '10/12/2026');
      const lines = ['2026-11-16 Example Opera'];
      expect(await linesOf(again, december)).toEqual({ lines, continueFrom: null });
      // from an earlier day it goes on as before
      expect(await linesOf(again, { ...december, fromDate: '2026-11-30' })).toEqual({
        lines,
        continueFrom: null,
      });
    });

    const cardFor = async (reader: Reader, netSuiteAccountId?: string) => {
      const { netSuiteBankFeedAccounts } = await execute<{
        netSuiteBankFeedAccounts: Array<{
          accountMappingKey: string;
          lastUpdated: string;
          reads: Array<{ netSuiteAccountId: string; lastReadAt: string }>;
        }>;
      }>(
        reader,
        `query ($netSuiteAccountId: String) {
          netSuiteBankFeedAccounts(netSuiteAccountId: $netSuiteAccountId) {
            accountMappingKey lastUpdated reads { netSuiteAccountId lastReadAt }
          }
        }`,
        { netSuiteAccountId },
      );
      return netSuiteBankFeedAccounts.find(
        ({ accountMappingKey }) => accountMappingKey === 'card-7391-ILS',
      )!;
    };
    const forSandbox = () => cardFor(BANK_FEED_KEY, SANDBOX.netSuiteAccountId);

    it('is told the next day for lines that came after it read the account', async () => {
      const { lastUpdated: newest, reads } = await cardFor(ACCOUNTANT);
      expect(reads).toEqual(
        ['7654321', '1234567', '1234567_SB1'].map(netSuiteAccountId => ({
          netSuiteAccountId,
          lastReadAt: expect.any(String),
        })),
      );
      const day = newest.slice(0, 10);
      await linesOf(SANDBOX, { toDate: day });
      const { lastUpdated } = await forSandbox();
      expect(lastUpdated.slice(0, 10)).toBe(day);
      expect(lastUpdated >= newest).toBe(true);

      await addPurchase('netsuite-suite-6', 'Example Cinema', '28/12/2026', '10/01/2027');
      const [{ next }] = await rows<{ next: string }>(`SELECT ($1::DATE + 1)::TEXT AS next`, [day]);
      const nextDay = `${next}T00:00:00`;
      expect((await forSandbox()).lastUpdated).toBe(nextDay);
      // a person sees when it came, and production asks from where it was
      expect((await cardFor(ACCOUNTANT)).lastUpdated).not.toBe(nextDay);

      await linesOf(SANDBOX, { toDate: next });
      expect((await forSandbox()).lastUpdated).toBe(nextDay);
    });

    it('is told now when nothing new came, so that it makes up for a failed import', async () => {
      const today = (await cardFor(ACCOUNTANT)).lastUpdated.slice(0, 10);
      const threeDays = `INTERVAL '3 days'`;
      await rows(
        `UPDATE ${qualifyTable('transactions')} SET created_at = created_at - ${threeDays}
         WHERE owner_id = $1`,
        [OWNER_ID],
      );
      await rows(
        `UPDATE ${qualifyTable('netsuite_bank_feed_reads')}
         SET to_date = to_date - 3, last_read_at = last_read_at - ${threeDays}
         WHERE owner_id = $1`,
        [OWNER_ID],
      );
      const { lastUpdated } = await forSandbox();
      expect(lastUpdated.slice(0, 10)).toBe(today);
      expect(lastUpdated > `${today}T00:00:00`).toBe(true);
      // a person sees when the last line came
      expect((await cardFor(ACCOUNTANT)).lastUpdated < today).toBe(true);
    });
  });
});
