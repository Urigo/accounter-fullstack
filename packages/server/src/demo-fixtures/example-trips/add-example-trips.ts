import { addDaysToTimelessDate } from '../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import {
  EXAMPLE_MANAGERS,
  EXAMPLE_OFFICE_EXPENSES,
  EXAMPLE_PEOPLE,
  EXAMPLE_TRIPS,
  type ExampleExpense,
  type ExampleTrip,
  type PersonKey,
} from './examples.js';
import { receiptPdf } from './receipt-pdf.js';

/**
 * Sends one GraphQL operation as an owner of the business and returns its data, or throws. A `File`
 * among the variables is uploaded.
 */
export type SendOperation = <T>(
  document: string,
  variables?: Record<string, unknown>,
) => Promise<T>;

export type AddedTrip = { id: string; name: string; shows: string };

/** How long after a trip, or an office expense, its employee got the money back. */
const DAYS_UNTIL_PAID = 7;

const BOOKS = /* GraphQL */ `
  query ExampleTripsBooks($businessId: UUID!) {
    allCharges(filters: { byOwners: [$businessId] }, limit: 1) {
      pageInfo {
        totalRecords
      }
    }
    allBusinessTrips {
      id
      owner {
        id
      }
    }
    employeeExpenses {
      id
    }
    expenseEmployees {
      id
      name
    }
  }
`;
const SET_UP = /* GraphQL */ `
  mutation ExampleTripsSetUp {
    setUpEmployeeExpenses(language: ENGLISH) {
      id
      name
      taxCategory {
        id
      }
    }
  }
`;
const ADD_TAX_CATEGORY = /* GraphQL */ `
  mutation ExampleTripsAddTaxCategory($name: String!) {
    insertTaxCategory(fields: { name: $name }) {
      id
    }
  }
`;
const SET_TAX_CATEGORY = /* GraphQL */ `
  mutation ExampleTripsSetTaxCategory($input: EmployeeExpenseTypeInput!) {
    saveEmployeeExpenseType(input: $input) {
      id
    }
  }
`;
const ADD_EMPLOYEE = /* GraphQL */ `
  mutation ExampleTripsAddEmployee($name: String!) {
    addExpenseEmployee(name: $name) {
      id
    }
  }
`;
const SET_MANAGER = /* GraphQL */ `
  mutation ExampleTripsSetManager($employeeId: UUID!, $managerId: UUID!) {
    setExpenseManager(employeeId: $employeeId, managerId: $managerId) {
      id
    }
  }
`;
const ADD_TRIP = /* GraphQL */ `
  mutation ExampleTripsAddTrip($fields: InsertBusinessTripInput!) {
    insertBusinessTrip(fields: $fields)
  }
`;
const ADD_TRAVELLER = /* GraphQL */ `
  mutation ExampleTripsAddTraveller($fields: InsertBusinessTripAttendeeInput!) {
    insertBusinessTripAttendee(fields: $fields)
  }
`;
const SET_STOPS = /* GraphQL */ `
  mutation ExampleTripsSetStops($fields: UpdateBusinessTripInput!) {
    updateBusinessTrip(fields: $fields)
  }
`;
const SAVE_EXPENSE = /* GraphQL */ `
  mutation ExampleTripsSaveExpense(
    $employeeId: UUID!
    $input: EmployeeExpenseInput!
    $receipt: FileScalar
  ) {
    saveEmployeeExpense(employeeId: $employeeId, input: $input, receipt: $receipt) {
      id
      updatedAt
    }
  }
`;
const APPROVE = /* GraphQL */ `
  mutation ExampleTripsApprove($expenses: [ExpenseToApproveInput!]!) {
    approveEmployeeExpenses(expenses: $expenses) {
      id
    }
  }
`;
const SEND_BACK = /* GraphQL */ `
  mutation ExampleTripsSendBack($id: UUID!, $reason: String!) {
    rejectEmployeeExpense(id: $id, reason: $reason) {
      id
    }
  }
`;
const MARK_PAID = /* GraphQL */ `
  mutation ExampleTripsMarkPaid($ids: [UUID!]!, $paidAt: TimelessDate) {
    markEmployeeExpensesPaid(ids: $ids, paidAt: $paidAt) {
      id
    }
  }
`;
const TRIP_EXPENSES = /* GraphQL */ `
  fragment ExampleTripExpense on BusinessTripExpense {
    id
    employee {
      id
    }
    paidAmount {
      raw
    }
  }
  query ExampleTripsExpenses($id: UUID!) {
    businessTrip(id: $id) {
      id
      accommodationExpenses {
        ...ExampleTripExpense
      }
      travelAndSubsistenceExpenses {
        ...ExampleTripExpense
      }
      otherExpenses {
        ...ExampleTripExpense
      }
    }
  }
`;
const SET_GUESTS = /* GraphQL */ `
  mutation ExampleTripsSetGuests($fields: UpdateBusinessTripAccommodationsExpenseInput!) {
    updateBusinessTripAccommodationsExpense(fields: $fields)
  }
`;
const SPLIT = /* GraphQL */ `
  mutation ExampleTripsSplit($expenseId: UUID!, $shares: [BusinessTripExpenseShareInput!]!) {
    splitBusinessTripExpense(expenseId: $expenseId, shares: $shares) {
      portion
    }
  }
`;

