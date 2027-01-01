// @vitest-environment happy-dom

import { act, type ComponentProps, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../gql/schema-types.js';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import { AccommodationsRow } from '../parts/accommodations-row.js';
import { CarRentalRow } from '../parts/car-rental-row.js';
import { FlightsRow } from '../parts/flights-row.js';
import { OtherRow } from '../parts/other-row.js';
import { Other } from '../parts/other.js';
import { TravelAndSubsistenceRow } from '../parts/travel-and-subsistence-row.js';

const { move, queryMock, update } = vi.hoisted(() => ({
  move: vi.fn(async () => true),
  queryMock: vi.fn(),
  update: vi.fn(async (_variables: { fields: Record<string, unknown> }) => ({ id: 'trip' })),
}));

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<object>()),
  useQuery: queryMock,
}));
vi.mock('../../../../hooks/use-update-business-trip-accommodations-expense.js', () => ({
  useUpdateBusinessTripAccommodationsExpense: () => ({
    fetching: false,
    updateBusinessTripAccommodationsExpense: update,
  }),
}));
vi.mock('../../../../hooks/use-update-business-trip-car-rental-expense.js', () => ({
  useUpdateBusinessTripCarRentalExpense: () => ({
    fetching: false,
    updateBusinessTripCarRentalExpense: update,
  }),
}));
vi.mock('../../../../hooks/use-update-business-trip-flights-expense.js', () => ({
  useUpdateBusinessTripFlightsExpense: () => ({
    fetching: false,
    updateBusinessTripFlightsExpense: update,
  }),
}));
vi.mock('../../../../hooks/use-update-business-trip-other-expense.js', () => ({
  useUpdateBusinessTripOtherExpense: () => ({
    fetching: false,
    updateBusinessTripOtherExpense: update,
  }),
}));
vi.mock('../../../../hooks/use-update-business-trip-travel-and-subsistence-expense.js', () => ({
  useUpdateBusinessTripTravelAndSubsistenceExpense: () => ({
    fetching: false,
    updateBusinessTripTravelAndSubsistenceExpense: update,
  }),
}));

vi.mock('../../../../hooks/use-move-business-trip-expense.js', () => ({
  useMoveBusinessTripExpense: () => ({ fetching: false, moveBusinessTripExpense: move }),
}));

// its tooltip and its confirmation each bring a button, one inside the other
vi.mock('../buttons/delete-business-trip-expense.js', () => ({
  DeleteBusinessTripExpense: () => <button type="button" aria-label="Remove Expense" />,
}));

const maya = { id: 'maya', name: 'Maya Example' };

/** What every kind of expense has: here one of € 90.00 that Maya paid */
const core = {
  id: 'expense',
  date: '2026-12-08',
  valueDate: '2026-12-08',
  amount: { formatted: '$ -100.00', raw: -100, currency: Currency.Usd },
  paidAmount: { formatted: '€ 90.00', raw: 90, currency: Currency.Eur },
  employee: maya,
  payedByEmployee: true,
  isFromEmployeeExpense: false,
  canChangeCategory: true,
  companyCost: null,
  shares: [{ attendee: maya, portion: 1 }],
  charges: [{ id: 'charge' }],
};
const flight = { path: [], class: null, businessClassPriceUsd: null, attendees: [maya] };
const hotel = {
  country: { id: 'DEU', name: 'Germany' },
  nightsCount: 2,
  attendeesStay: [{ id: 'maya', attendee: maya, nightsCount: 2 }],
};
const car = { days: 3, isFuelExpense: false };
const meal = { expenseType: 'Dinner' };
const other = {
  description: 'Fair ticket',
  deductibleExpense: true,
  educationChildMonths: null as number | null,
};

type Kind = 'flight' | 'hotel' | 'car' | 'meal' | 'other';

const onChange = vi.fn();

function row(kind: Kind, changes: Record<string, unknown> = {}): ReactElement {
  const props = { businessTripId: 'trip', onChange };
  // `getFragmentData` hands back what it is given, so a plain object stands in for a fragment
  const data = <T,>(details: object) => ({ ...core, ...details, ...changes }) as unknown as T;
  switch (kind) {
    case 'flight':
      return (
        <FlightsRow
          {...props}
          attendees={[maya]}
          data={data<ComponentProps<typeof FlightsRow>['data']>(flight)}
        />
      );
    case 'hotel':
      return (
        <AccommodationsRow
          {...props}
          data={data<ComponentProps<typeof AccommodationsRow>['data']>(hotel)}
        />
      );
    case 'car':
      return (
        <CarRentalRow {...props} data={data<ComponentProps<typeof CarRentalRow>['data']>(car)} />
      );
    case 'meal':
      return (
        <TravelAndSubsistenceRow
          {...props}
          data={data<ComponentProps<typeof TravelAndSubsistenceRow>['data']>(meal)}
        />
      );
    case 'other':
      return (
        <OtherRow
          {...props}
          isLongStay={false}
          data={data<ComponentProps<typeof OtherRow>['data']>(other)}
        />
      );
  }
}

function show(element: ReactElement): HTMLElement {
  return renderWithRouter(
    <table>
      <tbody>{element}</tbody>
    </table>,
  ).container;
}

