import { Injector } from 'graphql-modules';
import type { BusinessTripAttendeeStayInput } from '../../../__generated__/types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { DefaultCurrencies } from '../../exchange-rates/providers/exchange.provider.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripExpenseSharesProvider } from '../providers/business-trips-expense-shares.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../providers/business-trips-expenses-accommodations.provider.js';
import type {
  IGetAllTaxVariablesResult,
  IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsResult,
  IGetLastFlightByDateAndAttendeeIdResult,
} from '../types.js';
import {
  AttendeeInfo,
  BusinessTripError,
  emptySummaryCategory,
  getExpenseAmountsData,
  isRefund,
  refundsLast,
  ReportMetaData,
  SummaryCategoryData,
  SummaryData,
} from './business-trip-report.helper.js';
import { splitExpense } from './trip-expense-shares.helper.js';

type AccommodationTaxVariables = {
  upToSevenNights: number;
  eightOrMoreNights: number;
};

export async function accommodationExpenseDataCollector(
  injector: Injector,
  businessTripExpenses: IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsResult[],
  partialSummaryData: Partial<SummaryData>,
  limitFactor: number,
  taxVariables: IGetAllTaxVariablesResult,
  {
    attendees: attendeesMap,
    usdRate,
    currencies,
  }: Pick<ReportMetaData, 'attendees' | 'usdRate' | 'currencies'>,
): Promise<number> {
  // populate category
  const category = (partialSummaryData['ACCOMMODATION'] ??= emptySummaryCategory());

  // set actual expense amounts and collect attendee accommodation data
  const attendeesAccommodationMap = new Map<
    string,
    { localAmount: number; usdAmount: number; nights: number }
  >();

  // update total amounts and fill attendees accommodation map by expenses
  await refundsLast(businessTripExpenses, async businessTripExpense => {
    const { localAmount, usdAmount } = await (isRefundOfNoNight(businessTripExpense)
      ? lowerAccommodation(
          injector,
          businessTripExpense,
          [...attendeesMap.keys()],
          attendeesAccommodationMap,
          category,
          currencies,
        )
      : expenseAccommodationTaxableAmounts(
          injector,
          businessTripExpense,
          attendeesAccommodationMap,
          currencies,
        ));
    category.local.total += localAmount;
    category.usd.total += usdAmount;
  });

  // get tax variables
  const accommodationTaxVariables = getAccommodationTaxVariablesUSD(limitFactor, taxVariables);

  category.quantity = [...attendeesAccommodationMap.values()].reduce(
    (sum, { nights }) => sum + nights,
    0,
  );

  let unAccommodatedDays = 0;

  // update taxable amounts and max taxable amounts by attendees
  await Promise.all(
    Array.from(attendeesMap.entries()).map(async ([attendeeId, attendeeInfo]) => {
      const { taxableLocal, taxableUsd, maxTaxableUsd, unAccommodatedAttendeeDays } =
        await attendeeAccommodationTaxableAmounts(
          injector,
          attendeeId,
          attendeeInfo,
          accommodationTaxVariables,
          attendeesAccommodationMap.get(attendeeId),
        );

      category.local.maxTaxable += maxTaxableUsd * usdRate;
      category.usd.maxTaxable += maxTaxableUsd;
      category.local.taxable += taxableLocal;
      category.usd.taxable += taxableUsd;

      unAccommodatedDays += unAccommodatedAttendeeDays;
    }),
  );

  return unAccommodatedDays;
}

export function getAccommodationTaxVariablesUSD(
  limitFactor: number,
  taxVariables: IGetAllTaxVariablesResult,
): AccommodationTaxVariables {
  const { max_accommodation_per_night_first_7_nights, max_accommodation_per_night_nights_8_to_90 } =
    taxVariables;
  const upToSevenNights = Number(max_accommodation_per_night_first_7_nights) * limitFactor;
  const eightOrMoreNights = Number(max_accommodation_per_night_nights_8_to_90) * limitFactor;

  if (Number.isNaN(upToSevenNights) || Number.isNaN(eightOrMoreNights)) {
    throw new BusinessTripError('Tax variables are not set');
  }

  return {
    upToSevenNights,
    eightOrMoreNights,
  };
}

