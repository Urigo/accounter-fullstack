// @vitest-environment happy-dom

import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  BusinessTripKind,
  BusinessTripSummaryCategories,
  Currency,
  EmployeeExpenseStatus,
} from '../../../gql/schema-types.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { TravellerReport } from '../traveller-report/index.js';

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('react-router', async importOriginal => ({
  ...(await importOriginal<object>()),
  useParams: () => ({ businessTripId: 'berlin', attendeeId: 'maya' }),
}));

const usd = (raw: number) => ({ raw, currency: Currency.Usd });
const ils = (raw: number) => ({ raw, currency: Currency.Ils });

const maya = {
  id: 'maya',
  name: 'Maya Example',
  jobTitle: 'Engineer',
  travelNumber: 'MayaE061226',
  arrivalDate: '2026-12-06',
  departureDate: '2026-12-10',
  privateDays: 1,
  summary: {
    usdRate: 3,
    ceilingIncrease: 0.25,
    errors: null as string[] | null,
    rows: [
      {
        type: BusinessTripSummaryCategories.Accommodation,
        quantity: 4,
        totalForeignCurrency: usd(-2000),
        totalLocalCurrency: ils(-6000),
        taxableForeignCurrency: usd(-1825),
        taxableLocalCurrency: ils(-5475),
        maxTaxableForeignCurrency: usd(-1825),
        excessExpenditure: ils(525),
      },
    ],
  },
};
const noam = { ...maya, id: 'noam', name: 'Noam Example' };

const TRIP = {
  id: 'berlin',
  name: 'Berlin fair',
  kind: BusinessTripKind.Business as BusinessTripKind,
  purpose: 'Robotics fair',
  destinationCity: 'Berlin',
  destination: { id: 'DEU', name: 'Germany' },
  owner: { id: 'owner', name: 'Example Robotics Ltd' },
  stops: [
    {
      id: 'stop',
      country: { id: 'DEU', name: 'Germany' },
      city: 'Berlin',
      fromDate: '2026-12-06',
      toDate: '2026-12-10',
      businessDays: 4,
    },
  ],
  attendees: [maya, noam],
  flightExpenses: [],
  accommodationExpenses: [
    {
      id: 'hotel',
      date: '2026-12-10',
      amount: usd(-4000),
      paidAmount: usd(4000),
      payedByEmployee: false,
      employee: null,
      companyCost: { supplier: 'Hotel Spree', reference: 'BILL-1' },
      shares: [
        { attendee: { id: 'maya' }, portion: 0.5 },
        { attendee: { id: 'noam' }, portion: 0.5 },
      ],
      country: { id: 'DEU', name: 'Germany' },
      attendeesStay: [{ id: 'maya', attendee: { id: 'maya' }, nightsCount: 4 }],
    },
  ],
  travelAndSubsistenceExpenses: [],
  carRentalExpenses: [],
  otherExpenses: [],
  employeeExpenses: [] as Array<{ id: string; employeeId: string; status: EmployeeExpenseStatus }>,
};

function show(changes: Partial<typeof TRIP> = {}): HTMLElement {
  queryMock.mockReturnValue([
    { data: { businessTrip: { ...TRIP, ...changes } }, fetching: false },
    vi.fn(),
  ]);
  return renderWithRouter(<TravellerReport />).container;
}

const factsOf = (container: ParentNode) =>
  Object.fromEntries(
    [...container.querySelectorAll('dl > div')].map(fact =>
      [...fact.children].map(({ textContent }) => textContent),
    ),
  );

describe('the report of one traveller', () => {
  it('says who travelled, where, for how long and by which ceilings', () => {
    const container = show();
    expect(container.querySelector('header')?.textContent).toContain('Example Robotics Ltd');
    expect(factsOf(container)).toEqual({
      Traveller: 'Maya Example',
      Role: 'Engineer',
      'Main country': 'Berlin, Germany',
      Dates: '06/12/26 – 10/12/26',
      Length: '5 days · 4 nights · 1 private day',
      'Higher ceilings': 'Yes, 25% higher',
      'Dollar rate': '₪ 3.000',
      'Lodging claimed': 'Yes',
      'What the trip is for': 'Robotics fair',
    });
  });

  it('counts only this traveller’s part of a shared bill', () => {
    const [, , lines] = show().querySelectorAll('table');
    const cells = [...lines!.querySelectorAll('tbody td, tfoot td')].map(cell => cell.textContent);
    expect(cells).toEqual([
      '10/12/26',
      'Hotel · Germany · 4 nights',
      'The company · Hotel Spree · BILL-1',
      '$ 4,000.00',
      '50%',
      '$ 2,000.00',
      'Total',
      '$ 2,000.00',
    ]);
  });

  it('leads to the reports of the others on the trip', () => {
    const container = show();
    expect(
      container.querySelector('a[href="/business-trips/berlin/travellers/noam"]')?.textContent,
    ).toBe('Noam Example');
  });

  it('warns about what is not in it yet', () => {
    const container = show({
      attendees: [{ ...maya, summary: { ...maya.summary, errors: ['The hotel has no nights'] } }],
      employeeExpenses: [
        { id: 'a', employeeId: 'maya', status: EmployeeExpenseStatus.Submitted },
        { id: 'b', employeeId: 'maya', status: EmployeeExpenseStatus.Approved },
        { id: 'c', employeeId: 'noam', status: EmployeeExpenseStatus.Submitted },
      ],
    });
    expect(container.textContent).toContain('The hotel has no nights');
    expect(container.textContent).toContain(
      '1 expense of this traveller waits for approval and is not in the report.',
    );
  });

  it('has no ceilings and no papers to attach for an event of the employees', () => {
    const container = show({ kind: BusinessTripKind.Welfare });
    expect(container.textContent).toContain('Report of an event for the employees');
    expect(container.textContent).not.toContain('Boarding passes');
    expect(factsOf(container)).not.toHaveProperty('Higher ceilings');
  });
});