async function press(container: ParentNode, label: string): Promise<void> {
  await act(async () => {
    container.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click();
    // the form checks its fields before it hands them on
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

describe('an expense of a trip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockReturnValue([
      { data: { businessTrip: { id: 'trip', attendees: [maya] } }, fetching: false },
      vi.fn(),
    ]);
  });

  it.each<Kind>(['flight', 'hotel', 'car', 'meal', 'other'])(
    'can be opened, corrected and saved: %s',
    async kind => {
      const container = show(row(kind));
      expect(container.textContent).toContain('€ 90.00');
      await press(container, 'Edit');
      expect(container.querySelector<HTMLInputElement>('input[name="amount"]')?.value).toBe('90');
      await press(container, 'Confirm Changes');
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0]![0].fields).toMatchObject({
        id: 'expense',
        businessTripId: 'trip',
        amount: 90,
        currency: Currency.Eur,
        employeeBusinessId: 'maya',
      });
      // the row is closed again
      expect(container.querySelector('input[name="amount"]')).toBeNull();
    },
  );

  it.each<Kind>(['flight', 'hotel', 'car', 'meal', 'other'])(
    'keeps what the employee sent as it was approved: %s',
    async kind => {
      const container = show(row(kind, { isFromEmployeeExpense: true, canChangeCategory: false }));
      expect(
        container.querySelector('a[href="/expenses?status=all&trip=trip"]')?.textContent,
      ).toBe('Employee expenses');
      expect(container.querySelector('button[aria-label="Remove Expense"]')).toBeNull();
      expect(container.querySelector('button[aria-label="Move to another category"]')).toBeNull();
      await press(container, 'Edit');
      expect(container.querySelector('input[name="amount"]')).toBeNull();
      await press(container, 'Confirm Changes');
      const { fields } = update.mock.calls[0]![0];
      expect(fields).not.toHaveProperty('amount');
      expect(fields).not.toHaveProperty('employeeBusinessId');
    },
  );

  it.each<[Kind, string]>([
    ['flight', 'Flight'],
    ['hotel', 'Hotel'],
    ['car', 'Car rental and its fuel'],
    ['meal', 'Meals and other daily costs'],
    ['other', 'Other'],
  ])('moves to any of the other categories: %s', async (kind, itsOwn) => {
    // one that came from NetSuite is not deleted here, and still may stand in the wrong place
    const container = show(row(kind, { isFromEmployeeExpense: true }));
    act(() => {
      container
        .querySelector('button[aria-label="Move to another category"]')!
        .dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
        );
    });
    const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items).toHaveLength(4);
    expect(items.map(item => item.textContent)).not.toContain(itsOwn);
    await act(async () => items[0]!.click());
    expect(move).toHaveBeenCalledWith({ expenseId: 'expense', category: expect.any(String) });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it.each<[Kind, Record<string, unknown>]>([
    ['flight', { attendees: [] }],
    ['hotel', { country: null, nightsCount: null, attendeesStay: [] }],
    ['car', { days: 0 }],
  ])('asks what a payment was for, and nothing about money that came back: %s', (kind, details) => {
    expect(show(row(kind, details)).textContent).toContain('Missing');
    const refund = show(
      row(kind, { ...details, amount: { formatted: '$ 100.00', raw: 100, currency: Currency.Usd } }),
    );
    expect(refund.textContent).toContain('$ 100.00');
    expect(refund.textContent).not.toContain('Missing');
  });

  it('gives a flight a route it did not have', async () => {
    const container = show(row('flight'));
    expect(container.textContent).toContain('Class: Missing');
    await press(container, 'Edit');
    await press(container, 'Add a stop');
    const stop = container.querySelector<HTMLInputElement>('input[placeholder="Destination"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(stop, 'BER');
      stop.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(container, 'Confirm Changes');
    expect(update.mock.calls[0]![0].fields).toMatchObject({ path: ['BER'] });
  });

  it('is school for children by the months that are entered, and no more without them', async () => {
    const container = show(row('other', { educationChildMonths: 10 }));
    expect(container.textContent).toContain('10 months of school, over all children');
    await press(container, 'Edit');
    const months = container.querySelector<HTMLInputElement>('input[name="educationChildMonths"]')!;
    expect(months.value).toBe('10');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(months, '');
      months.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(container, 'Confirm Changes');
    expect(update.mock.calls[0]![0].fields).toMatchObject({ educationChildMonths: null });
  });

  it.each([
    ['of a week', { start: '2026-12-06', end: '2026-12-11' }, false],
    ['of a year', { start: '2026-01-05', end: '2026-12-20' }, true],
    ['without dates', null, false],
  ])('is asked for months of school on a trip %s', async (_, dates, isAsked) => {
    const trip = { id: 'trip', dates, otherExpenses: [{ ...core, ...other }] };
    const { container } = renderWithRouter(
      <Other
        data={trip as unknown as ComponentProps<typeof Other>['data']}
        onChange={onChange}
      />,
    );
    await press(container, 'Edit');
    expect(container.querySelector('input[name="educationChildMonths"]') !== null).toBe(isAsked);
  });

  it('says which bill of the company it is a part of', () => {
    const container = show(
      row('hotel', {
        payedByEmployee: false,
        employee: null,
        companyCost: { supplier: 'Hotel Spree', reference: 'BILL-1' },
      }),
    );
    expect(container.textContent).toContain('The companyHotel Spree · BILL-1');
  });

  it('shows how a bill is split between the travellers', () => {
    const noam = { id: 'noam', name: 'Noam Example' };
    queryMock.mockReturnValue([
      { data: { businessTrip: { id: 'trip', attendees: [maya, noam] } }, fetching: false },
      vi.fn(),
    ]);
    const container = show(
      row('hotel', {
        shares: [
          { attendee: maya, portion: 0.75 },
          { attendee: noam, portion: 0.25 },
        ],
      }),
    );
    expect(container.textContent).toContain('Maya Example 75%');
    expect(container.textContent).toContain('Noam Example 25%');
  });
});
