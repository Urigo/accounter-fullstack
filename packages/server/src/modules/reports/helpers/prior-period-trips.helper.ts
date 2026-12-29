import type { Injector } from 'graphql-modules';
import type {
  BusinessTripSummary,
  BusinessTripSummaryCategories,
} from '../../../__generated__/types.js';
import { getExpenseAmountsData } from '../../business-trips/helpers/business-trip-report.helper.js';
import { BusinessTripExpensesProvider } from '../../business-trips/providers/business-trips-expenses.provider.js';

/**
 * The excess expenses of a trip that count in a tax year, given the charges the computation already
 * takes out of that year whole because they belong to an earlier one (`splitPriorPeriodRecords`).
 * The excess of such a charge is a part of what was taken out, so counting it would add it back
 * twice.
 *
 * The trip summary compares the expenses of a category with one ceiling for the whole trip, so its
 * excess is not of any one expense. It is divided between them by their amounts, as the excess of a
 * trip that crosses the year end is divided by days: the ceilings stay those of the whole trip. An
 * expense paid by several charges counts as taken out only when all of them are.
 */
export async function tripExcessWithoutPriorPeriods(
  injector: Injector,
  tripId: string,
  summary: Pick<BusinessTripSummary, 'rows'>,
  priorPeriodChargeIds: ReadonlySet<string>,
): Promise<number> {
  const totalExcess = summary.rows.find(row => row.type === 'TOTAL')?.excessExpenditure?.raw ?? 0;
  if (totalExcess === 0 || priorPeriodChargeIds.size === 0) {
    return totalExcess;
  }

  const expenses = await injector
    .get(BusinessTripExpensesProvider)
    .getBusinessTripExtendedExpensesByBusinessTripId(tripId);
  const expensesByCategory: Partial<
    Record<BusinessTripSummaryCategories, Parameters<typeof getExpenseAmountsData>[1][]>
  > = {
    FLIGHT: expenses.flightExpenses,
    ACCOMMODATION: expenses.accommodationsExpenses,
    TRAVEL_AND_SUBSISTENCE: expenses.travelAndSubsistenceExpenses,
    CAR_RENTAL: expenses.carRentalExpenses,
    OTHER: expenses.otherExpenses,
  };

  let takenOut = 0;
  for (const { type, excessExpenditure, totalLocalCurrency } of summary.rows) {
    const excess = excessExpenditure?.raw ?? 0;
    const total = totalLocalCurrency?.raw ?? 0;
    const ofPriorPeriods = (expensesByCategory[type] ?? []).filter(
      ({ charge_ids }) =>
        !!charge_ids?.length && charge_ids.every(chargeId => priorPeriodChargeIds.has(chargeId)),
    );
    if (excess === 0 || total === 0 || ofPriorPeriods.length === 0) {
      continue;
    }
    const amounts = await Promise.all(
      ofPriorPeriods.map(expense => getExpenseAmountsData(injector, expense)),
    );
    const amount = amounts.reduce((sum, { localAmount }) => sum + localAmount, 0);
    takenOut += excess * Math.min(Math.max(amount / total, 0), 1);
  }
  return Math.max(totalExcess - takenOut, 0);
}
