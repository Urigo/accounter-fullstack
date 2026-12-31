import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addExampleTrips,
  type AddedTrip,
} from '../demo-fixtures/example-trips/add-example-trips.js';
import {
  EXAMPLE_OFFICE_EXPENSES,
  EXAMPLE_TRIPS,
} from '../demo-fixtures/example-trips/examples.js';
import { CloudinaryProvider } from '../modules/app-providers/cloudinary.js';
import { ExchangeProvider } from '../modules/exchange-rates/providers/exchange.provider.js';
import { VatProvider } from '../modules/vat/providers/vat.provider.js';
import { payrollBusiness } from './helpers/payroll-business.js';

/**
 * `yarn example:trips` end to end: the examples go through the API of the whole application, and
 * the ceilings and excess expenses that come out are the ones worked out by hand below.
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
                throw new Error(`${String(key)} is stubbed in the example trips test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const business = payrollBusiness('example-trips');
const { OWNER, OWNER_ID, execute } = business;

/** What one unit of a currency is worth in ILS, on every day: a euro is 1.2 dollars. */
const VALUE_IN_ILS: Record<string, number> = { ILS: 1, USD: 3.5, EUR: 4.2, JPY: 0.025 };

type Row = {
  type: string;
  excessExpenditure: { raw: number } | null;
};
type Summary = { errors: string[] | null; ceilingIncrease: number | null; rows: Row[] };

let trips: AddedTrip[];
let expenses: number;
let summaries: Array<{
  summary: Summary;
  attendees: Array<{ name: string; summary: Summary }>;
}>;

const add = () =>
  addExampleTrips({
    send: (document, variables) => execute(OWNER, document, variables),
    businessId: OWNER_ID,
    today: '2026-09-30',
    withReceipts: true,
  });

/** The excess expenses of each category that has any, in dollars like the ceilings. */
const excessOf = ({ rows }: Summary) =>
  Object.fromEntries(
    rows
      .map(({ type, excessExpenditure }) => [
        type,
        Number(((excessExpenditure?.raw ?? 0) / VALUE_IN_ILS.USD!).toFixed(2)),
      ])
      .filter(([, excess]) => excess !== 0),
  );

beforeAll(async () => {
  vi.spyOn(CloudinaryProvider.prototype, 'uploadInvoiceToCloudinary').mockImplementation(
    async (content, ownerId) => ({
      fileUrl: `https://files.example.com/${ownerId}/${content.length}.pdf`,
      imageUrl: `https://files.example.com/${ownerId}/${content.length}.jpg`,
      publicId: 'example',
      resourceType: 'image',
    }),
  );
  vi.spyOn(ExchangeProvider.prototype, 'getExchangeRates').mockImplementation(
    async (from, to) => VALUE_IN_ILS[from]! / VALUE_IN_ILS[to]!,
  );
  vi.spyOn(VatProvider.prototype, 'getAllVatValues').mockReturnValue([
    { date: '2025-01-01', percentage: '0.18' },
  ]);
  await business.start(async () => {});
  ({ trips, expenses } = await add());
  summaries = await Promise.all(
    trips.map(
      async ({ id }) =>
        (
          await execute<{ businessTrip: (typeof summaries)[number] }>(
            OWNER,
            /* GraphQL */ `
              fragment Summary on BusinessTripSummary {
                errors
                ceilingIncrease
                rows {
                  type
                  excessExpenditure {
                    raw
                  }
                }
              }
              query ($id: UUID!) {
                businessTrip(id: $id) {
                  summary {
                    ...Summary
                  }
                  attendees {
                    name
                    summary {
                      ...Summary
                    }
                  }
                }
              }
            `,
            { id },
          )
        ).businessTrip,
    ),
  );
}, 180_000);

afterAll(async () => {
  await business.stop();
  vi.restoreAllMocks();
});

