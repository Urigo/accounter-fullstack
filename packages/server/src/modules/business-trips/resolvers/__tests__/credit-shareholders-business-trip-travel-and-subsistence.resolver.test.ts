import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { Currency } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { EmployeesProvider } from '../../../salaries/providers/employees.provider.js';
import { BusinessTripAttendeesProvider } from '../../providers/business-trips-attendees.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../../providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../../providers/business-trips-expenses-travel-and-subsistence.provider.js';
import { BusinessTripTaxVariablesProvider } from '../../providers/business-trips-tax-variables.provider.js';
import { BusinessTripsProvider } from '../../providers/business-trips.provider.js';
import { creditShareholdersBusinessTripTravelAndSubsistence } from '../credit-shareholders-business-trip-travel-and-subsistence.resolver.js';

const mocks = vi.hoisted(() => ({
  businessTripSummary: vi.fn(),
  createTravelAndSubsistenceExpense: vi.fn(
    async (_context: unknown, fields: { employeeBusinessId: string; amount: number }) =>
      `expense-${fields.employeeBusinessId}`,
  ),
}));

vi.mock('../business-trip-summary.resolver.js', () => ({
  businessTripSummary: mocks.businessTripSummary,
}));

vi.mock('../../helpers/business-trips-expenses.helper.js', () => ({
  createTravelAndSubsistenceExpense: mocks.createTravelAndSubsistenceExpense,
}));

/*
 * A business trip summary reports expense amounts as negative (money spent): the T&S row's
 * maxTaxableForeignCurrency is the (negative) ceiling and taxableForeignCurrency is the
 * (negative) amount already used under it. The credit distributes the unused part of the
 * ceiling to controlling shareholders, each capped by their own personal ceiling minus what
 * they already paid. All values below are made up.
 */

const TRIP_ID = 'trip';
const SHAREHOLDER_ID = 'shareholder';
const DAY = '2025-03-02';

type PaidExpense = { amount: string; currency?: Currency };

function makeInjector(options: {
  maxTaxable: number;
  taxable: number;
  paidExpenses?: PaidExpense[];
  exchangeRate?: number;
}) {
  const { maxTaxable, taxable, paidExpenses = [], exchangeRate = 1 } = options;

  mocks.businessTripSummary.mockResolvedValue({
    rows: [
      {
        type: 'TRAVEL_AND_SUBSISTENCE',
        maxTaxableForeignCurrency: Promise.resolve({ raw: maxTaxable, currency: Currency.Usd }),
        taxableForeignCurrency: Promise.resolve({ raw: taxable, currency: Currency.Usd }),
      },
    ],
    errors: undefined,
  });

  const tnsExpenses = paidExpenses.map((expense, index) => ({
    id: `paid-${index}`,
    payed_by_employee: true,
    employee_business_id: SHAREHOLDER_ID,
    currency: expense.currency ?? Currency.Usd,
    amount: expense.amount,
    date: DAY,
  }));

  const getExchangeRates = vi.fn(async () => exchangeRate);
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ledgerLock: null,
          defaultCryptoConversionFiatCurrency: Currency.Usd,
        }),
      },
    ],
    [
      BusinessTripsProvider,
      {
        getBusinessTripsByIdLoader: {
          load: async () => ({ id: TRIP_ID, name: 'Trip', destination: 'US' }),
        },
      },
    ],
    [
      BusinessTripAttendeesProvider,
      {
        getBusinessTripsAttendeesByBusinessTripIdLoader: {
          load: async () => [{ id: SHAREHOLDER_ID, name: 'Dana', arrival: DAY, departure: DAY }],
        },
      },
    ],
    [
      EmployeesProvider,
      {
        getEmployeesByIdLoader: {
          loadMany: async () => [
            {
              business_id: SHAREHOLDER_ID,
              role_status: 'Controlling shareholder',
              first_name: 'Dana',
            },
          ],
        },
      },
    ],
    [
      BusinessTripAccommodationsExpensesProvider,
      { getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader: { load: async () => [] } },
    ],
    [
      BusinessTripTravelAndSubsistenceExpensesProvider,
      {
        getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader: {
          load: async () => tnsExpenses,
        },
      },
    ],
    [
      BusinessTripTaxVariablesProvider,
      {
        getTaxVariablesByDateLoader: {
          load: async () => ({
            max_tns_with_accommodation: '100',
            max_tns_without_accommodation: '500',
            max_car_rental_per_day: '50',
          }),
        },
      },
    ],
    [ExchangeProvider, { getExchangeRates }],
  ]);

  return {
    injector: { get: (token: unknown) => providers.get(token) } as unknown as Injector,
    getExchangeRates,
  };
}

async function credit(options: Parameters<typeof makeInjector>[0]) {
  mocks.createTravelAndSubsistenceExpense.mockClear();
  const { injector } = makeInjector(options);
  const resolver = creditShareholdersBusinessTripTravelAndSubsistence as unknown as (
    parent: unknown,
    args: { businessTripId: string },
    context: { injector: Injector },
  ) => Promise<string[]>;

  return Promise.all(await resolver({}, { businessTripId: TRIP_ID }, { injector }));
}

function createdAmounts() {
  return mocks.createTravelAndSubsistenceExpense.mock.calls.map(([, fields]) => fields.amount);
}

describe('creditShareholdersBusinessTripTravelAndSubsistence', () => {
  it('credits the unused part of the summary ceiling to a shareholder', async () => {
    const ids = await credit({ maxTaxable: -1000, taxable: -200 });

    expect(ids).toEqual([`expense-${SHAREHOLDER_ID}`]);
    expect(createdAmounts()).toEqual([500]);
  });

  it('scales the credit down when the unused ceiling is below the personal allowances', async () => {
    const ids = await credit({ maxTaxable: -1000, taxable: -800 });

    expect(ids).toEqual([`expense-${SHAREHOLDER_ID}`]);
    expect(createdAmounts()).toEqual([200]);
  });

  it('subtracts expenses the shareholder already paid from their allowance', async () => {
    const ids = await credit({
      maxTaxable: -1000,
      taxable: -200,
      paidExpenses: [{ amount: '-100' }],
    });

    expect(ids).toEqual([`expense-${SHAREHOLDER_ID}`]);
    expect(createdAmounts()).toEqual([400]);
  });

  it('converts already-paid foreign-currency expenses before subtracting them', async () => {
    const ids = await credit({
      maxTaxable: -1000,
      taxable: -200,
      paidExpenses: [{ amount: '-100', currency: Currency.Eur }],
      exchangeRate: 4,
    });

    expect(ids).toEqual([`expense-${SHAREHOLDER_ID}`]);
    expect(createdAmounts()).toEqual([100]);
  });

  it('creates nothing for a shareholder already at their ceiling', async () => {
    const ids = await credit({
      maxTaxable: -1000,
      taxable: -800,
      paidExpenses: [{ amount: '-500' }],
    });

    expect(ids).toEqual([]);
    expect(mocks.createTravelAndSubsistenceExpense).not.toHaveBeenCalled();
  });

  it('creates nothing when the trip ceiling has already been fully used', async () => {
    const ids = await credit({
      maxTaxable: -1000,
      taxable: -1000,
      paidExpenses: [{ amount: '-500' }],
    });

    expect(ids).toEqual([]);
    expect(mocks.createTravelAndSubsistenceExpense).not.toHaveBeenCalled();
  });
});
