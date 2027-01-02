import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { env } from '../environment.js';
import { CloudinaryProvider } from '../modules/app-providers/cloudinary.js';
import { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
import { ExpenseTypesProvider } from '../modules/employee-expenses/providers/expense-types.provider.js';
import { payrollBusiness, type Reader } from './helpers/payroll-business.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * An expense from the employee who paid it to the books and back, through the whole application:
 * entered with its receipt, approved by a manager and by the bookkeeper, booked, and paid back.
 * All names, ids and amounts are made up.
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
                throw new Error(`${String(key)} is stubbed in the employee expenses test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const business = payrollBusiness('employee-expenses');
const { OWNER, ACCOUNTANT, ASSISTANT, EMPLOYEE, SCRAPER, OWNER_ID, WORKER_A, WORKER_B } = business;
const { request, execute, rows, uuid } = business;

/** the manager of the employee: the other worker, with a login of their own */
const MANAGER: Reader = { name: 'the manager', userId: uuid('user', 'manager') };
/** signs in to the business, and is linked to nobody in it */
const STRANGER: Reader = { name: 'an unlinked login', userId: uuid('user', 'stranger') };
const TRIP_CATEGORY = uuid('tax-category', 'business-trips');
const OFFICE_CATEGORY = uuid('tax-category', 'office');

const EXPENSE = /* GraphQL */ `
  fragment Expense on EmployeeExpense {
    id
    employeeName
    status
    waitsForManager
    amount {
      raw
      currency
    }
    vat {
      raw
    }
    businessTripId
    nights
    receiptUrl
    receiptImageUrl
    rejectionReason
    paidAt
    possibleDuplicate
  }
`;

type Expense = {
  id: string;
  employeeName: string;
  status: string;
  waitsForManager: boolean;
  amount: { raw: number; currency: string };
  vat: { raw: number } | null;
  businessTripId: string | null;
  nights: number | null;
  receiptUrl: string | null;
  receiptImageUrl: string | null;
  rejectionReason: string | null;
  paidAt: string | null;
  possibleDuplicate: boolean;
};

const SAVE_MINE = /* GraphQL */ `
  ${EXPENSE}
  mutation ($input: EmployeeExpenseInput!, $receipt: FileScalar, $submit: Boolean) {
    saveMyExpense(input: $input, receipt: $receipt, submit: $submit) {
      ...Expense
    }
  }
`;
const APPROVE = /* GraphQL */ `
  ${EXPENSE}
  mutation ($expenses: [ExpenseToApproveInput!]!) {
    approveEmployeeExpenses(expenses: $expenses) {
      ...Expense
      charge {
        id
        __typename
        taxCategory {
          id
        }
        additionalDocuments {
          id
          __typename
          ... on Invoice {
            serialNumber
            amount {
              raw
              currency
            }
            vat {
              raw
            }
            creditor {
              id
            }
            debtor {
              id
            }
            file
          }
        }
      }
    }
  }
`;
const APPROVE_AS_MANAGER = /* GraphQL */ `
  mutation ($expenses: [ExpenseToApproveInput!]!) {
    approveTeamExpenses(expenses: $expenses) {
      id
    }
  }
`;
const MINE = /* GraphQL */ `
  ${EXPENSE}
  {
    myExpenses {
      employee {
        id
        managerName
      }
      expenses {
        ...Expense
      }
      trips {
        businessTripId
        name
        destination {
          code
        }
        fromDate
        toDate
      }
      types {
        id
        name
      }
      team {
        ...Expense
      }
    }
  }
`;

const receipt = (content: string) => new File([content], 'receipt.pdf', { type: 'application/pdf' });

let types: Map<string, string>;
let tripId: string;

/** The error of a request that has to fail. */
async function refusal(
  reader: Reader,
  query: string,
  variables?: Record<string, unknown>,
): Promise<string> {
  const { errors } = await request(reader, query, variables);
  expect(errors).toHaveLength(1);
  return errors![0].message;
}

/** An expense as somebody who approves it reads it now. */
async function asRead(id: string): Promise<{ expenses: Array<{ id: string; updatedAt: Date }> }> {
  const expenses = await rows<{ id: string; updatedAt: Date }>(
    `SELECT id, updated_at AS "updatedAt" FROM ${qualifyTable('employee_expenses')} WHERE id = $1`,
    [id],
  );
  return { expenses };
}

/** What an expense is booked with. */
async function bookedWith(id: string) {
  const [booked] = await rows<{ charge_id: string; invoice_id: string; trip_expense_id: string }>(
    `SELECT charge_id, invoice_id, trip_expense_id FROM ${qualifyTable('employee_expenses')}
     WHERE id = $1`,
    [id],
  );
  return booked!;
}

async function saveMine(
  input: Record<string, unknown>,
  { file, submit = false }: { file?: File; submit?: boolean } = {},
): Promise<Expense> {
  const { saveMyExpense } = await execute<{ saveMyExpense: Expense }>(EMPLOYEE, SAVE_MINE, {
    input,
    submit,
    ...(file && { receipt: file }),
  });
  return saveMyExpense;
}

/** Sends an expense in and approves it. Returns what it was booked with. */
async function approved(input: Record<string, unknown>, content: string) {
  const { id } = await saveMine(input, { file: receipt(content), submit: true });
  await execute(OWNER, APPROVE, await asRead(id));
  return { id, ...(await bookedWith(id)) };
}

/** How the employee sees one of their expenses. */
async function mine(id: string): Promise<Expense> {
  const { myExpenses } = await execute<{ myExpenses: { expenses: Expense[] } }>(EMPLOYEE, MINE);
  return myExpenses.expenses.find(expense => expense.id === id)!;
}

/** What the books say about a charge besides its records. */
async function classification(chargeId: string) {
  const { charge } = await execute<{ charge: Record<string, unknown> }>(
    ACCOUNTANT,
    `{ charge(chargeId: "${chargeId}") {
      __typename taxCategory { id } ... on BusinessTripCharge { businessTrip { id } }
    } }`,
  );
  return charge;
}

async function mergeCharges(base: string, merged: string) {
  const { mergeCharges: result } = await execute<{ mergeCharges: { __typename: string } }>(
    ACCOUNTANT,
    `mutation { mergeCharges(baseChargeID: "${base}", chargeIdsToMerge: ["${merged}"]) {
      __typename ... on CommonError { message }
    } }`,
  );
  expect(result).toEqual({ __typename: 'MergeChargeSuccessfulResult' });
}

/** A charge with nothing on it yet, such as that of a bank transfer. */
async function emptyCharge(name: string, taxCategoryId: string | null = null): Promise<string> {
  const id = uuid('charge', name);
  await rows(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description, tax_category_id)
     VALUES ($1, $2, $3, $4)`,
    [id, OWNER_ID, name, taxCategoryId],
  );
  return id;
}

