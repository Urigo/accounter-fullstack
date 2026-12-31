import xlsx from 'node-xlsx';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ExchangeProvider } from '../modules/exchange-rates/providers/exchange.provider.js';
import { payrollBusiness } from './helpers/payroll-business.js';
import { ensureBusinessForEntity, ensureFinancialEntity } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * What the page of a business trip changes, through the whole application: the trip and its stops,
 * its travellers, its expenses and how they are split. All names, ids and amounts are made up.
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
                throw new Error(`${String(key)} is stubbed in the business trip page test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const business = payrollBusiness('business-trip-page');
const { ACCOUNTANT, EMPLOYEE, OWNER_ID, WORKER_A, WORKER_B, execute, request, rows, uuid } =
  business;
/** another customer of the same Accounter, with a trip of the same name */
const OTHER_OWNER_ID = uuid('business', 'other-owner');
const TRIP_CATEGORY = uuid('tax-category', 'business-trips');

type Trip = { businessTrip: Record<string, unknown> };

let tripId: string;

const read = async (fields: string) =>
  (await execute<Trip>(ACCOUNTANT, `{ businessTrip(id: "${tripId}") { ${fields} } }`)).businessTrip;
const change = (mutation: string) => execute(ACCOUNTANT, `mutation { ${mutation} }`);

beforeAll(async () => {
  vi.spyOn(ExchangeProvider.prototype, 'getExchangeRates').mockResolvedValue(1);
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
      `UPDATE ${qualifyTable('businesses_admin')} SET business_trip_tax_category_id = $1
       WHERE id = $2`,
      [TRIP_CATEGORY, OWNER_ID],
    );
    await ensureFinancialEntity(client, {
      id: OTHER_OWNER_ID,
      name: 'Another example',
      type: 'business',
    });
    await ensureBusinessForEntity(client, OTHER_OWNER_ID, { ownerId: OTHER_OWNER_ID });
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips')} (name, owner_id) VALUES ('Example fair', $1)`,
      [OTHER_OWNER_ID],
    );
  });
  const { insertBusinessTrip } = await execute<{ insertBusinessTrip: string }>(
    ACCOUNTANT,
    `mutation { insertBusinessTrip(fields: {
      name: "Example fair", destinationCode: "DEU", destinationCity: "Berlin", tripPurpose: "Fair"
    }) }`,
  );
  tripId = insertBusinessTrip;
}, 120_000);

afterAll(async () => {
  for (const [table, column] of [
    ['business_trips', 'owner_id'],
    ['businesses', 'id'],
    ['financial_entities', 'id'],
  ]) {
    await rows(`DELETE FROM ${qualifyTable(table!)} WHERE ${column} = $1`, [OTHER_OWNER_ID]);
  }
  await business.stop();
  vi.restoreAllMocks();
});

describe('a business trip', () => {
  it('belongs to one business, and is a business trip unless told otherwise', async () => {
    expect(await read('name kind owner { id } destination { code } destinationCity purpose')).toEqual(
      {
        name: 'Example fair',
        kind: 'BUSINESS',
        owner: { id: OWNER_ID },
        destination: { code: 'DEU' },
        destinationCity: 'Berlin',
        purpose: 'Fair',
      },
    );
  });

  it('has a name of its own in its business, which another business may use too', async () => {
    expect(
      await rows(
        `SELECT count(*)::int AS trips FROM ${qualifyTable('business_trips')}
         WHERE name = 'Example fair' AND owner_id = ANY ($1)`,
        [[OWNER_ID, OTHER_OWNER_ID]],
      ),
    ).toEqual([{ trips: 2 }]);
    const { errors } = await request(
      ACCOUNTANT,
      `mutation { insertBusinessTrip(fields: { name: "Example fair" }) }`,
    );
    expect(errors).toHaveLength(1);
  });

  it('keeps what is left out, and clears a text that is empty', async () => {
    await change(`updateBusinessTrip(fields: { id: "${tripId}", tripPurpose: "" })`);
    expect(await read('destinationCity purpose')).toEqual({
      destinationCity: 'Berlin',
      purpose: null,
    });
    await change(
      `updateBusinessTrip(fields: { id: "${tripId}", destinationCity: "", tripPurpose: "Visit" })`,
    );
    expect(await read('name destination { code } destinationCity purpose')).toEqual({
      name: 'Example fair',
      destination: { code: 'DEU' },
      destinationCity: null,
      purpose: 'Visit',
    });
  });

  it('has stops, which are replaced together', async () => {
    const stops = (list: string) =>
      change(`updateBusinessTrip(fields: { id: "${tripId}", stops: [${list}] })`);
    await stops(
      `{ countryCode: "DEU", city: "Berlin", fromDate: "2026-06-08", toDate: "2026-06-10" },
       { countryCode: "POL", fromDate: "2026-06-10", toDate: "2026-06-12", businessDays: 1 }`,
    );
    const fields = 'stops { country { code } city fromDate toDate businessDays }';
    expect(await read(fields)).toEqual({
      stops: [
        {
          country: { code: 'DEU' },
          city: 'Berlin',
          fromDate: '2026-06-08',
          toDate: '2026-06-10',
          businessDays: null,
        },
        {
          country: { code: 'POL' },
          city: null,
          fromDate: '2026-06-10',
          toDate: '2026-06-12',
          businessDays: 1,
        },
      ],
    });
    await stops('');
    expect(await read(fields)).toEqual({ stops: [] });
  });
});

