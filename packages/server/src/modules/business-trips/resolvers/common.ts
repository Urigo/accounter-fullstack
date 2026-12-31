import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { IGetChargesByIdsResult } from '../../charges/types.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { transactionExchangeRateDate } from '../../ledger/helpers/utils.helper.js';
import { getTransactionDebitDate } from '../../transactions/helpers/debit-date.helper.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import type { IGetTransactionsByIdsResult } from '../../transactions/types.js';
import { splitExpense, type SharedTripExpense } from '../helpers/trip-expense-shares.helper.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripCompanyCostsProvider } from '../providers/business-trips-company-costs.provider.js';
import { BusinessTripExpenseSharesProvider } from '../providers/business-trips-expense-shares.provider.js';
import { BusinessTripExpensesTransactionsMatchProvider } from '../providers/business-trips-expenses-transactions-match.provider.js';
import { BusinessTripsProvider } from '../providers/business-trips.provider.js';
import type { BusinessTripsModule } from '../types.js';

type SharedTripExpenseProto = SharedTripExpense & { business_trip_id: string | null };

export const commonBusinessTripExpenseFields: BusinessTripsModule.BusinessTripExpenseResolvers = {
  id: DbTripExpense => DbTripExpense.id!,
  businessTrip: (DbTripExpense, _, { injector }) =>
    injector
      .get(BusinessTripsProvider)
      .getBusinessTripsByIdLoader.load(DbTripExpense.business_trip_id!)
      .then(res => {
        if (!res) {
          throw new GraphQLError(
            `Business trip with id ${DbTripExpense.business_trip_id} not found`,
          );
        }
        return res;
      }),
  date: DbTripExpense => DbTripExpense.date,
  valueDate: DbTripExpense => DbTripExpense.value_date,
  amount: async (DbTripExpense, _, { injector }) => {
    const { defaultCryptoConversionFiatCurrency } = await injector
      .get(AdminContextProvider)
      .getVerifiedAdminContext();
    if (!DbTripExpense.amount || !DbTripExpense.currency) {
      if (!DbTripExpense.transaction_ids?.length) {
        return null;
      }

      const transactionsPromise = injector
        .get(TransactionsProvider)
        .transactionByIdLoader.loadMany(DbTripExpense.transaction_ids);

      const transactions = await transactionsPromise;

      const allTransactions = transactions.filter(
        transaction => transaction && !(transaction instanceof Error),
      ) as IGetTransactionsByIdsResult[];

      let amount = 0;

      await Promise.all(
        allTransactions.map(async transaction => {
          if (!transaction || transaction instanceof Error) {
            return;
          }
          const date = getTransactionDebitDate(transaction);

          const exchangeRate = await injector
            .get(ExchangeProvider)
            .getExchangeRates(
              transaction.currency as Currency,
              defaultCryptoConversionFiatCurrency,
              date,
            );

          const transactionAmount = Number(transaction.amount) * exchangeRate;
          amount += transactionAmount;
        }),
      );

      return formatFinancialAmount(amount, defaultCryptoConversionFiatCurrency);
    }

    if (DbTripExpense.currency === defaultCryptoConversionFiatCurrency) {
      return formatFinancialAmount(DbTripExpense.amount, DbTripExpense.currency);
    }

    // paid by an employee, or by the company outside Accounter: one amount, on one day
    if (DbTripExpense.payed_by_employee || !DbTripExpense.transaction_ids?.length) {
      const date = DbTripExpense.value_date || DbTripExpense.date;
      if (!date) {
        return null;
      }
      const exchangeRate = await injector
        .get(ExchangeProvider)
        .getExchangeRates(
          DbTripExpense.currency as Currency,
          defaultCryptoConversionFiatCurrency,
          date,
        );
      return formatFinancialAmount(
        Number(DbTripExpense.amount) * exchangeRate,
        defaultCryptoConversionFiatCurrency,
      );
    }

    const transactionMatchesPromise = injector
      .get(BusinessTripExpensesTransactionsMatchProvider)
      .getBusinessTripsExpenseMatchesByExpenseIdLoader.load(DbTripExpense.id);
    const transactionsPromise = injector
      .get(TransactionsProvider)
      .transactionByIdLoader.loadMany(DbTripExpense.transaction_ids)
      .then(
        res =>
          res.filter(transaction => {
            if (!transaction) {
              return false;
            }
            if (transaction instanceof Error) {
              throw transaction;
            }
            return transaction;
          }) as IGetTransactionsByIdsResult[],
      );
    const [transactionMatches, transactions] = await Promise.all([
      transactionMatchesPromise,
      transactionsPromise,
    ]);

    let totalAmount = 0;
    await Promise.all(
      transactions.map(async transaction => {
        const match = transactionMatches.find(match => match.transaction_id === transaction.id);
        if (!match) {
          return;
        }
        // a card is charged weeks later, and the page has to open before that
        const exchangeRate = await injector
          .get(ExchangeProvider)
          .getExchangeRates(
            transaction.currency as Currency,
            defaultCryptoConversionFiatCurrency,
            transactionExchangeRateDate(transaction) ?? transaction.event_date,
          );
        const amount = Number(match.amount || transaction.amount);
        totalAmount += amount * exchangeRate;
      }),
    );

    return formatFinancialAmount(totalAmount, defaultCryptoConversionFiatCurrency);
  },
  paidAmount: DbTripExpense =>
    DbTripExpense.amount && DbTripExpense.currency
      ? formatFinancialAmount(Math.abs(Number(DbTripExpense.amount)), DbTripExpense.currency)
      : null,
  employee: (DbTripExpense, _, { injector }) =>
    DbTripExpense.employee_business_id
      ? injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(DbTripExpense.employee_business_id)
          .then(res => {
            if (!res) {
              throw new GraphQLError(
                `Employee with id ${DbTripExpense.employee_business_id} not found`,
              );
            }
            return res;
          })
      : null,
  transactions: DbTripTransaction =>
    DbTripTransaction.transaction_ids?.length ? DbTripTransaction.transaction_ids : null,
  charges: async (DbTripTransaction, _, { injector }) => {
    if (!DbTripTransaction.charge_ids?.length) {
      return null;
    }

    return injector
      .get(ChargesProvider)
      .getChargeByIdLoader.loadMany(DbTripTransaction.charge_ids)
      .then(
        res =>
          res.filter(charge => charge && !(charge instanceof Error)) as IGetChargesByIdsResult[],
      );
  },
  payedByEmployee: dbTransaction => dbTransaction.payed_by_employee,
  companyCost: (dbTripExpense, _, { injector }) =>
    dbTripExpense.payed_by_employee || dbTripExpense.transaction_ids?.length
      ? null
      : injector
          .get(BusinessTripCompanyCostsProvider)
          .getCompanyCostByExpenseIdLoader.load(dbTripExpense.id)
          .then(cost => cost ?? null),
  isFromEmployeeExpense: async (dbTripExpense, _, { injector }) =>
    !!(await injector.get(EmployeeExpensesProvider).bookedExpenseLoader.load(dbTripExpense.id)),
  canChangeCategory: async (dbTripExpense, _, { injector }) => {
    const booked = await injector
      .get(EmployeeExpensesProvider)
      .bookedExpenseLoader.load(dbTripExpense.id);
    return booked?.source !== 'ACCOUNTER';
  },
  shares: (dbTripExpense, _, { injector }) => getExpenseShares(injector, dbTripExpense),
};

/** The travellers of the trip who carry a part of the expense, and how much of it each one does */
export async function getExpenseShares(injector: Injector, expense: SharedTripExpenseProto) {
  if (!expense.business_trip_id) {
    return [];
  }
  const [attendees, enteredShares] = await Promise.all([
    injector
      .get(BusinessTripAttendeesProvider)
      .getBusinessTripsAttendeesByBusinessTripIdLoader.load(expense.business_trip_id),
    injector.get(BusinessTripExpenseSharesProvider).getSharesByExpenseIdLoader.load(expense.id),
  ]);
  const portions = splitExpense(
    expense,
    attendees.map(({ id }) => id),
    enteredShares,
  );
  return attendees
    .filter(({ id }) => portions.has(id))
    .map(attendee => ({ attendee, portion: portions.get(attendee.id)! }));
}