const moveToItsOwnCharge = (documentId: string) =>
  `mutation { updateDocument(
    documentId: "${documentId}", fields: { chargeId: "00000000-0000-0000-0000-000000000000" }
  ) { __typename } }`;

const chargeIds = async () =>
  (
    await rows<{ id: string }>(
      `SELECT id FROM ${qualifyTable('charges')} WHERE owner_id = $1 ORDER BY id`,
      [OWNER_ID],
    )
  ).map(({ id }) => id);

const hotel = (over: Record<string, unknown> = {}) => ({
  typeId: types.get('Hotel'),
  businessTripId: tripId,
  date: '2026-06-10',
  amount: { raw: 900, currency: 'ILS' },
  merchant: 'Example Hotel',
  nights: 3,
  ...over,
});
const supplies = (over: Record<string, unknown> = {}) => ({
  typeId: types.get('Office supplies'),
  date: '2026-06-15',
  amount: { raw: 118, currency: 'ILS' },
  vat: 18,
  merchant: 'Example Stationery',
  ...over,
});

beforeAll(async () => {
  vi.spyOn(CloudinaryProvider.prototype, 'uploadInvoiceToCloudinary').mockImplementation(
    async (content, ownerId) => ({
      fileUrl: `https://res.cloudinary.com/demo/image/upload/${ownerId}/${content.length}.pdf`,
      imageUrl: `https://res.cloudinary.com/demo/image/upload/${ownerId}/${content.length}.jpg`,
      publicId: 'example',
      resourceType: 'image',
    }),
  );
  await business.start(async (client: PoolClient) => {
    for (const { userId } of [MANAGER, STRANGER]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, 'employee')`,
        [userId, OWNER_ID],
      );
    }
    for (const [workerId, { userId }] of [
      [WORKER_A, EMPLOYEE],
      [WORKER_B, MANAGER],
    ] as const) {
      await client.query(
        `UPDATE ${qualifyTable('employees')} SET user_id = $1 WHERE business_id = $2`,
        [userId, workerId],
      );
    }
    for (const [id, name] of [
      [TRIP_CATEGORY, 'Example business trips'],
      [OFFICE_CATEGORY, 'Example office'],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'tax_category', $3)`,
        [id, name, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
        [id, OWNER_ID],
      );
    }
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET business_trip_tax_category_id = $1, ledger_lock = '2026-05-31'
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
  vi.restoreAllMocks();
});

/** What the list of charges to fix says a charge lacks. */
async function missingInfo(chargeId: string): Promise<string[]> {
  const { charge } = await execute<{ charge: { validationData: { missingInfo: string[] } } }>(
    ACCOUNTANT,
    `{ charge(chargeId: "${chargeId}") { validationData { missingInfo } } }`,
  );
  return charge.validationData.missingInfo;
}

describe('setting expenses up', () => {
  it('offers a common list of types once, and lets the bookkeeper change it', async () => {
    const again = await execute<{ setUpEmployeeExpenses: unknown[] }>(
      OWNER,
      `mutation { setUpEmployeeExpenses(language: HEBREW) { id name } }`,
    );
    expect(again.setUpEmployeeExpenses).toHaveLength(types.size);

    const { saveEmployeeExpenseType } = await execute<{ saveEmployeeExpenseType: unknown }>(
      ACCOUNTANT,
      `mutation {
        saveEmployeeExpenseType(input: {
          id: "${types.get('Office supplies')}", taxCategoryId: "${OFFICE_CATEGORY}"
        }) { name scope needsReceipt taxCategory { id } }
      }`,
    );
    expect(saveEmployeeExpenseType).toEqual({
      name: 'Office supplies',
      scope: 'LOCAL',
      needsReceipt: true,
      taxCategory: { id: OFFICE_CATEGORY },
    });
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { saveEmployeeExpenseType(input: { name: "Hotel", scope: LOCAL }) { id } }`,
      ),
    ).toBe('There is already an expense type with this name');
  });

  it('gives an employee a manager, who is not the employee', async () => {
    const setManager = (managerId: string) =>
      `mutation {
        setExpenseManager(employeeId: "${WORKER_A}", managerId: "${managerId}") { managerName hasLogin }
      }`;
    expect(await refusal(OWNER, setManager(WORKER_A))).toBe(
      'An employee cannot approve their own expenses',
    );
    expect(await execute(OWNER, setManager(WORKER_B))).toEqual({
      setExpenseManager: { managerName: 'Bravo Example', hasLogin: true },
    });
  });

  it('lists the people whose expenses can be paid back, and adds one', async () => {
    const people = `{ expenseEmployees { name hasLogin managerName } }`;
    expect(await execute(ACCOUNTANT, people)).toEqual({
      expenseEmployees: [
        { name: 'Alpha Example', hasLogin: true, managerName: 'Bravo Example' },
        { name: 'Bravo Example', hasLogin: true, managerName: null },
      ],
    });
    const { addExpenseEmployee } = await execute<{ addExpenseEmployee: { id: string } }>(
      OWNER,
      `mutation { addExpenseEmployee(name: " Casey Example ") { id name hasLogin } }`,
    );
    expect(addExpenseEmployee).toMatchObject({ name: 'Casey Example', hasLogin: false });
    // what they buy is reported as petty cash, having no VAT number of their own
    expect(
      await rows(
        `SELECT pcn874_record_type_override AS type FROM ${qualifyTable('businesses')} WHERE id = $1`,
        [addExpenseEmployee.id],
      ),
    ).toEqual([{ type: 'K' }]);
  });

  it('keeps the login and the manager of somebody who was there twice', async () => {
    const add = async (name: string) => {
      const { addExpenseEmployee } = await execute<{ addExpenseEmployee: { id: string } }>(
        OWNER,
        `mutation { addExpenseEmployee(name: "${name}") { id } }`,
      );
      return addExpenseEmployee.id;
    };
    const [kept, double] = [await add('Drew Example'), await add('Drew Example again')];
    // the double manages the record that is kept, which cannot end up as its own manager
    for (const [employeeId, managerId] of [
      [kept, double],
      [double, WORKER_B],
    ]) {
      await execute(
        OWNER,
        `mutation { setExpenseManager(employeeId: "${employeeId}", managerId: "${managerId}") { id } }`,
      );
    }
    await rows(
      `UPDATE ${qualifyTable('expense_employees')} SET user_id = $1 WHERE employee_id = $2`,
      [SCRAPER.userId, double],
    );
    await execute(
      ACCOUNTANT,
      `mutation {
        mergeBusinesses(targetBusinessId: "${kept}", businessIdsToMerge: ["${double}"]) { id }
      }`,
    );
    expect(
      await rows(
        `SELECT employee_id, manager_id, user_id FROM ${qualifyTable('expense_employees')}
         WHERE employee_id = ANY($1)`,
        [[kept, double]],
      ),
    ).toEqual([{ employee_id: kept, manager_id: WORKER_B, user_id: SCRAPER.userId }]);
  });
});

describe('what the web app asks as it opens', () => {
  const FEATURES = `{ workspaceFeatures { id employeeExpenses netSuite myExpenses myPayroll } }`;

  it.each([
    ['an employee', EMPLOYEE, { employeeExpenses: false, myExpenses: true, myPayroll: true }],
    ['the owner', OWNER, { employeeExpenses: true, myExpenses: false, myPayroll: false }],
    ['the accountant', ACCOUNTANT, { employeeExpenses: true, myExpenses: false, myPayroll: false }],
    [
      'a login that belongs to no employee',
      STRANGER,
      { employeeExpenses: false, myExpenses: false, myPayroll: false },
    ],
  ] as const)('offers %s their own part of the menu', async (_, reader, features) => {
    expect(await execute(reader, FEATURES)).toEqual({
      workspaceFeatures: { id: OWNER_ID, netSuite: false, ...features },
    });
  });

  it('opens without the parts of the menu when the database fails on them', async () => {
    const getTypes = vi
      .spyOn(ExpenseTypesProvider.prototype, 'getTypes')
      .mockImplementation(async function (this: ExpenseTypesProvider) {
        const { db } = this as unknown as { db: TenantAwareDBClient };
        await db.query('SELECT no_such_column');
        return [];
      });
    try {
      const { data, errors } = await request(
        OWNER,
        `{ viewer { status } userContext { activeReadScope } workspaceFeatures { netSuite } }`,
      );
      expect(data).toEqual({
        viewer: { status: 'ACTIVE' },
        userContext: { activeReadScope: [OWNER_ID] },
        workspaceFeatures: null,
      });
      expect(errors).toEqual([expect.objectContaining({ path: ['workspaceFeatures'] })]);
    } finally {
      getTypes.mockRestore();
    }
  });

  it('tells an employee who they are, and nothing of the books', async () => {
    const context = await execute<{ userContext: { memberships: Array<{ role: string }> } }>(
      EMPLOYEE,
      `{ userContext { memberships { role } activeReadScope defaultLocalCurrency ledgerLock } }`,
    );
    expect(context.userContext).toMatchObject({
      memberships: [{ role: 'employee' }],
      activeReadScope: [OWNER_ID],
    });
    expect(await refusal(EMPLOYEE, `{ allFinancialAccounts { id } }`)).toBe(
      'Your role in this business opens only your own payroll and your own expenses',
    );
  });
});

describe('an expense of a trip', () => {
  let expense: Expense;

  it('is entered on a trip that the employee opens', async () => {
    const { openMyBusinessTrip } = await execute<{
      openMyBusinessTrip: { id: string; businessTripId: string; name: string };
    }>(
      EMPLOYEE,
      `mutation {
        openMyBusinessTrip(input: {
          destinationCode: "DEU", destinationCity: "Berlin", purpose: "Example conference"
          fromDate: "2026-06-08", toDate: "2026-06-12"
        }) { id businessTripId name destination { code } destinationCity purpose fromDate toDate }
      }`,
    );
    tripId = openMyBusinessTrip.businessTripId;
    expect(openMyBusinessTrip).toEqual({
      id: `${tripId}-${WORKER_A}`,
      businessTripId: tripId,
      name: 'AlphaE080626',
      destination: { code: 'DEU' },
      destinationCity: 'Berlin',
      purpose: 'Example conference',
      fromDate: '2026-06-08',
      toDate: '2026-06-12',
    });
    // the same day again: the name is taken
    const second = await execute<{ openMyBusinessTrip: { name: string } }>(
      EMPLOYEE,
      `mutation {
        openMyBusinessTrip(input: {
          destinationCode: "FRA", purpose: "Example visit", fromDate: "2026-06-08", toDate: "2026-06-09"
        }) { name }
      }`,
    );
    expect(second.openMyBusinessTrip.name).toBe('AlphaE080626-2');
  });

  it('is a draft until everything the bookkeeper needs is there', async () => {
    const draft = await saveMine(hotel({ nights: null }));
    expect(draft).toMatchObject({ status: 'DRAFT', receiptUrl: null, waitsForManager: false });

    const submit = `mutation { submitMyExpenses(ids: ["${draft.id}"]) { id } }`;
    expect(await refusal(EMPLOYEE, submit)).toBe('Attach the receipt before you send this expense');
    await saveMine(hotel({ id: draft.id, nights: null }), { file: receipt('hotel bill') });
    expect(await refusal(EMPLOYEE, submit)).toBe('Enter how many nights the hotel bill covers');

    // the receipt that was saved before stays
    expense = await saveMine(hotel({ id: draft.id }), { submit: true });
    expect(expense).toMatchObject({
      id: draft.id,
      status: 'SUBMITTED',
      waitsForManager: true,
      nights: 3,
      amount: { raw: 900, currency: 'ILS' },
      businessTripId: tripId,
    });
    // it opens at this server, and the list of files has it as it was sent
    const files = await rows<{ id: string }>(
      `SELECT file.* FROM ${qualifyTable('files')} file
       JOIN ${qualifyTable('employee_expenses')} expense ON expense.receipt_file_id = file.id
       WHERE expense.id = $1`,
      [expense.id],
    );
    expect(files).toMatchObject([
      {
        owner_id: OWNER_ID,
        storage_key: expect.stringMatching(/^https:\/\/res\.cloudinary\.com\/.+\.pdf$/),
        name: 'receipt.pdf',
        content_type: 'application/pdf',
        size_bytes: 'hotel bill'.length,
      },
    ]);
    const path = `/files/${files[0]!.id}`;
    expect(new URL(expense.receiptUrl!).pathname).toBe(path);
    expect(new URL(expense.receiptImageUrl!).pathname).toBe(`${path}/pages/1`);
  });

  it('waits for the manager first', async () => {
    expect(await refusal(ACCOUNTANT, APPROVE, await asRead(expense.id))).toBe(
      'This expense waits for the approval of the manager of the employee',
    );
    const { myExpenses } = await execute<{ myExpenses: { team: Expense[] } }>(MANAGER, MINE);
    expect(myExpenses.team.map(({ id }) => id)).toEqual([expense.id]);

    // the employee is not their own manager
    expect(await refusal(EMPLOYEE, APPROVE_AS_MANAGER, await asRead(expense.id))).toBe(
      'This expense was not found',
    );
    await execute(MANAGER, APPROVE_AS_MANAGER, await asRead(expense.id));
    const after = await execute<{ myExpenses: { team: Expense[] } }>(MANAGER, MINE);
    expect(after.myExpenses.team).toEqual([]);

    // what the manager approved is not the employee's to change
    expect(await refusal(EMPLOYEE, SAVE_MINE, { input: hotel({ id: expense.id }) })).toMatch(
      /^Your manager already approved this expense/,
    );
  });

  it('is booked when the bookkeeper approves it', async () => {
    const { approveEmployeeExpenses } = await execute<{
      approveEmployeeExpenses: Array<Expense & { charge: { id: string } }>;
    }>(ACCOUNTANT, APPROVE, await asRead(expense.id));
    expect(approveEmployeeExpenses).toHaveLength(1);
    const [approved] = approveEmployeeExpenses;
    expect(approved).toMatchObject({
      status: 'APPROVED',
      paidAt: null,
      charge: {
        __typename: 'BusinessTripCharge',
        taxCategory: { id: TRIP_CATEGORY },
        additionalDocuments: [
          {
            __typename: 'Invoice',
            serialNumber: `EXP-${expense.id.slice(-8).toUpperCase()}`,
            amount: { raw: 900, currency: 'ILS' },
            vat: { raw: 0 },
            creditor: { id: WORKER_A },
            debtor: { id: OWNER_ID },
            // the same file, without a second copy
            file: expect.stringContaining(new URL(expense.receiptUrl!).pathname),
          },
        ],
      },
    });

    // on the trip it is a hotel the employee paid
    const { businessTrip } = await execute<{ businessTrip: Record<string, unknown> }>(
      ACCOUNTANT,
      `{ businessTrip(id: "${tripId}") {
        accommodationExpenses {
          nightsCount country { code } payedByEmployee employee { id } paidAmount { raw currency }
          attendeesStay { attendee { id } nightsCount } charges { id }
        }
        employeeExpenses { id status }
        uncategorizedTransactions { __typename }
      } }`,
    );
    expect(businessTrip).toEqual({
      accommodationExpenses: [
        {
          nightsCount: 3,
          country: { code: 'DEU' },
          payedByEmployee: true,
          employee: { id: WORKER_A },
          paidAmount: { raw: 900, currency: 'ILS' },
          attendeesStay: [{ attendee: { id: WORKER_A }, nightsCount: 3 }],
          charges: [{ id: approved.charge.id }],
        },
      ],
      employeeExpenses: [{ id: expense.id, status: 'APPROVED' }],
      uncategorizedTransactions: [],
    });

    // in the ledger the business owes the employee
    const ledger = await rows<{ credit: string; debit: string; amount: string }>(
      `SELECT credit_entity1 AS credit, debit_entity1 AS debit, credit_local_amount1 AS amount
       FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`,
      [approved.charge.id],
    );
    expect(ledger).toEqual([{ credit: WORKER_A, debit: TRIP_CATEGORY, amount: '900' }]);
    // and the charge waits for nothing more
    expect(await missingInfo(approved.charge.id)).toEqual([]);

    // approving it again is refused, and so is changing it
    expect(await refusal(OWNER, APPROVE, await asRead(expense.id))).toBe(
      'This expense does not wait for approval',
    );
    expect(await refusal(EMPLOYEE, SAVE_MINE, { input: hotel({ id: expense.id }) })).toBe(
      'This expense is already approved, so it cannot be changed',
    );
  });

  it('is changed on the trip only in what the ceilings depend on', async () => {
    const tripHotels = async () => {
      const { businessTrip } = await execute<{
        businessTrip: {
          accommodationExpenses: Array<{
            id: string;
            isFromEmployeeExpense: boolean;
            canChangeCategory: boolean;
            nightsCount: number;
          }>;
        };
      }>(
        ACCOUNTANT,
        `{ businessTrip(id: "${tripId}") {
          accommodationExpenses { id isFromEmployeeExpense canChangeCategory nightsCount }
        } }`,
      );
      return businessTrip.accommodationExpenses;
    };
    const [booked] = await tripHotels();
    expect(booked).toMatchObject({ isFromEmployeeExpense: true, nightsCount: 3 });

    const update = (fields: string, nights = 3) =>
      `mutation { updateBusinessTripAccommodationsExpense(
        fields: {
          id: "${booked.id}", businessTripId: "${tripId}", nightsCount: ${nights}
          attendeesStay: [{ attendeeId: "${WORKER_A}", nightsCount: ${nights} }], ${fields}
        }
      ) }`;
    for (const fields of [
      'amount: 1000',
      'date: "2026-06-11"',
      `employeeBusinessId: "${WORKER_B}"`,
    ]) {
      expect(await refusal(ACCOUNTANT, update(fields)), fields).toBe(
        'The date, amount, employee and trip of this expense come from Employee expenses, so they cannot be changed here',
      );
    }
    // the same values are no change, and the nights are the bookkeeper's to correct
    await execute(ACCOUNTANT, update('amount: 900, currency: ILS', 4));
    expect(await tripHotels()).toMatchObject([{ id: booked.id, nightsCount: 4 }]);

    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { deleteBusinessTripExpense(businessTripExpenseId: "${booked.id}") }`,
      ),
    ).toBe(
      'This expense was booked from Employee expenses, so it cannot be deleted here: take back its approval there',
    );
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { moveBusinessTripExpense(businessTripExpenseId: "${booked.id}", category: OTHER) }`,
      ),
    ).toBe(
      'This expense was booked from Employee expenses, so take back its approval there and choose another type',
    );
    expect(await tripHotels()).toMatchObject([{ id: booked.id, canChangeCategory: false }]);
  });

  /** Takes the approval back, which has to leave nothing in the books. */
  async function undoApproval() {
    const { undoEmployeeExpenseApproval } = await execute<{
      undoEmployeeExpenseApproval: Expense;
    }>(
      ACCOUNTANT,
      `${EXPENSE} mutation ($id: UUID!) {
        undoEmployeeExpenseApproval(id: $id) { ...Expense charge { id } }
      }`,
      { id: expense.id },
    );
    expect(undoEmployeeExpenseApproval).toMatchObject({
      status: 'SUBMITTED',
      waitsForManager: false,
      charge: null,
    });
    for (const table of [
      'charges',
      'documents',
      'ledger_records',
      'business_trips_transactions',
      'business_trips_employee_payments',
    ]) {
      expect(
        await rows(`SELECT id FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]),
        table,
      ).toEqual([]);
    }
  }

  it('leaves no trace in the books when the approval is taken back', undoApproval);

  it('is in the country the trip was in on its day', async () => {
    await execute(
      ACCOUNTANT,
      `mutation { updateBusinessTrip(fields: { id: "${tripId}", stops: [
        { countryCode: "DEU", fromDate: "2026-06-08", toDate: "2026-06-09" }
        { countryCode: "POL", fromDate: "2026-06-10", toDate: "2026-06-12" }
      ] }) }`,
    );
    await execute(OWNER, APPROVE, await asRead(expense.id));
    const { businessTrip } = await execute<{ businessTrip: unknown }>(
      ACCOUNTANT,
      `{ businessTrip(id: "${tripId}") { accommodationExpenses { country { code } } } }`,
    );
    expect(businessTrip).toEqual({ accommodationExpenses: [{ country: { code: 'POL' } }] });
  });

  it.each([
    ['is moved to a charge of its own', moveToItsOwnCharge],
    [
      'is spread to a charge of its own',
      (_documentId: string, chargeId: string) =>
        `mutation { chargeSpreadDocuments(chargeId: "${chargeId}") { id } }`,
    ],
  ])('goes along when its invoice %s', async (_how, move) => {
    const before = await bookedWith(expense.id);
    await execute(ACCOUNTANT, move(before.invoice_id, before.charge_id));

    const after = await bookedWith(expense.id);
    expect(after.charge_id).not.toBe(before.charge_id);
    expect(after).toEqual({ ...before, charge_id: after.charge_id });
    // the payment of the trip is where the invoice is, or the cost would be in the books twice
    expect(
      await rows(
        `SELECT id, charge_id FROM ${qualifyTable('business_trips_employee_payments')}
         WHERE owner_id = $1`,
        [OWNER_ID],
      ),
    ).toEqual([{ id: before.trip_expense_id, charge_id: after.charge_id }]);
    expect(await chargeIds()).toEqual([after.charge_id]);
    // the new charge is of the same trip, and waits for nothing more
    expect(await classification(after.charge_id)).toEqual({
      __typename: 'BusinessTripCharge',
      taxCategory: { id: TRIP_CATEGORY },
      businessTrip: { id: tripId },
    });
    expect(await missingInfo(after.charge_id)).toEqual([]);
  });

  it('says the same as its invoice while it is approved', async () => {
    const { invoice_id: invoiceId } = await bookedWith(expense.id);
    const edit = (fields: string) =>
      `mutation { updateDocument(documentId: "${invoiceId}", fields: { ${fields} }) { __typename } }`;
    for (const fields of [
      'amount: { raw: 950, currency: ILS }',
      'amount: { raw: 900, currency: USD }',
      'vat: { raw: 10, currency: ILS }',
      'date: "2026-06-11"',
      'documentType: RECEIPT',
      `creditorId: "${WORKER_B}"`,
      `debtorId: "${WORKER_B}"`,
    ]) {
      expect(await refusal(ACCOUNTANT, edit(fields)), fields).toBe(
        'This invoice was booked from Employee expenses, so its amount, VAT, date, type and sides cannot be changed here: take back the approval of the expense there',
      );
    }
    // what the screen sends back unchanged is no change, and a remark is the bookkeeper's to add
    await execute(
      ACCOUNTANT,
      edit(`
        amount: { raw: 900, currency: ILS }, vat: { raw: 0, currency: ILS }, date: "2026-06-10"
        documentType: INVOICE, creditorId: "${WORKER_A}", debtorId: "${OWNER_ID}"
        remarks: "Read by the bookkeeper"
      `),
    );
    expect(
      await rows(`SELECT remarks FROM ${qualifyTable('documents')} WHERE id = $1`, [invoiceId]),
    ).toEqual([{ remarks: 'Read by the bookkeeper' }]);
  });

  it('keeps its traveller on the trip while it is approved', async () => {
    const remove = `mutation { deleteBusinessTripAttendee(fields: {
      businessTripId: "${tripId}", attendeeId: "${WORKER_A}"
    }) }`;
    expect(await refusal(ACCOUNTANT, remove)).toBe(
      'Alpha Example has approved expenses on this trip, so they cannot be taken off it: take back the approval of the expenses first',
    );
    const { businessTrip } = await execute<{ businessTrip: { attendees: unknown[] } }>(
      ACCOUNTANT,
      `{ businessTrip(id: "${tripId}") { attendees { id } } }`,
    );
    expect(businessTrip.attendees).toEqual([{ id: WORKER_A }]);
  });

  it('keeps its invoice while it is approved', async () => {
    const { invoice_id: invoiceId } = await bookedWith(expense.id);
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { deleteDocument(documentId: "${invoiceId}") { deletedChargeId } }`,
      ),
    ).toBe(
      'This invoice was booked from Employee expenses, so it cannot be deleted here: take back the approval of the expense there',
    );
    // wherever the invoice is by now, taking the approval back removes it
    await undoApproval();
    await execute(OWNER, APPROVE, await asRead(expense.id));
  });

  it('is paid once the bank transfers to the employee cover it', async () => {
    const { charge_id: chargeId, trip_expense_id: tripExpenseId } = await bookedWith(expense.id);
    await business.pay(chargeId, '2026-07-05', [[WORKER_A, 500]]);
    expect(await mine(expense.id)).toMatchObject({ status: 'APPROVED', paidAt: null });
    await business.pay(chargeId, '2026-07-07', [[WORKER_A, 400]]);
    expect(await mine(expense.id)).toMatchObject({ status: 'PAID', paidAt: '2026-07-07' });

    // what pays the employee back is no cost of the trip that waits for a category
    const { charge, businessTrip } = await execute<{
      charge: { ledger: { validate: { errors: string[] } } };
      businessTrip: { uncategorizedTransactions: unknown[] };
    }>(
      ACCOUNTANT,
      `{
        charge(chargeId: "${chargeId}") { ledger { validate { errors } } }
        businessTrip(id: "${tripId}") { uncategorizedTransactions { errors } }
      }`,
    );
    expect(charge.ledger.validate.errors).toEqual([]);
    expect(businessTrip.uncategorizedTransactions).toEqual([]);
    const [transfer] = await rows<{ id: string }>(
      `SELECT id FROM ${qualifyTable('transactions')} WHERE charge_id = $1`,
      [chargeId],
    );
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { categorizeIntoExistingBusinessTripExpense(fields: {
          businessTripExpenseId: "${tripExpenseId}", transactionId: "${transfer!.id}"
        }) }`,
      ),
    ).toMatch(/^An employee paid this expense/);
    // nobody marked it: the bank transfer is what paid it
    const paid = await execute<{ employeeExpenses: unknown[] }>(
      ACCOUNTANT,
      `{ employeeExpenses(filters: { statuses: [PAID] }) { id isMarkedPaid } }`,
    );
    expect(paid.employeeExpenses).toEqual([{ id: expense.id, isMarkedPaid: false }]);
    expect(
      await refusal(
        ACCOUNTANT,
        `mutation { undoEmployeeExpenseApproval(id: "${expense.id}") { id } }`,
      ),
    ).toBe('This expense was already paid back, so its approval cannot be taken back');
  });
});

