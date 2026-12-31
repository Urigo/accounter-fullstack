// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { BusinessTripSummaryCategories, Currency } from '../../../../gql/schema-types.js';
import { renderWithRouter } from '../../../../test-utils/render-with-router.js';
import {
  excessInDollars,
  quantityLabel,
  SummaryTable,
  type TripSummaryRow,
} from '../parts/summary-table.js';

const usd = (raw: number) => ({ raw, currency: Currency.Usd });
const ils = (raw: number) => ({ raw, currency: Currency.Ils });

const row = (
  type: BusinessTripSummaryCategories,
  spent: number,
  recognised: number,
  quantity: number | null = null,
): TripSummaryRow => ({
  type,
  quantity,
  totalForeignCurrency: usd(-spent),
  totalLocalCurrency: ils(-spent * 3),
  taxableForeignCurrency: usd(-recognised),
  taxableLocalCurrency: ils(-recognised * 3),
  maxTaxableForeignCurrency: usd(-recognised),
  excessExpenditure: ils((spent - recognised) * 3),
});

const hotel = row(BusinessTripSummaryCategories.Accommodation, 500, 400, 2);
const flight = row(BusinessTripSummaryCategories.Flight, 300, 300);
const total = row(BusinessTripSummaryCategories.Total, 800, 700);

const cells = (element: React.ReactElement): string[][] =>
  [...renderWithRouter(element).container.querySelectorAll('tr')].map(tr =>
    [...tr.children].map(cell => cell.textContent),
  );

describe('the summary of a trip', () => {
  it('lists the kinds in the order of the report, with the excess of each', () => {
    const [head, ...rows] = cells(<SummaryTable rows={[total, hotel, flight]} capped asCosts />);
    expect(head).toEqual([
      'Expense Type',
      'Nights or days',
      'Total $',
      'Total ₪',
      'Ceiling $',
      'Recognised $',
      'Recognised ₪',
      'Excess $',
      'Excess ₪',
    ]);
    expect(rows).toEqual([
      ['Flight', '', '$ 300.00', '₪ 900.00', '–', '$ 300.00', '₪ 900.00', '$ 0.00', '₪ 0.00'],
      [
        'Hotel',
        '2 nights',
        '$ 500.00',
        '₪ 1,500.00',
        '$ 400.00',
        '$ 400.00',
        '₪ 1,200.00',
        '$ 100.00',
        '₪ 300.00',
      ],
      ['Total', '', '$ 800.00', '₪ 2,400.00', '–', '$ 700.00', '₪ 2,100.00', '$ 100.00', '₪ 300.00'],
    ]);
  });

  it('shows no ceilings for an event for the employees', () => {
    const [, hotelRow] = cells(<SummaryTable rows={[hotel]} capped={false} asCosts />);
    expect(hotelRow![1]).toBe('');
    expect(hotelRow![4]).toBe('–');
  });

  it('shows each amount once when the books are in dollars', () => {
    const inDollars = {
      ...hotel,
      totalLocalCurrency: usd(-500),
      taxableLocalCurrency: usd(-400),
      excessExpenditure: usd(100),
    };
    const [head] = cells(<SummaryTable rows={[inDollars]} capped />);
    expect(head).toEqual([
      'Expense Type',
      'Nights or days',
      'Total $',
      'Ceiling $',
      'Recognised $',
      'Excess $',
    ]);
  });
});

describe('quantityLabel', () => {
  it('counts nights of a hotel, and days of the others', () => {
    expect(quantityLabel(hotel)).toBe('2 nights');
    expect(
      quantityLabel({ type: BusinessTripSummaryCategories.TravelAndSubsistence, quantity: 1 }),
    ).toBe('1 day');
    // a car that two travellers shared for three days
    expect(quantityLabel({ type: BusinessTripSummaryCategories.CarRental, quantity: 1.5 })).toBe(
      '1.5 days',
    );
    expect(quantityLabel({ type: BusinessTripSummaryCategories.Flight, quantity: null })).toBe('');
  });
});

describe('excessInDollars', () => {
  it('is what was spent above the recognised part, never below nothing', () => {
    expect(excessInDollars(hotel)).toBe(100);
    expect(excessInDollars(row(BusinessTripSummaryCategories.Other, 100, 120))).toBe(0);
  });
});
