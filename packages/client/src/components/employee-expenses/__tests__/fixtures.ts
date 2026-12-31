import {
  BusinessTripExpenseCategories,
  Currency,
  EmployeeExpenseScope,
  EmployeeExpenseSource,
  EmployeeExpenseStatus,
} from '../../../gql/schema-types.js';

/** Synthetic expenses for the tests of the screens. No real people. */

export const HOTEL_TYPE = {
  id: 'hotel-type',
  name: 'Hotel',
  scope: EmployeeExpenseScope.Trip,
  tripCategory: BusinessTripExpenseCategories.Accommodation,
  needsReceipt: true,
  isActive: true,
};
export const TAXI_TYPE = {
  id: 'taxi-type',
  name: 'Taxi',
  scope: EmployeeExpenseScope.Both,
  tripCategory: BusinessTripExpenseCategories.TravelAndSubsistence,
  needsReceipt: true,
  isActive: true,
};

export const BERLIN = {
  id: 'berlin-maya',
  businessTripId: 'berlin',
  name: 'MayaE061226',
  destination: { id: 'DEU', name: 'Germany' },
  destinationCity: 'Berlin',
  purpose: 'Robotics fair',
  fromDate: '2026-12-06',
  toDate: '2026-12-10',
};

/** A taxi of ₪ 59.00 in the office's city, that was sent and waits for the bookkeeper */
export function expenseFixture(changes: Record<string, unknown> & { id: string }) {
  return {
    employeeId: 'maya',
    employeeName: 'Maya Example',
    type: { id: TAXI_TYPE.id, name: TAXI_TYPE.name },
    date: '2026-12-08',
    amount: { raw: 59, currency: Currency.Ils, formatted: '₪ 59.00' },
    vat: null,
    merchant: 'City Taxi',
    description: null,
    businessTripId: null,
    businessTripName: null,
    nights: null,
    flightClass: null,
    businessClassPriceUsd: null,
    rentalDays: null,
    isFuel: false,
    receiptUrl: 'https://files.example.com/receipt.pdf',
    receiptImageUrl: null,
    status: EmployeeExpenseStatus.Submitted,
    source: EmployeeExpenseSource.Accounter,
    submittedAt: '2026-12-09T09:00:00.000Z',
    waitsForManager: false,
    managerApprovedAt: null,
    decidedAt: null,
    rejectionReason: null,
    paidAt: null,
    isMarkedPaid: false,
    possibleDuplicate: false,
    updatedAt: '2026-12-07T09:00:00.000Z',
    charge: null,
    netSuiteTaxCodeId: null,
    netSuiteBooking: null,
    netSuiteDocument: null,
    ...changes,
  };
}