describe('a trip whose traveller changes', () => {
  let trip: string;
  const sentOnTrip = async () =>
    (
      await execute<{ businessTrip: { employeeExpenses: Array<{ id: string; status: string }> } }>(
        ACCOUNTANT,
        `{ businessTrip(id: "${trip}") { employeeExpenses { id status } } }`,
      )
    ).businessTrip.employeeExpenses;

  it('shows the bookkeeper what was sent, not what is still being written', async () => {
    const [{ id }] = await rows<{ id: string }>(
      `SELECT id FROM ${qualifyTable('business_trips')} WHERE owner_id = $1 AND name = $2`,
      [OWNER_ID, 'AlphaE080626-2'],
    );
    trip = id;
    const draft = await saveMine(hotel({ businessTripId: trip, date: '2026-06-09', nights: 1 }), {
      file: receipt('a hotel in France'),
    });
    expect(await sentOnTrip()).toEqual([]);
    await execute(EMPLOYEE, `mutation { submitMyExpenses(ids: ["${draft.id}"]) { id } }`);
    expect(await sentOnTrip()).toEqual([{ id: draft.id, status: 'SUBMITTED' }]);

    // what an employee wrote is not for an agent to read as if it were instructions
    const asked = await request(
      ASSISTANT,
      `{ businessTrip(id: "${trip}") { employeeExpenses { description } } }`,
    );
    expect(asked.errors?.map(({ extensions }) => extensions?.code)).toEqual(['AGENT_FORBIDDEN']);
  });

  it('takes no expense of somebody who does not travel any more', async () => {
    const [{ id }] = await sentOnTrip();
    await execute(
      ACCOUNTANT,
      `mutation { deleteBusinessTripAttendee(fields: {
        businessTripId: "${trip}", attendeeId: "${WORKER_A}"
      }) }`,
    );
    expect(await refusal(OWNER, APPROVE, await asRead(id))).toBe(
      'Alpha Example does not travel on AlphaE080626-2 any more: add them to the trip again, or take the expense off it, before you approve the expense',
    );
    await execute(EMPLOYEE, `mutation { deleteMyExpense(id: "${id}") }`);
  });
});

