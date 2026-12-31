import {
  BusinessTripExpenseCategories,
  BusinessTripSummaryCategories,
  FlightClass,
} from '../gql/schema-types.js';
import { t, tc } from '../i18n/index.js';

export const TRIP_CATEGORY_LABELS: Record<BusinessTripExpenseCategories, string> = {
  [BusinessTripExpenseCategories.Flight]: t('Flight'),
  [BusinessTripExpenseCategories.Accommodation]: t('Hotel'),
  [BusinessTripExpenseCategories.TravelAndSubsistence]: t('Meals and other daily costs'),
  [BusinessTripExpenseCategories.CarRental]: t('Car rental and its fuel'),
  [BusinessTripExpenseCategories.Other]: tc('trip expense', 'Other'),
};

/** The rows of a trip's summary, in the order a report of a trip lists them. */
export const TRIP_SUMMARY_LABELS: Record<BusinessTripSummaryCategories, string> = {
  [BusinessTripSummaryCategories.Flight]: TRIP_CATEGORY_LABELS.FLIGHT,
  [BusinessTripSummaryCategories.Accommodation]: TRIP_CATEGORY_LABELS.ACCOMMODATION,
  [BusinessTripSummaryCategories.TravelAndSubsistence]: TRIP_CATEGORY_LABELS.TRAVEL_AND_SUBSISTENCE,
  [BusinessTripSummaryCategories.CarRental]: TRIP_CATEGORY_LABELS.CAR_RENTAL,
  [BusinessTripSummaryCategories.Other]: TRIP_CATEGORY_LABELS.OTHER,
  [BusinessTripSummaryCategories.Total]: t('Total'),
};

const SUMMARY_ORDER = Object.keys(TRIP_SUMMARY_LABELS);

/** The server answers with the categories in no fixed order. */
export function inSummaryOrder<Row extends { readonly type: string }>(rows: readonly Row[]): Row[] {
  return rows.toSorted((a, b) => SUMMARY_ORDER.indexOf(a.type) - SUMMARY_ORDER.indexOf(b.type));
}

/** Whether money came back: what an expense of a trip cost is below 0 */
export function isRefund(amount: { readonly raw: number } | null | undefined): boolean {
  return !!amount && amount.raw > 0;
}

/** Lodging, subsistence and car rental have a ceiling a day; the other rows have none to show. */
export function hasCeiling(type: string): boolean {
  return (
    type === BusinessTripSummaryCategories.Accommodation ||
    type === BusinessTripSummaryCategories.TravelAndSubsistence ||
    type === BusinessTripSummaryCategories.CarRental
  );
}

export const FLIGHT_CLASS_LABELS: Record<FlightClass, string> = {
  [FlightClass.Economy]: t('Economy'),
  [FlightClass.PremiumEconomy]: t('Premium economy'),
  [FlightClass.Business]: t('Business class'),
  [FlightClass.FirstClass]: t('First class'),
};

/** The class of a flight, which the schema gives as plain text. */
export function flightClassLabel(flightClass: string | null | undefined): string | null {
  return flightClass
    ? ((FLIGHT_CLASS_LABELS as Record<string, string>)[flightClass] ?? flightClass)
    : null;
}

export const FLIGHT_CLASS_OPTIONS = Object.entries(FLIGHT_CLASS_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export function nightsLabel(nights: number): string {
  return nights === 1 ? t('1 night') : t('{count} nights', { count: nights });
}

export function daysLabel(days: number): string {
  return days === 1 ? t('1 day') : t('{count} days', { count: days });
}

/** Months of school that an expense pays for, counted for each child */
export function schoolMonthsLabel(months: number): string {
  return months === 1
    ? t('1 month of school for a child')
    : t('{count} months of school, over all children', { count: months });
}

/** Days a traveller added to the trip for themselves */
export function privateDaysLabel(days: number): string {
  return days === 1 ? t('1 private day') : t('{count} private days', { count: days });
}