/** An expense as it was saved, which is how it is approved. */
type SavedExpense = { id: string; updatedAt: string };

type TripExpense = {
  id: string;
  employee: { id: string } | null;
  paidAmount: { raw: number } | null;
};

/** `MayaE060126`: the first name, the first letter of the last one, and the day of leaving. */
function nameOfTrip(person: PersonKey, firstDay: TimelessDateString): string {
  const [first = '', last = ''] = EXAMPLE_PEOPLE[person].name.split(' ');
  const [year = '', month = '', day = ''] = firstDay.split('-');
  return `${first}${last.slice(0, 1)}${day}${month}${year.slice(2)}`;
}

/** The people an expense is divided between, with the figure each of them has in it. */
const entriesOf = (parts: Partial<Record<PersonKey, number>>) =>
  Object.entries(parts) as Array<[PersonKey, number]>;

/**
 * Fills an empty business with the example trips and expenses, the way an owner would: through the
 * API, one step after the other. Refuses a business that has anything in its books already.
 *
 * The expenses of the office come first. If the receipts cannot be stored, nothing but the people
 * and the types of expenses is there yet, and those are taken as they are the next time.
 */
export async function addExampleTrips({
  send,
  businessId,
  today,
  withReceipts,
  log = () => {},
}: {
  send: SendOperation;
  /** The business to fill, whose owner sends the operations. */
  businessId: string;
  /** The day the examples lead up to: all of them are before it. */
  today: TimelessDateString;
  /** Attach a small PDF to every expense; needs a server that can store files. */
  withReceipts: boolean;
  log?: (line: string) => void;
}): Promise<{ trips: AddedTrip[]; expenses: number }> {
  const books = await send<{
    allCharges: { pageInfo: { totalRecords: number } };
    allBusinessTrips: Array<{ id: string; owner: { id: string } }>;
    employeeExpenses: unknown[];
    expenseEmployees: Array<{ id: string; name: string }>;
  }>(BOOKS, { businessId });
  if (
    books.allCharges.pageInfo.totalRecords > 0 ||
    books.allBusinessTrips.some(({ owner }) => owner.id === businessId) ||
    books.employeeExpenses.length > 0
  ) {
    throw new Error(
      'This business already has charges, trips or expenses. The examples are made-up figures, so ' +
        'they only go into a business that has nothing in its books',
    );
  }

  const { setUpEmployeeExpenses } = await send<{
    setUpEmployeeExpenses: Array<{
      id: string;
      name: string;
      taxCategory: { id: string } | null;
    }>;
  }>(SET_UP);
  const types = new Map(setUpEmployeeExpenses.map(type => [type.name, type.id]));

  // A trip has a tax category of its own; an expense in the office takes that of its type, which
  // only the business can choose.
  const officeTypes = new Set(EXAMPLE_OFFICE_EXPENSES.map(({ type }) => type));
  const unbooked = setUpEmployeeExpenses.filter(
    ({ name, taxCategory }) => officeTypes.has(name) && !taxCategory,
  );
  if (unbooked.length > 0) {
    const { insertTaxCategory } = await send<{ insertTaxCategory: { id: string } }>(
      ADD_TAX_CATEGORY,
      { name: 'Office expenses of employees' },
    );
    for (const { id } of unbooked) {
      await send(SET_TAX_CATEGORY, { input: { id, taxCategoryId: insertTaxCategory.id } });
    }
  }

  const people = {} as Record<PersonKey, string>;
  for (const person of Object.keys(EXAMPLE_PEOPLE) as PersonKey[]) {
    const { name } = EXAMPLE_PEOPLE[person];
    const known = books.expenseEmployees.find(employee => employee.name === name);
    people[person] =
      known?.id ??
      (await send<{ addExpenseEmployee: { id: string } }>(ADD_EMPLOYEE, { name }))
        .addExpenseEmployee.id;
  }
  for (const { employee, manager } of EXAMPLE_MANAGERS) {
    await send(SET_MANAGER, { employeeId: people[employee], managerId: people[manager] });
  }
  log(`Added ${Object.keys(people).length} employees`);

  /** Enters an expense for the employee who paid it. It then waits for approval. */
  async function saveExpense(
    expense: ExampleExpense,
    date: TimelessDateString,
    businessTripId: string | null,
  ): Promise<SavedExpense> {
    const typeId = types.get(expense.type);
    if (!typeId) {
      throw new Error(`The business has no type of expense called "${expense.type}"`);
    }
    const file = receiptPdf({
      merchant: expense.merchant,
      date,
      line: expense.description ?? expense.type,
      amount: expense.amount,
      currency: expense.currency,
      vat: expense.vat,
    });
    const { saveEmployeeExpense } = await send<{ saveEmployeeExpense: SavedExpense }>(
      SAVE_EXPENSE,
      {
        employeeId: people[expense.who],
        input: {
          typeId,
          businessTripId,
          date,
          amount: { raw: expense.amount, currency: expense.currency },
          vat: expense.vat,
          merchant: expense.merchant,
          description: expense.description,
          nights: expense.nights,
          flightClass: expense.flightClass,
          businessClassPriceUsd: expense.businessClassPriceUsd,
          rentalDays: expense.rentalDays,
          isFuel: expense.isFuel,
        },
        ...(withReceipts && {
          receipt: new File([file], 'receipt.pdf', { type: 'application/pdf' }),
        }),
      },
    );
    return saveEmployeeExpense;
  }

  /** Takes saved expenses as far as each of them goes. */
  async function decide(
    entries: ReadonlyArray<{ saved: SavedExpense; expense: ExampleExpense }>,
    paidAt: TimelessDateString,
  ) {
    const those = (...states: ExampleExpense['state'][]) =>
      entries.filter(({ expense }) => states.includes(expense.state)).map(({ saved }) => saved);
    const approved = those('APPROVED', 'PAID');
    if (approved.length > 0) {
      await send(APPROVE, { expenses: approved });
    }
    const paid = those('PAID');
    if (paid.length > 0) {
      await send(MARK_PAID, { ids: paid.map(({ id }) => id), paidAt });
    }
    for (const { id } of those('SENT_BACK')) {
      await send(SEND_BACK, {
        id,
        reason: 'Please attach the receipt itself: this is the slip of the card',
      });
    }
  }

  /** Divides the bills that cover several travellers, as a bookkeeper does on the trip's page. */
  async function divide(businessTripId: string, trip: ExampleTrip) {
    const shared = trip.expenses.filter(({ guests, sharedBy }) => guests || sharedBy);
    if (shared.length === 0) {
      return;
    }
    const { businessTrip } = await send<{
      businessTrip: Record<
        'accommodationExpenses' | 'travelAndSubsistenceExpenses' | 'otherExpenses',
        TripExpense[]
      >;
    }>(TRIP_EXPENSES, { id: businessTripId });
    const booked = [
      ...businessTrip.accommodationExpenses,
      ...businessTrip.travelAndSubsistenceExpenses,
      ...businessTrip.otherExpenses,
    ];
    for (const { who, amount, nights, guests, sharedBy } of shared) {
      const expense = booked.find(
        ({ employee, paidAmount }) => employee?.id === people[who] && paidAmount?.raw === amount,
      );
      if (!expense) {
        throw new Error(`An expense of ${amount} was approved and is not on its trip`);
      }
      if (guests) {
        await send(SET_GUESTS, {
          fields: {
            id: expense.id,
            businessTripId,
            nightsCount: nights,
            attendeesStay: entriesOf(guests).map(([person, nightsCount]) => ({
              attendeeId: people[person],
              nightsCount,
            })),
          },
        });
      }
      if (sharedBy) {
        await send(SPLIT, {
          expenseId: expense.id,
          shares: entriesOf(sharedBy).map(([person, weight]) => ({
            attendeeId: people[person],
            weight,
          })),
        });
      }
    }
  }

  for (const expense of EXAMPLE_OFFICE_EXPENSES) {
    const saved = await saveExpense(expense, addDaysToTimelessDate(today, expense.day), null);
    await decide([{ expense, saved }], addDaysToTimelessDate(today, expense.day + DAYS_UNTIL_PAID));
  }
  log(`Added ${EXAMPLE_OFFICE_EXPENSES.length} expenses of the office`);

  const trips: AddedTrip[] = [];
  let expenses = EXAMPLE_OFFICE_EXPENSES.length;
  for (const trip of EXAMPLE_TRIPS) {
    const firstDay = addDaysToTimelessDate(today, trip.from);
    const name = nameOfTrip(trip.travellers[0]!.who, firstDay);
    const { insertBusinessTrip: id } = await send<{ insertBusinessTrip: string }>(ADD_TRIP, {
      fields: {
        name,
        destinationCode: trip.country,
        destinationCity: trip.city,
        tripPurpose: trip.purpose,
        kind: trip.kind,
      },
    });
    for (const { who, until, privateDays } of trip.travellers) {
      await send(ADD_TRAVELLER, {
        fields: {
          businessTripId: id,
          attendeeId: people[who],
          arrivalDate: firstDay,
          departureDate: addDaysToTimelessDate(today, until ?? trip.until),
          privateDays,
          jobTitle: EXAMPLE_PEOPLE[who].jobTitle,
        },
      });
    }
    if (trip.stops) {
      await send(SET_STOPS, {
        fields: {
          id,
          stops: trip.stops.map(({ country, city, from, until, businessDays }) => ({
            countryCode: country,
            city,
            fromDate: addDaysToTimelessDate(firstDay, from),
            toDate: addDaysToTimelessDate(firstDay, until),
            businessDays,
          })),
        },
      });
    }
    const entries = [];
    for (const expense of trip.expenses) {
      entries.push({
        expense,
        saved: await saveExpense(expense, addDaysToTimelessDate(firstDay, expense.day), id),
      });
    }
    await decide(entries, addDaysToTimelessDate(today, trip.until + DAYS_UNTIL_PAID));
    await divide(id, trip);
    expenses += entries.length;
    trips.push({ id, name, shows: trip.shows });
    log(`Added ${name}: ${trip.shows}`);
  }

  return { trips, expenses };
}