describe('the example trips', () => {
  it('are all added, named after the first traveller and the day of leaving', () => {
    expect(trips.map(({ name }) => name)).toEqual([
      'NoamE170726',
      'NoamE090826',
      'ItayE230826',
      'MayaE060926',
      'TamarE210926',
    ]);
    expect(expenses).toBe(
      EXAMPLE_OFFICE_EXPENSES.length +
        EXAMPLE_TRIPS.reduce((count, trip) => count + trip.expenses.length, 0),
    );
    for (const { summary } of summaries) {
      expect(summary.errors).toBeNull();
    }
  });

  it('recognise part of a hotel from the eighth night, and a car up to its daily ceiling', () => {
    // 7 nights up to 365, 4 more up to 75% of it: 2555 + 1095 of the 4180 paid; 5 days of a car
    // up to 80 a day, of 540
    expect(excessOf(summaries[0]!.summary)).toEqual({
      ACCOMMODATION: 530,
      CAR_RENTAL: 140,
      TOTAL: 670,
    });
  });

  it('go on counting nights from a trip that ended less than 14 days earlier', () => {
    const { summary } = summaries[1]!;
    // 5 of the 8 business days were in a country with higher ceilings
    expect(summary.ceilingIncrease).toBeCloseTo((0.25 * 5) / 8, 6);
    // first class above the price of business class: 6200 - 4900. The nights are the 12th to the
    // 19th, so 75% of what they cost is recognised: 260,000 yen (1857.14 dollars) and 630 dollars
    expect(excessOf(summary)).toEqual({
      FLIGHT: 1300,
      ACCOMMODATION: 621.79,
      TOTAL: 1921.79,
    });
  });

  it('measure no ceiling on a company event', () => {
    expect(excessOf(summaries[2]!.summary)).toEqual({});
  });

  it('measure each traveller of one hotel bill by their own nights', () => {
    const { attendees, summary } = summaries[3]!;
    // 450 euros, 540 dollars, a night against 365 and a quarter more
    expect(
      Object.fromEntries(attendees.map(attendee => [attendee.name, excessOf(attendee.summary)])),
    ).toEqual({
      'Maya Example': { ACCOMMODATION: 335, TOTAL: 335 },
      'Tamar Example': { ACCOMMODATION: 251.25, TOTAL: 251.25 },
    });
    expect(excessOf(summary)).toEqual({ ACCOMMODATION: 586.25, TOTAL: 586.25 });
  });

  it('raise the ceiling of a day for a traveller who claims no lodging', () => {
    // three days up to 171 and a quarter more, 641.25, of 700 euros (840 dollars)
    expect(excessOf(summaries[4]!.summary)).toEqual({
      TRAVEL_AND_SUBSISTENCE: 198.75,
      TOTAL: 198.75,
    });
  });

  it('leave charges that are complete and balanced', async () => {
    const { allCharges, employeeExpenses } = await execute<{
      allCharges: {
        nodes: Array<{
          validationData: { missingInfo: string[] };
          ledger: { balance: { isBalanced: boolean } | null; validate: { errors: string[] } };
        }>;
      };
      employeeExpenses: Array<{ status: string }>;
    }>(
      OWNER,
      /* GraphQL */ `
        query ($ownerId: UUID!) {
          allCharges(filters: { byOwners: [$ownerId] }) {
            nodes {
              validationData {
                missingInfo
              }
              ledger {
                balance {
                  isBalanced
                }
                validate {
                  errors
                }
              }
            }
          }
          employeeExpenses {
            status
          }
        }
      `,
      { ownerId: OWNER_ID },
    );
    const booked = employeeExpenses.filter(({ status }) => ['APPROVED', 'PAID'].includes(status));
    expect(allCharges.nodes).toHaveLength(booked.length);
    for (const charge of allCharges.nodes) {
      expect(charge.validationData.missingInfo).toEqual([]);
      expect(charge.ledger.validate.errors).toEqual([]);
      expect(charge.ledger.balance?.isBalanced).toBe(true);
    }
    expect(new Set(employeeExpenses.map(({ status }) => status))).toEqual(
      new Set(['SUBMITTED', 'REJECTED', 'APPROVED', 'PAID']),
    );
  });

  it('are refused by a business that has something in its books', async () => {
    await expect(add()).rejects.toThrow('already has charges, trips or expenses');
  });
});