/** What came back for lodging needs no nights: it lowers what the nights cost that were paid for */
export function isRefundOfNoNight(
  expense: Pick<
    IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsResult,
    'amount' | 'nights_count'
  >,
): boolean {
  return !expense.nights_count && isRefund(expense);
}

/** The nights a lodging expense paid for: without them it cannot be measured against a ceiling */
export function requireNightsCount({
  id,
  nights_count,
}: Pick<
  IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsResult,
  'id' | 'nights_count'
>): number {
  if (!nights_count) {
    throw new BusinessTripError(
      `Accommodation expenses: expense ID ${id} is missing its nights count`,
    );
  }

  if (!Number.isInteger(nights_count)) {
    throw new BusinessTripError(
      `Accommodation expenses: the nights count of expense ID ${id} must be an integer`,
    );
  }

  return nights_count;
}

/** Takes what came back off what the lodging of each traveller cost, by their parts of it */
async function lowerAccommodation(
  injector: Injector,
  refund: IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsResult,
  attendeeIds: readonly string[],
  attendeesAccommodationMap: Map<
    string,
    { localAmount: number; usdAmount: number; nights: number }
  >,
  { local, usd }: SummaryCategoryData,
  currencies: DefaultCurrencies,
) {
  const [{ localAmount, usdAmount }, shares] = await Promise.all([
    getExpenseAmountsData(injector, refund, currencies),
    injector.get(BusinessTripExpenseSharesProvider).getSharesByExpenseIdLoader.load(refund.id),
  ]);
  for (const [attendeeId, portion] of splitExpense(refund, attendeeIds, shares)) {
    const accommodation = attendeesAccommodationMap.get(attendeeId);
    if (accommodation?.nights) {
      accommodation.localAmount += localAmount * portion;
      accommodation.usdAmount += usdAmount * portion;
    } else {
      // no night of theirs was paid for, so there is no excess that it could lower
      local.taxable += localAmount * portion;
      usd.taxable += usdAmount * portion;
    }
  }
  return { localAmount, usdAmount };
}

async function expenseAccommodationTaxableAmounts(
  injector: Injector,
  businessTripExpense: IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsResult,
  attendeesAccommodationMap: Map<
    string,
    { localAmount: number; usdAmount: number; nights: number }
  >,
  currencies: DefaultCurrencies,
) {
  const { localAmount, usdAmount } = await getExpenseAmountsData(
    injector,
    businessTripExpense,
    currencies,
  );

  const nightsCount = requireNightsCount(businessTripExpense);

  const localAmountPerNight = localAmount / nightsCount;
  const usdAmountPerNight = usdAmount / nightsCount;

  const attendeesStay = businessTripExpense.attendees_stay.filter(
    Boolean,
  ) as BusinessTripAttendeeStayInput[];
  let cumulativeExpenseAccommodationNights = 0;

  attendeesStay.map(({ attendeeId, nightsCount = 0 }) => {
    cumulativeExpenseAccommodationNights += nightsCount;

    if (!attendeesAccommodationMap.has(attendeeId)) {
      attendeesAccommodationMap.set(attendeeId, {
        nights: nightsCount,
        localAmount: localAmountPerNight * nightsCount,
        usdAmount: usdAmountPerNight * nightsCount,
      });
      return;
    }

    const attendeeAccommodationData = attendeesAccommodationMap.get(attendeeId)!;
    attendeesAccommodationMap.set(attendeeId, {
      nights: attendeeAccommodationData.nights + nightsCount,
      localAmount: attendeeAccommodationData.localAmount + localAmountPerNight * nightsCount,
      usdAmount: attendeeAccommodationData.usdAmount + usdAmountPerNight * nightsCount,
    });
  });

  if (cumulativeExpenseAccommodationNights !== businessTripExpense.nights_count) {
    console.error(
      `Attendees nights count (${cumulativeExpenseAccommodationNights}) doesn't match total nights count (${businessTripExpense.nights_count}) for expense ID ${businessTripExpense.id}`,
    );
    throw new BusinessTripError('Accommodation expenses: attendees nights count mismatch');
  }

  return { localAmount, usdAmount };
}

