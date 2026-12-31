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
 * expense paid by several charges is divided between them by what each paid.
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
  if (totalExcess === 0 || priorPeriodChargeIds.size === 0) {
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

  let takenOut = 0;
  for (const { type, excessExpenditure, totalLocalCurrency } of summary.rows) {
    const excess = excessExpenditure?.raw ?? 0;
    const total = totalLocalCurrency?.raw ?? 0;
    const ofPriorPeriods = (expensesByCategory[type] ?? []).filter(
      ({ charge_ids }) => !!charge_ids?.some(chargeId => priorPeriodChargeIds.has(chargeId)),
    );
    if (excess === 0 || total === 0 || ofPriorPeriods.length === 0) {
      continue;
    }
    const amounts = await Promise.all(
      ofPriorPeriods.map(expense =>
        amountOfPriorPeriods(injector, expense, priorPeriodChargeIds, currencies).catch(error => {
          // The summary met the same problem, so the trip is already named in a warning
          if (error instanceof BusinessTripError) {
            return 0;
          }
          throw error;
        }),
      ),
    );
    const amount = amounts.reduce((sum, localAmount) => sum + localAmount, 0);
    takenOut += excess * Math.min(Math.max(amount / total, 0), 1);
  }
  return Math.max(totalExcess - takenOut, 0);
}

/** What the charges of an earlier year paid of an expense, in local currency */
async function amountOfPriorPeriods(
  injector: Injector,
  expense: TripExpense,
  priorPeriodChargeIds: ReadonlySet<string>,
  /** Those of the trip's owner, as the summary's */
  currencies: DefaultCurrencies,
): Promise<number> {
  const { localAmount } = await getExpenseAmountsData(injector, expense, currencies);
  if (expense.charge_ids?.every(chargeId => priorPeriodChargeIds.has(chargeId))) {
    return localAmount;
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
  return paid === 0 ? 0 : localAmount * (paidByPriorPeriods / paid);
}