describe('a traveller', () => {
  it('has dates, a role and a trip number, and an empty text clears', async () => {
    for (const id of [WORKER_A, WORKER_B]) {
      await change(`insertBusinessTripAttendee(fields: {
        businessTripId: "${tripId}", attendeeId: "${id}", jobTitle: "Engineer"
        arrivalDate: "2026-06-08", departureDate: "2026-06-12", travelNumber: "TRIP-1"
      })`);
    }
    await change(`updateBusinessTripAttendee(fields: {
      businessTripId: "${tripId}", attendeeId: "${WORKER_B}", jobTitle: "", privateDays: 2
    })`);
    expect(
      await read('dates { start end } attendees { id jobTitle travelNumber privateDays }'),
    ).toEqual({
      dates: { start: '2026-06-08', end: '2026-06-12' },
      attendees: expect.arrayContaining([
        { id: WORKER_A, jobTitle: 'Engineer', travelNumber: 'TRIP-1', privateDays: 0 },
        { id: WORKER_B, jobTitle: null, travelNumber: 'TRIP-1', privateDays: 2 },
      ]),
    });
  });
});

describe('somebody who does not travel', () => {
  it('is taken off the trip once', async () => {
    const remove = `mutation { deleteBusinessTripAttendee(fields: {
      businessTripId: "${tripId}", attendeeId: "${OWNER_ID}"
    }) }`;
    await change(`insertBusinessTripAttendee(fields: {
      businessTripId: "${tripId}", attendeeId: "${OWNER_ID}"
    })`);
    expect(await execute(ACCOUNTANT, remove)).toEqual({ deleteBusinessTripAttendee: true });
    const { errors } = await request(ACCOUNTANT, remove);
    expect(errors?.[0]?.message).toBe('This person does not travel on the trip');
  });
});