export async function attendeeAccommodationTaxableAmounts(
  injector: Injector,
  attendeeId: string,
  attendeeInfo: Pick<AttendeeInfo, 'nightsCount' | 'arrival'>,
  accommodationTaxVariables: AccommodationTaxVariables,
  attendeeAccommodationData?: { nights: number; localAmount: number; usdAmount: number },
) {
  const { nightsCount: totalNights, arrival } = attendeeInfo;

  if (!totalNights) {
    // no nights, no accommodation
    return {
      taxableLocal: 0,
      taxableUsd: 0,
      maxTaxableUsd: 0,
      unAccommodatedAttendeeDays: 0,
    };
  }

  if (totalNights && !attendeeAccommodationData) {
    // no accommodation data, no accommodation
    return {
      taxableLocal: 0,
      taxableUsd: 0,
      maxTaxableUsd: 0,
      unAccommodatedAttendeeDays: totalNights + 1,
    };
  }

  if (arrival === null) {
    console.error(`Arrival date not found for attendee ID ${attendeeId}`);
    throw new BusinessTripError('Accommodation expenses: arrival date not found');
  }

  const prevAccommodatedNights = await sumAccommodatedNightsOnPreviousConsecutiveTrips(
    injector,
    attendeeId,
    arrival,
  );

  // validate attendee accommodation data
  const { nights: accommodationNights, localAmount, usdAmount } = attendeeAccommodationData!;

  if (accommodationNights > totalNights) {
    console.error(
      `Accommodated nights (${accommodationNights}) exceed total nights (${totalNights})`,
    );
    throw new BusinessTripError(
      'Accommodation expenses: accommodated nights exceed total nights stay',
    );
  }

  // calculate taxable amount
  const maxTaxableUsd = calculateMaxTaxableAttendeeAmountWithPrevTrips(
    accommodationNights,
    prevAccommodatedNights,
    accommodationTaxVariables,
  );

  const unAccommodatedAttendeeDays =
    totalNights > accommodationNights ? totalNights - accommodationNights : 0;

  const effectiveTaxableUsd = calculateEffectiveTaxableAmountOverWeek(
    usdAmount,
    accommodationNights,
    prevAccommodatedNights,
    accommodationTaxVariables,
  );
  const taxableUsd = Math.max(effectiveTaxableUsd, maxTaxableUsd); // amounts are negative, so we take the max (abs min)
  const taxableLocal = usdAmount === 0 ? localAmount : localAmount * (taxableUsd / usdAmount);

  return { taxableLocal, taxableUsd, maxTaxableUsd, unAccommodatedAttendeeDays };
}

function calculateEffectiveTaxableAmountOverWeek(
  amount: number,
  nights: number,
  prevNights: number,
  accommodationTaxVariables: AccommodationTaxVariables,
): number {
  if (prevNights + nights < 7) {
    return amount;
  }
  if (prevNights > 7) {
    return calculateEffectiveTaxableAmount(amount, nights, accommodationTaxVariables);
  }
  const leftAccommodatedNightsUnderWeek = 7 - prevNights;
  const dailyAmount = amount / nights;

  // calculate leftAccommodatedNightsUnderWeek with full tax rate
  const fullTaxableNightsAmount = leftAccommodatedNightsUnderWeek * dailyAmount;

  // calculate rest of the days with lower tax rate
  const overSevenNights = Math.max(0, nights - leftAccommodatedNightsUnderWeek);
  const partialTaxableNightsAmount = overSevenNights * dailyAmount;

  return (
    fullTaxableNightsAmount +
    calculateEffectiveTaxableAmount(
      partialTaxableNightsAmount,
      overSevenNights,
      accommodationTaxVariables,
    )
  );
}

function calculateMaxTaxableAttendeeAmount(
  totalAttendeeNights: number,
  { upToSevenNights, eightOrMoreNights }: AccommodationTaxVariables,
): number {
  if (totalAttendeeNights === 0) {
    return 0;
  }

  let maxTaxableUsd = 0;

  if (totalAttendeeNights <= 7) {
    // up to 7 days
    maxTaxableUsd += totalAttendeeNights * upToSevenNights;
  } else if (totalAttendeeNights > 90) {
    // over 90 days
    maxTaxableUsd += totalAttendeeNights * eightOrMoreNights;
  } else {
    // 8 to 90 days
    const remainingNights = totalAttendeeNights - 7;
    maxTaxableUsd += 7 * upToSevenNights + remainingNights * upToSevenNights * 0.75;
  }

  maxTaxableUsd *= -1;

  return maxTaxableUsd;
}