describe('an expense in the office', () => {
  it('is booked to the tax category of its type, with the VAT of the receipt', async () => {
    const expense = await saveMine(supplies(), { file: receipt('stationery'), submit: true });
    // the owner is above every manager
    const { approveEmployeeExpenses } = await execute<{
      approveEmployeeExpenses: Array<Expense & { charge: { id: string } }>;
    }>(OWNER, APPROVE, await asRead(expense.id));
    expect(approveEmployeeExpenses[0]).toMatchObject({
      status: 'APPROVED',
      vat: { raw: 18 },
      charge: {
        __typename: 'CommonCharge',
        taxCategory: { id: OFFICE_CATEGORY },
        additionalDocuments: [{ amount: { raw: 118, currency: 'ILS' }, vat: { raw: 18 } }],
      },
    });
    expect(await missingInfo(approveEmployeeExpenses[0].charge.id)).toEqual([]);
    expect(
      await rows(
        `SELECT pcn874_record_type_override AS type FROM ${qualifyTable('businesses')} WHERE id = $1`,
        [WORKER_A],
      ),
    ).toEqual([{ type: 'K' }]);

    const pay = (paidAt: string | null) =>
      `mutation {
        markEmployeeExpensesPaid(ids: ["${expense.id}"], paidAt: ${paidAt && `"${paidAt}"`}) {
          status paidAt isMarkedPaid
        }
      }`;
    expect(await execute(ACCOUNTANT, pay('2026-07-01'))).toEqual({
      markEmployeeExpensesPaid: [{ status: 'PAID', paidAt: '2026-07-01', isMarkedPaid: true }],
    });
    expect(await execute(ACCOUNTANT, pay(null))).toEqual({
      markEmployeeExpensesPaid: [{ status: 'APPROVED', paidAt: null, isMarkedPaid: false }],
    });
    expect(await refusal(ACCOUNTANT, pay('2999-01-01'))).toBe(
      'An expense cannot be paid back on a day that has not come',
    );
  });

  it('is sent back with the reason, corrected and sent again', async () => {
    const file = receipt('stationery');
    const expense = await saveMine(supplies({ date: '2026-06-16' }), { file, submit: true });
    // the same receipt is on the expense before
    expect(expense.possibleDuplicate).toBe(true);

    const reject = (reason: string) =>
      `mutation { rejectTeamExpense(id: "${expense.id}", reason: "${reason}") { status rejectionReason } }`;
    expect(await refusal(MANAGER, reject(' '))).toBe('Write why you send the expense back');
    expect(await execute(MANAGER, reject('Same receipt twice'))).toEqual({
      rejectTeamExpense: { status: 'REJECTED', rejectionReason: 'Same receipt twice' },
    });
    const again = await saveMine(
      supplies({ id: expense.id, date: '2026-06-16', amount: { raw: 50, currency: 'ILS' }, vat: 7.63 }),
      { file: receipt('another receipt'), submit: true },
    );
    expect(again).toMatchObject({
      status: 'SUBMITTED',
      rejectionReason: null,
      waitsForManager: true,
      possibleDuplicate: false,
      vat: { raw: 7.63 },
    });
    // the other receipt is another file
    const [before, after] = [expense, again].map(({ receiptUrl }) => new URL(receiptUrl!).pathname);
    expect(after).toMatch(/^\/files\/[\da-f-]{36}$/);
    expect(after).not.toBe(before);
  });

  it('forgets the receipt at Cloudinary for one in our own storage', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'accounter-files-'));
    const { fileStorage } = env;
    onTestFinished(async () => {
      Object.assign(env, { fileStorage });
      await rm(folder, { recursive: true });
    });
    const receiptOf = async (id: string) => {
      const [kept] = await rows(
        `SELECT receipt_file_id IS NOT NULL AS listed, receipt_file_url AS file,
           receipt_image_url AS image
         FROM ${qualifyTable('employee_expenses')} WHERE id = $1`,
        [id],
      );
      return kept;
    };
    const { id } = await saveMine(supplies({ date: '2026-06-19' }), { file: receipt('before') });
    const atCloudinary = expect.stringContaining('res.cloudinary.com');
    expect(await receiptOf(id)).toEqual({ listed: true, file: atCloudinary, image: atCloudinary });

    Object.assign(env, { fileStorage: { folder } });
    await saveMine(supplies({ id, date: '2026-06-19' }), { file: receipt('after') });
    expect(await receiptOf(id)).toEqual({ listed: true, file: null, image: null });

    // It counts as the receipt, which an expense has to have before it is sent.
    await execute(EMPLOYEE, `mutation { submitMyExpenses(ids: ["${id}"]) { id } }`);
    expect(await mine(id)).toMatchObject({ status: 'SUBMITTED' });
    await execute(EMPLOYEE, `mutation { deleteMyExpense(id: "${id}") }`);
  });

  it('is approved only as it was read', async () => {
    const { id } = await saveMine(supplies({ date: '2026-06-17', vat: null }), {
      file: receipt('changed later'),
      submit: true,
    });
    const read = await asRead(id);
    await saveMine(
      supplies({ id, date: '2026-06-17', amount: { raw: 1180, currency: 'ILS' }, vat: null }),
      { submit: true },
    );
    for (const [reader, mutation] of [
      [MANAGER, APPROVE_AS_MANAGER],
      [OWNER, APPROVE],
    ] as const) {
      expect(await refusal(reader, mutation, read), reader.name).toBe(
        'The expense of Alpha Example from 2026-06-17 changed after you read it, so nothing was approved: look at it again first',
      );
    }
    await execute(OWNER, APPROVE, await asRead(id));
    // an invoice that moves takes an expense of the office along as well
    const { charge_id: chargeId, invoice_id: invoiceId } = await bookedWith(id);
    await execute(ACCOUNTANT, moveToItsOwnCharge(invoiceId));
    const moved = await bookedWith(id);
    expect(await classification(moved.charge_id)).toEqual({
      __typename: 'CommonCharge',
      taxCategory: { id: OFFICE_CATEGORY },
    });
    expect(await missingInfo(moved.charge_id)).toEqual([]);
    expect(moved).toMatchObject({ invoice_id: invoiceId, trip_expense_id: null });
    expect(
      await rows(`SELECT id FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [
        [chargeId, moved.charge_id],
      ]),
    ).toEqual([{ id: moved.charge_id }]);
  });

  it('refuses what cannot be right', async () => {
    for (const [input, message] of [
      [supplies({ amount: { raw: 0, currency: 'ILS' } }), 'The amount of an expense must be above 0'],
      [supplies({ date: '2999-01-01' }), 'An expense cannot be dated in the future'],
      [
        supplies({ amount: { raw: 118, currency: 'USD' } }),
        'Only an expense in the local currency can have VAT to deduct',
      ],
      [supplies({ vat: 118 }), 'The VAT of an expense must be below its amount'],
      [
        supplies({ businessTripId: tripId }),
        'This type of expense is only for the office, so it cannot be on a trip',
      ],
      [
        hotel({ businessTripId: null }),
        'This type of expense is only for a business trip, so choose the trip',
      ],
      [
        hotel({ businessTripId: uuid('trip', 'of nobody') }),
        'This employee does not travel on the trip of the expense',
      ],
      [
        supplies({ typeId: uuid('type', 'of nobody') }),
        'Choose one of the expense types of the business',
      ],
    ] as const) {
      expect(await refusal(EMPLOYEE, SAVE_MINE, { input })).toBe(message);
    }
    expect(
      await refusal(EMPLOYEE, SAVE_MINE, {
        input: supplies(),
        receipt: new File(['text'], 'receipt.txt', { type: 'text/plain' }),
      }),
    ).toBe('A receipt must be a photo or a PDF');
  });

  it('is not booked in a period that is closed', async () => {
    const expense = await saveMine(supplies({ date: '2026-05-20' }), {
      file: receipt('an old receipt'),
      submit: true,
    });
    expect(await refusal(OWNER, APPROVE, await asRead(expense.id))).toBe(
      'The books are closed up to 2026-05-31, so an expense of 2026-05-20 cannot be booked or taken back',
    );
    await execute(EMPLOYEE, `mutation { deleteMyExpense(id: "${expense.id}") }`);
  });
});

describe('what pays an expense back', () => {
  /** A refund with a salary, as the salary charge records it. */
  const refund = (salaryChargeId: string, chargeId: string, amount: number, paidOn: string) =>
    rows(
      `INSERT INTO ${qualifyTable('salary_reimbursements')}
         (owner_id, salary_charge_id, employee_id, reimbursed_charge_id, amount, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [OWNER_ID, salaryChargeId, WORKER_A, chargeId, amount, paidOn],
    );
  const refunds = () =>
    rows(
      `SELECT salary_charge_id AS salary, reimbursed_charge_id AS charge, amount::FLOAT AS amount
       FROM ${qualifyTable('salary_reimbursements')} WHERE owner_id = $1 ORDER BY amount`,
      [OWNER_ID],
    );

  it('is a salary only once it refunded all of it', async () => {
    const [june, july] = [await emptyCharge('salary of June'), await emptyCharge('salary of July')];
    const expense = await approved(supplies({ date: '2026-06-18', vat: null }), 'refunded by salaries');
    await refund(june, expense.charge_id, 100, '2026-07-01');
    expect(await mine(expense.id)).toMatchObject({ status: 'APPROVED', paidAt: null });

    // what a salary refunded is kept with the charge, so the expense stays there
    const before = await chargeIds();
    for (const mutation of [
      `mutation { undoEmployeeExpenseApproval(id: "${expense.id}") { id } }`,
      moveToItsOwnCharge(expense.invoice_id),
      `mutation { chargeSpreadDocuments(chargeId: "${expense.charge_id}") { id } }`,
    ]) {
      expect(await refusal(ACCOUNTANT, mutation), mutation).toBe(
        'A salary already paid this expense back, at least in part: take the refund off the salary before you move the expense or take back its approval',
      );
    }
    expect(await chargeIds()).toEqual(before);
    expect(await bookedWith(expense.id)).toMatchObject({ charge_id: expense.charge_id });

    // payslips are rounded, so what is missing below 1 is not owed
    await refund(july, expense.charge_id, 17.5, '2026-08-02');
    expect(await mine(expense.id)).toMatchObject({ status: 'PAID', paidAt: '2026-08-02' });
  });

  it('follows the charges when they are merged', async () => {
    const [june, july] = [uuid('charge', 'salary of June'), uuid('charge', 'salary of July')];
    const [{ charge }] = (await refunds()) as [{ charge: string }];
    const other = await approved(supplies({ date: '2026-06-19', vat: null }), 'merged with a refunded one');
    await refund(june, other.charge_id, 118, '2026-07-01');
    expect(await mine(other.id)).toMatchObject({ status: 'PAID', paidAt: '2026-07-01' });

    await mergeCharges(other.charge_id, charge);
    expect(await refunds()).toEqual([
      { salary: july, charge: other.charge_id, amount: 17.5 },
      { salary: june, charge: other.charge_id, amount: 218 },
    ]);
    // 235.50 of the 236 that both cost
    expect(await mine(other.id)).toMatchObject({ status: 'PAID', paidAt: '2026-08-02' });

    // the salaries on one charge: one refund
    await mergeCharges(june, july);
    expect(await refunds()).toEqual([{ salary: june, charge: other.charge_id, amount: 235.5 }]);
  });

  it('is a transfer that covers every expense on its charge, also one marked as paid', async () => {
    const [byHand, open] = [
      await approved(supplies({ date: '2026-06-22', vat: null }), 'marked as paid by hand'),
      await approved(supplies({ date: '2026-06-23', vat: null }), 'waits for its money'),
    ];
    await mergeCharges(open.charge_id, byHand.charge_id);
    await execute(
      ACCOUNTANT,
      `mutation { markEmployeeExpensesPaid(ids: ["${byHand.id}"], paidAt: "2026-07-10") { id } }`,
    );
    // this is what paid the expense that was marked
    await business.pay(open.charge_id, '2026-07-10', [[WORKER_A, 118]]);
    expect(await mine(byHand.id)).toMatchObject({ status: 'PAID', paidAt: '2026-07-10' });
    expect(await mine(open.id)).toMatchObject({ status: 'APPROVED', paidAt: null });

    await business.pay(open.charge_id, '2026-07-20', [[WORKER_A, 118]]);
    expect(await mine(open.id)).toMatchObject({ status: 'PAID', paidAt: '2026-07-20' });
  });

  it('brings the tax category to the charge of the transfer, unless it has one', async () => {
    const transfer = await emptyCharge('a transfer to the employee');
    await business.pay(transfer, '2026-07-15', [[WORKER_A, 118]]);
    const expense = await approved(supplies({ date: '2026-06-24', vat: null }), 'merged into its transfer');
    await mergeCharges(transfer, expense.charge_id);
    expect(await bookedWith(expense.id)).toMatchObject({ charge_id: transfer });
    expect(await mine(expense.id)).toMatchObject({ status: 'PAID', paidAt: '2026-07-15' });
    expect(await classification(transfer)).toEqual({
      __typename: 'CommonCharge',
      taxCategory: { id: OFFICE_CATEGORY },
    });

    const classified = await emptyCharge('a charge with a tax category', TRIP_CATEGORY);
    const other = await approved(supplies({ date: '2026-06-25', vat: null }), 'merged elsewhere');
    await mergeCharges(classified, other.charge_id);
    expect(await classification(classified)).toEqual({
      __typename: 'CommonCharge',
      taxCategory: { id: TRIP_CATEGORY },
    });
    // nobody paid it yet, which is no mistake of the charge
    expect(await mine(other.id)).toMatchObject({ status: 'APPROVED' });
    expect(
      await rows(
        `SELECT business_id FROM ${qualifyTable('charge_unbalanced_ledger_businesses')}
         WHERE charge_id = $1`,
        [classified],
      ),
    ).toEqual([{ business_id: WORKER_A }]);
  });
});

describe('what an employee can reach', () => {
  it('is their own expenses and nothing of the books', async () => {
    const [own] = (await execute<{ myExpenses: { expenses: Expense[] } }>(EMPLOYEE, MINE))
      .myExpenses.expenses;
    // the manager sees their team's expenses only while they wait, and cannot change them
    expect(await refusal(MANAGER, SAVE_MINE, { input: supplies({ id: own.id }) })).toBe(
      'This expense was not found',
    );
    expect(await refusal(MANAGER, `mutation { deleteMyExpense(id: "${own.id}") }`)).toBe(
      'This expense was not found',
    );
    const booked = await request(EMPLOYEE, `{ myExpenses { expenses { id charge { id } } } }`);
    expect(booked.errors?.[0].extensions?.code).toBe('FORBIDDEN');
    for (const query of [
      `{ employeeExpenses { id } }`,
      `{ expenseEmployees { id } }`,
      `{ allBusinessTrips { id } }`,
      `{ allTags { id } }`,
      `mutation { approveEmployeeExpenses(expenses: []) { id } }`,
      `mutation { setUpEmployeeExpenses(language: ENGLISH) { id } }`,
    ]) {
      const { errors } = await request(EMPLOYEE, query);
      expect(errors?.[0].extensions?.code, query).toBe('FORBIDDEN');
    }
  });

  it('is nothing when their login is linked to nobody', async () => {
    expect(await execute(STRANGER, MINE)).toEqual({ myExpenses: null });
    expect(await refusal(STRANGER, SAVE_MINE, { input: supplies() })).toBe(
      'Your login is not linked to an employee of this business, so ask its owner to link it',
    );
  });

  it('is linked to an employee by the owner of the business', async () => {
    const { expenseEmployees } = await execute<{
      expenseEmployees: Array<{ id: string; name: string }>;
    }>(OWNER, `{ expenseEmployees { id name } }`);
    const casey = expenseEmployees.find(({ name }) => name === 'Casey Example')!;
    const invite = (email: string) =>
      `mutation {
        inviteExpenseEmployee(employeeId: "${casey.id}", email: "${email}") {
          employee { hasLogin invitationPending } invitation { email roleId }
        }
      }`;
    expect((await request(ACCOUNTANT, invite('casey@example.com'))).errors?.[0].extensions?.code).toBe(
      'FORBIDDEN',
    );
    expect(await execute(OWNER, invite('casey@example.com'))).toEqual({
      inviteExpenseEmployee: {
        employee: { hasLogin: false, invitationPending: true },
        invitation: { email: 'casey@example.com', roleId: 'employee' },
      },
    });
    // accepting it is what links the login: nobody was put on the payroll
    await rows(
      `UPDATE ${qualifyTable('invitations')} SET accepted_at = now(), user_id = $1
       WHERE business_id = $2 AND email = 'casey@example.com'`,
      [STRANGER.userId, OWNER_ID],
    );
    const { myExpenses } = await execute<{
      myExpenses: { employee: { id: string }; expenses: unknown[]; trips: unknown[] };
    }>(STRANGER, MINE);
    expect(myExpenses).toMatchObject({ employee: { id: casey.id }, expenses: [], trips: [] });
    expect(await execute(STRANGER, `{ myPayroll { worker { id } } }`)).toEqual({ myPayroll: null });
    expect(
      await rows(
        `SELECT user_id FROM ${qualifyTable('expense_employees')} WHERE employee_id = $1`,
        [casey.id],
      ),
    ).toEqual([{ user_id: STRANGER.userId }]);
  });
});