describe('an expense that is entered on the page', () => {
  let expenseId: string;

  it('says whether it is deductible, and that nobody sent it in', async () => {
    const add = async (deductible: boolean) => {
      const { addBusinessTripOtherExpense } = await execute<{
        addBusinessTripOtherExpense: string;
      }>(
        ACCOUNTANT,
        `mutation { addBusinessTripOtherExpense(fields: {
          businessTripId: "${tripId}", date: "2026-06-09", valueDate: "2026-06-09"
          amount: 100, currency: USD, employeeBusinessId: "${WORKER_A}"
          description: "Fair ticket", deductibleExpense: ${deductible}
        }) }`,
      );
      return addBusinessTripOtherExpense;
    };
    expenseId = await add(true);
    const second = await add(false);
    expect(await read('otherExpenses { id deductibleExpense isFromEmployeeExpense }')).toEqual({
      otherExpenses: expect.arrayContaining([
        { id: expenseId, deductibleExpense: true, isFromEmployeeExpense: false },
        { id: second, deductibleExpense: false, isFromEmployeeExpense: false },
      ]),
    });
    await change(`deleteBusinessTripExpense(businessTripExpenseId: "${second}")`);
  });

  it('can be for the school of children, until somebody says it is not', async () => {
    const months = async () => {
      const { otherExpenses } = (await read(
        'otherExpenses { description educationChildMonths }',
      )) as { otherExpenses: unknown[] };
      return otherExpenses;
    };
    const save = (fields: string) =>
      change(`updateBusinessTripOtherExpense(fields: {
        id: "${expenseId}", businessTripId: "${tripId}", ${fields}
      })`);
    expect(await months()).toEqual([{ description: 'Fair ticket', educationChildMonths: null }]);
    await save('educationChildMonths: 10');
    await save('description: "School fees"');
    expect(await months()).toEqual([{ description: 'School fees', educationChildMonths: 10 }]);
    await save('description: "Fair ticket", educationChildMonths: null');
    expect(await months()).toEqual([{ description: 'Fair ticket', educationChildMonths: null }]);
  });

  it('keeps money back to the business as money back, whatever changes', async () => {
    const paid = () =>
      rows(
        `SELECT amount::FLOAT AS amount FROM ${qualifyTable('business_trips_employee_payments')}
         WHERE id = $1`,
        [expenseId],
      );
    const setAmount = (amount: number) =>
      rows(
        `UPDATE ${qualifyTable('business_trips_employee_payments')} SET amount = $1 WHERE id = $2`,
        [amount, expenseId],
      );
    // the screen shows the amount without its sign, and sends it back with whatever is saved
    const save = (amount: number) =>
      `mutation { updateBusinessTripOtherExpense(fields: {
        id: "${expenseId}", businessTripId: "${tripId}", description: "Fair ticket", amount: ${amount}
      }) }`;
    for (const amount of [-100, 0]) {
      await setAmount(amount);
      await execute(ACCOUNTANT, save(Math.abs(amount)));
      expect(await paid()).toEqual([{ amount }]);
    }
    await setAmount(-100);
    await execute(ACCOUNTANT, save(80));
    expect(await paid()).toEqual([{ amount: -80 }]);
    await setAmount(90);
    await execute(ACCOUNTANT, save(100));
    expect(await paid()).toEqual([{ amount: 100 }]);
    const { errors } = await request(ACCOUNTANT, save(-5));
    expect(errors?.[0]?.message).toBe('The amount an employee paid must be above 0');
  });

  it('is saved whole or not at all', async () => {
    const { errors } = await request(
      ACCOUNTANT,
      `mutation { updateBusinessTripOtherExpense(fields: {
        id: "${expenseId}", businessTripId: "${tripId}", description: "Something else", amount: -5
      }) }`,
    );
    expect(errors).toHaveLength(1);
    expect(await read('otherExpenses { description }')).toEqual({
      otherExpenses: [{ description: 'Fair ticket' }],
    });
  });

  it('is split between the travellers, and goes back to who paid it', async () => {
    const shares = async () => {
      const { otherExpenses } = await read(
        'otherExpenses { shares { attendee { id } portion } }',
      ) as {
        otherExpenses: Array<{ shares: Array<{ attendee: { id: string }; portion: number }> }>;
      };
      expect(otherExpenses).toHaveLength(1);
      return Object.fromEntries(
        otherExpenses[0]!.shares.map(({ attendee, portion }) => [attendee.id, portion]),
      );
    };
    expect(await shares()).toEqual({ [WORKER_A]: 1 });
    const split = (list: string) =>
      change(`splitBusinessTripExpense(expenseId: "${expenseId}", shares: [${list}]) { portion }`);
    await split(
      `{ attendeeId: "${WORKER_A}", weight: 1 }, { attendeeId: "${WORKER_B}", weight: 3 }`,
    );
    expect(await shares()).toEqual({ [WORKER_A]: 0.25, [WORKER_B]: 0.75 });
    await split('');
    expect(await shares()).toEqual({ [WORKER_A]: 1 });
  });

  it('is in the Excel report of who travelled', async () => {
    const report = (attendeeId: string) =>
      `{ businessTripTravellerReportXlsx(businessTripId: "${tripId}", attendeeId: "${attendeeId}") {
        fileName encodedContent
      } }`;
    const { businessTripTravellerReportXlsx: file } = await execute<{
      businessTripTravellerReportXlsx: { fileName: string; encodedContent: string };
    }>(ACCOUNTANT, report(WORKER_A));
    expect(file.fileName).toBe('trip_report_TRIP-1_Alpha_Example.xlsx');
    const [page, expenses] = xlsx
      .parse(Buffer.from(file.encodedContent, 'base64'), { raw: true, defval: null })
      .map(({ data }) => data.map(cells => cells.filter(cell => cell !== null)));
    expect(page).toContainEqual(['הנוסע', 'Alpha Example', 'תפקיד', 'Engineer']);
    expect(page).toContainEqual(['מספר הנסיעה', 'TRIP-1', 'יעד עיקרי', 'גרמניה']);
    expect(page).toContainEqual(['ימים בנסיעה', 5, 'מתוכם ימים פרטיים', 0]);
    expect(expenses!.slice(1)).toEqual([
      [46_182, 'אחר', 'Fair ticket', 'Alpha Example', 100, 'USD', 1, 100, 100],
      ['סה"כ', 100, 100],
    ]);

    // not somebody who stayed at home, and not for a login that only sends in expenses
    const nobody = await request(ACCOUNTANT, report(OWNER_ID));
    expect(nobody.errors?.[0]?.message).toBe('This person is not a traveller of the trip');
    const employee = await request(EMPLOYEE, report(WORKER_A));
    expect(employee.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  it('moves to another category with all but what only its category knows', async () => {
    const move = (category: string) =>
      change(`moveBusinessTripExpense(businessTripExpenseId: "${expenseId}", category: ${category})`);
    const common = 'id date payedByEmployee paidAmount { raw currency } charges { id }';
    const lists = (extra = '') =>
      read(`
        flightExpenses { ${common} attendees { id } class }
        accommodationExpenses { ${common} nightsCount attendeesStay { attendee { id } nightsCount } }
        travelAndSubsistenceExpenses { ${common} expenseType }
        carRentalExpenses { ${common} days isFuelExpense }
        otherExpenses { ${common} description canChangeCategory }
        ${extra}
      `);
    const empty = {
      flightExpenses: [],
      accommodationExpenses: [],
      travelAndSubsistenceExpenses: [],
      carRentalExpenses: [],
      otherExpenses: [],
    };
    await change(`updateBusinessTripOtherExpense(fields: {
      id: "${expenseId}", businessTripId: "${tripId}", description: "Small car, 3 days"
    })`);
    const { otherExpenses } = (await lists()) as { otherExpenses: Array<Record<string, unknown>> };
    const { description, canChangeCategory, ...expense } = otherExpenses[0]!;
    expect([description, canChangeCategory]).toEqual(['Small car, 3 days', true]);

    await move('TRAVEL_AND_SUBSISTENCE');
    expect(await lists()).toEqual({
      ...empty,
      travelAndSubsistenceExpenses: [{ ...expense, expenseType: 'Small car, 3 days' }],
    });
    await move('CAR_RENTAL');
    expect(await lists()).toEqual({
      ...empty,
      carRentalExpenses: [{ ...expense, days: 3, isFuelExpense: false }],
    });
    await move('FLIGHT');
    expect(await lists()).toEqual({
      ...empty,
      flightExpenses: [{ ...expense, attendees: [{ id: WORKER_A }], class: null }],
    });
    // where it is already
    await move('FLIGHT');
    await move('ACCOMMODATION');
    expect(await lists()).toEqual({
      ...empty,
      accommodationExpenses: [{ ...expense, nightsCount: null, attendeesStay: [] }],
    });
    expect(
      await rows(
        `SELECT category FROM ${qualifyTable('business_trips_transactions')} WHERE id = $1`,
        [expenseId],
      ),
    ).toEqual([{ category: 'ACCOMMODATION' }]);
  });

  it('has an amount when it was paid by a card that was not charged yet, to nobody known', async () => {
    const chargeId = uuid('charge', 'card');
    await rows(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
       VALUES ($1, $2, 'Example Taxi')`,
      [chargeId, OWNER_ID],
    );
    await business.pay(chargeId, '2026-06-09', [[WORKER_A, 86]]);
    const [transaction] = await rows<{ id: string }>(
      `UPDATE ${qualifyTable('transactions')} SET business_id = NULL, debit_date = NULL
       WHERE charge_id = $1 RETURNING id`,
      [chargeId],
    );
    await change(`updateCharge(chargeId: "${chargeId}", fields: { businessTripID: "${tripId}" }) {
      __typename
    }`);
    const { categorizeBusinessTripExpense } = await execute<{
      categorizeBusinessTripExpense: string;
    }>(
      ACCOUNTANT,
      `mutation { categorizeBusinessTripExpense(fields: {
        businessTripId: "${tripId}", transactionId: "${transaction!.id}"
        category: TRAVEL_AND_SUBSISTENCE
      }) }`,
    );
    expect(await read('travelAndSubsistenceExpenses { date amount { raw } }')).toEqual({
      travelAndSubsistenceExpenses: [{ date: '2026-06-09', amount: { raw: -86 } }],
    });
    await change(`uncategorizePartialBusinessTripExpense(
      businessTripExpenseId: "${categorizeBusinessTripExpense}"
      transactionId: "${transaction!.id}"
    )`);
    expect(await read('travelAndSubsistenceExpenses { id }')).toEqual({
      travelAndSubsistenceExpenses: [],
    });
  });

  it('is paid back by transfers up to what the employee paid, and what is more waits', async () => {
    const pay = async (currency: string) => {
      const { addBusinessTripTravelAndSubsistenceExpense: id } = await execute<{
        addBusinessTripTravelAndSubsistenceExpense: string;
      }>(
        ACCOUNTANT,
        `mutation { addBusinessTripTravelAndSubsistenceExpense(fields: {
          businessTripId: "${tripId}", date: "2026-06-10", valueDate: "2026-06-10"
          amount: 300, currency: ${currency}, employeeBusinessId: "${WORKER_B}", expenseType: "Taxi"
        }) }`,
      );
      const [payment] = await rows<{ charge_id: string }>(
        `SELECT charge_id FROM ${qualifyTable('business_trips_employee_payments')} WHERE id = $1`,
        [id],
      );
      return { id, chargeId: payment!.charge_id };
    };
    const waiting = async () => {
      const { uncategorizedTransactions } = (await read(
        'uncategorizedTransactions { transaction { id } categorizedAmount { raw } }',
      )) as {
        uncategorizedTransactions: Array<{
          transaction: { id: string };
          categorizedAmount: { raw: number };
        }>;
      };
      return uncategorizedTransactions
        .filter(({ transaction }) => !others.includes(transaction.id))
        .map(({ transaction, categorizedAmount }) => [transaction.id, categorizedAmount.raw]);
    };
    const others = (
      await rows<{ id: string }>(
        `SELECT id FROM ${qualifyTable('transactions')} WHERE owner_id = $1`,
        [OWNER_ID],
      )
    ).map(({ id }) => id);
    const transfer = async (chargeId: string, day: string, amount: number) => {
      await business.pay(chargeId, day, [[WORKER_B, amount]]);
      const [transaction] = await rows<{ id: string }>(
        `SELECT id FROM ${qualifyTable('transactions')} WHERE charge_id = $1 AND debit_date = $2`,
        [chargeId, day],
      );
      return transaction!.id;
    };

    const { id: taxi, chargeId } = await pay('ILS');
    const first = await transfer(chargeId, '2026-07-01', 200);
    expect(await waiting()).toEqual([]);
    // 100 of these are the rest of the taxi, and 150 are a per diem that nobody entered yet
    const second = await transfer(chargeId, '2026-07-02', 250);
    expect(new Map((await waiting()) as Array<[string, number]>)).toEqual(
      new Map([
        [first, 0],
        [second, 0],
      ]),
    );
    const { categorizeBusinessTripExpense: perDiem } = await execute<{
      categorizeBusinessTripExpense: string;
    }>(
      ACCOUNTANT,
      `mutation { categorizeBusinessTripExpense(fields: {
        businessTripId: "${tripId}", transactionId: "${second}"
        category: TRAVEL_AND_SUBSISTENCE, amount: -150
      }) }`,
    );
    expect(await waiting()).toEqual([]);

    // paid in one currency and got it back in another: there is no amount to compare
    const abroad = await pay('EUR');
    await transfer(abroad.chargeId, '2026-07-03', 1300);
    expect(await waiting()).toEqual([]);

    for (const id of [perDiem, taxi, abroad.id]) {
      await change(`deleteBusinessTripExpense(businessTripExpenseId: "${id}")`);
    }
  });

  it('is not moved when there is none', async () => {
    const { errors } = await request(
      ACCOUNTANT,
      `mutation { moveBusinessTripExpense(
        businessTripExpenseId: "${uuid('expense', 'nowhere')}", category: OTHER
      ) }`,
    );
    expect(errors?.[0]?.message).toContain('not found');
  });
});
