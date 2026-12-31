import type { Injector } from 'graphql-modules';
import type {
  BusinessTripSummary,
  BusinessTripSummaryCategories,
} from '../../../__generated__/types.js';
import {
  BusinessTripError,
  getExpenseAmountsData,
} from '../../business-trips/helpers/business-trip-report.helper.js';
import { BusinessTripExpensesTransactionsMatchProvider } from '../../business-trips/providers/business-trips-expenses-transactions-match.provider.js';
import { BusinessTripExpensesProvider } from '../../business-trips/providers/business-trips-expenses.provider.js';
import type { DefaultCurrencies } from '../../exchange-rates/providers/exchange.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';

type TripExpense = Parameters<typeof getExpenseAmountsData>[1];

/**
 * The excess expenses of a trip that count in a tax year, given the charges that belong to an
 * earlier one. The computation takes those out of the year whole (`splitPriorPeriodRecords`).
 * The excess of such a charge is a part of what was taken out, so counting it would add it back
 * twice.
 *
 * The trip summary compares the expenses of a category with one ceiling for the whole trip, so its
 * excess is not of any one expense. It is divided between them by their amounts, as the excess of a
 * trip that crosses the year end is divided by days: the ceilings stay those of the whole trip. An
 * expense paid by several charges is divided between them by what each paid. A refund of an earlier
 * year is the other way round: the excess is what it would be without it.
 */
export async function tripExcessWithoutPriorPeriods(
  injector: Injector,
  tripId: string,
  summary: Pick<BusinessTripSummary, 'rows'>,
  priorPeriodChargeIds: ReadonlySet<string>,
  /** Those of the trip's owner, as the summary's */
  currencies: DefaultCurrencies,
): Promise<number> {
  const totalExcess = summary.rows.find(row => row.type === 'TOTAL')?.excessExpenditure?.raw ?? 0;
  if (summary.rows.length === 0 || priorPeriodChargeIds.size === 0) {
    return totalExcess;
  }

  const expenses = await injector
    .get(BusinessTripExpensesProvider)
    .getBusinessTripExtendedExpensesByBusinessTripId(tripId);
  const expensesByCategory: Partial<Record<BusinessTripSummaryCategories, TripExpense[]>> = {
    FLIGHT: expenses.flightExpenses,
    ACCOMMODATION: expenses.accommodationsExpenses,
    TRAVEL_AND_SUBSISTENCE: expenses.travelAndSubsistenceExpenses,
    CAR_RENTAL: expenses.carRentalExpenses,
    OTHER: expenses.otherExpenses,
  };

  let change = 0;
  for (const row of summary.rows) {
    const ofPriorPeriods = (expensesByCategory[row.type] ?? []).filter(
      ({ charge_ids }) => !!charge_ids?.some(chargeId => priorPeriodChargeIds.has(chargeId)),
    );
    if (ofPriorPeriods.length === 0) {
      continue;
    }
    const amounts = await Promise.all(
      ofPriorPeriods.map(expense =>
        amountOfPriorPeriods(injector, expense, priorPeriodChargeIds, currencies).catch(error => {
          // The summary met the same problem, so the trip is already named in a warning
          if (error instanceof BusinessTripError) {
            return { local: 0, foreign: 0 };
          }
          throw error;
        }),
      ),
    );
    change += categoryExcessWithout(row, amounts) - (row.excessExpenditure?.raw ?? 0);
  }
  return Math.max(totalExcess + change, 0);
}

/** In the two currencies of the trip's owner. Negative is an expense, positive a refund of one */
type TripAmount = { local: number; foreign: number };

/** The categories the trip summary has a ceiling for */
const CATEGORIES_WITH_CEILING: ReadonlySet<BusinessTripSummaryCategories> = new Set([
  'ACCOMMODATION',
  'TRAVEL_AND_SUBSISTENCE',
  'CAR_RENTAL',
]);

/** The excess of a category that is left in the year without `takenOut`, the amounts of earlier years */
function categoryExcessWithout(
  row: BusinessTripSummary['rows'][number],
  takenOut: readonly TripAmount[],
): number {
  let excess = row.excessExpenditure?.raw ?? 0;
  let spent = -(row.totalLocalCurrency?.raw ?? 0);

  // A refund of an earlier year lowered what the trip spent, and with it the excess: without it
  // the category is over its ceiling by that much more, or is over it at all
  const refunds = takenOut.filter(({ local }) => local > 0);
  const refunded = refunds.reduce((sum, { local }) => sum + local, 0);
  if (refunded > 0) {
    spent += refunded;
    if (excess > 0) {
      excess += refunded;
    } else if (CATEGORIES_WITH_CEILING.has(row.type)) {
      const totalForeign = row.totalForeignCurrency?.raw ?? 0;
      const rate = totalForeign
        ? (row.totalLocalCurrency?.raw ?? 0) / totalForeign
        : refunded / refunds.reduce((sum, { foreign }) => sum + foreign, 0);
      // the summary has the ceiling in the foreign currency only
      const ceiling = -(row.maxTaxableForeignCurrency?.raw ?? 0) * rate;
      excess = Math.max(spent - ceiling, 0);
    }
  }

  if (excess === 0 || spent <= 0) {
    return excess;
  }
  const expenses = takenOut.reduce((sum, { local }) => sum + Math.max(-local, 0), 0);
  return excess * (1 - Math.min(expenses / spent, 1));
}

/** What the charges of an earlier year paid of an expense */
async function amountOfPriorPeriods(
  injector: Injector,
  expense: TripExpense,
  priorPeriodChargeIds: ReadonlySet<string>,
  /** Those of the trip's owner, as the summary's */
  currencies: DefaultCurrencies,
): Promise<TripAmount> {
  const { localAmount: local, foreignAmount: foreign } = await getExpenseAmountsData(
    injector,
    expense,
    currencies,
  );
  if (expense.charge_ids?.every(chargeId => priorPeriodChargeIds.has(chargeId))) {
    return { local, foreign };
  }

  const matches = expense.id
    ? await injector
        .get(BusinessTripExpensesTransactionsMatchProvider)
        .getBusinessTripsExpenseMatchesByExpenseIdLoader.load(expense.id)
    : [];
  let paid = 0;
  let paidByPriorPeriods = 0;
  await Promise.all(
    matches.map(async match => {
      const transaction = await injector
        .get(TransactionsProvider)
        .transactionByIdLoader.load(match.transaction_id);
      if (!transaction) {
        return;
      }
      // the payments may be in different currencies
      const { localAmount: payment } = await getExpenseAmountsData(
        injector,
        {
          ...expense,
          payed_by_employee: false,
          transaction_ids: [match.transaction_id],
          amount: match.amount,
          currency: transaction.currency,
          value_date:
            transaction.debit_date_override ?? transaction.debit_date ?? expense.value_date,
        },
        currencies,
      );
      paid += payment;
      if (priorPeriodChargeIds.has(transaction.charge_id)) {
        paidByPriorPeriods += payment;
      }
    }),
  );
  const share = paid === 0 ? 0 : paidByPriorPeriods / paid;
  return { local: local * share, foreign: foreign * share };
}