function calculateMaxTaxableAttendeeAmountWithPrevTrips(
  totalAttendeeNights: number,
  prevAccommodatedNights: number,
  accommodationTaxVariables: AccommodationTaxVariables,
): number {
  if (!prevAccommodatedNights) {
    // case no previous trips, regular calculation of current trip
    return calculateMaxTaxableAttendeeAmount(totalAttendeeNights, accommodationTaxVariables);
  }

  if (prevAccommodatedNights + totalAttendeeNights > 90) {
    // case over 90 days, regular calculation of all days
    return calculateMaxTaxableAttendeeAmount(
      prevAccommodatedNights + totalAttendeeNights,
      accommodationTaxVariables,
    );
  }

  // case 8 to 90 days, calculate current trip taxable amount
  const allConsecutiveTripsTaxableAmount = calculateMaxTaxableAttendeeAmount(
    prevAccommodatedNights + totalAttendeeNights,
    accommodationTaxVariables,
  );
  const prevTripsTaxableAmount = calculateMaxTaxableAttendeeAmount(
    prevAccommodatedNights,
    accommodationTaxVariables,
  );
  const currentTripTaxableAmount = allConsecutiveTripsTaxableAmount - prevTripsTaxableAmount;
  return currentTripTaxableAmount;
}

function calculateEffectiveTaxableAmount(
  amount: number,
  accommodatedNights: number,
  accommodationTaxVariables: AccommodationTaxVariables,
): number {
  const minTaxableAmount = accommodatedNights * accommodationTaxVariables.eightOrMoreNights * -1; // negative amount since we're dealing with expenses

  if (amount > minTaxableAmount) {
    // dealing with negative amounts so sign is flipped
    return amount;
  }
  if (amount * 0.75 < minTaxableAmount) {
    // dealing with negative amounts so sign is flipped
    return amount * 0.75;
  }
  return minTaxableAmount;
}

/**
 * Calculate the sum of accommodated nights on previous consecutive trips
 * @param injector
 * @param attendeeId
 * @param arrival
 * @returns
 */
async function sumAccommodatedNightsOnPreviousConsecutiveTrips(
  injector: Injector,
  attendeeId: string,
  arrival: TimelessDateString,
): Promise<number> {
  let attendeePreviousTrip: IGetLastFlightByDateAndAttendeeIdResult | undefined;
  [attendeePreviousTrip] = await injector
    .get(BusinessTripAttendeesProvider)
    .getLastFlightByDateAndAttendeeId({
      attendeeBusinessId: attendeeId,
      date: arrival,
    });
  if (!attendeePreviousTrip) {
    return 0;
  }
  const previousTripIds: string[] = [];
  do {
    previousTripIds.push(attendeePreviousTrip.business_trip_id);
    if (attendeePreviousTrip?.arrival) {
      [attendeePreviousTrip] = await injector
        .get(BusinessTripAttendeesProvider)
        .getLastFlightByDateAndAttendeeId({
          attendeeBusinessId: attendeeId,
          date: attendeePreviousTrip.arrival,
        });
    } else {
      attendeePreviousTrip = undefined;
    }
  } while (attendeePreviousTrip);
  if (previousTripIds.length === 0) {
    return 0;
  }

  const accommodationExpenses = await injector
    .get(BusinessTripAccommodationsExpensesProvider)
    .getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader.loadMany(previousTripIds)
    .then(
      res =>
        res
          .filter(r => !(r instanceof Error))
          .flat() as IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsResult[],
    );

  let accommodatedNights = 0;
  accommodationExpenses.map(expense => {
    const attendeesStay = expense.attendees_stay.filter(Boolean) as BusinessTripAttendeeStayInput[];
    attendeesStay.map(({ attendeeId: expenseAttendeeId, nightsCount }) => {
      if (expenseAttendeeId === attendeeId) {
        accommodatedNights += nightsCount;
      }
    });
  });
  return accommodatedNights;
}
