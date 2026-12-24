import { GraphQLError } from 'graphql';
import { Currency } from '../../../shared/enums.js';
import {
  formatAmount,
  formatFinancialAmount,
  startOfTimelessMonth,
} from '../../../shared/helpers/index.js';
import { TimelessDateString } from '../../../shared/types/index.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { resolveReportScope } from '../../reports/helpers/balance-report-scope.helper.js';
import { BalanceReportProvider } from '../../reports/providers/balance-report.provider.js';
import type { ChartsModule, MonthDataProto } from '../types.js';

export const chartsResolvers: ChartsModule.Resolvers = {
  Query: {
    incomeExpenseChart: async (_, { filters }, { injector }) => {
      try {
        // The balance report's scope and rows, so both count the same transactions on the same days.
        const scope = await resolveReportScope(injector);
        const [preferredCurrency, transactions] = await Promise.all([
          filters.currency ??
            injector
              .get(ScopeProvider)
              .getBusinessPreference(scope.ownerId, 'defaultCryptoConversionFiatCurrency'),
          injector.get(BalanceReportProvider).getNormalizedBalanceTransactions({
            fromDate: filters.fromDate,
            toDate: filters.toDate,
            ...scope,
          }),
        ]);

        // The rows are in USD already.
        const currency = preferredCurrency ?? Currency.Usd;
        const dates = [...new Set(transactions.map(({ debit_date }) => debit_date!))];
        const usdRates = new Map(
          await Promise.all(
            dates.map(
              async date =>
                [
                  date,
                  await injector
                    .get(ExchangeProvider)
                    .getExchangeRates(Currency.Usd, currency, date),
                ] as const,
            ),
          ),
        );

        const monthDataMap = new Map<
          TimelessDateString,
          Omit<MonthDataProto, 'date' | 'currency'>
        >();
        for (const { debit_date, amount_usd } of transactions) {
          const month = startOfTimelessMonth(debit_date!);
          const monthData = monthDataMap.get(month) ?? { income: 0, expense: 0, balance: 0 };
          const amount = formatAmount(amount_usd) * usdRates.get(debit_date!)!;
          if (amount > 0) {
            monthData.income += amount;
          } else {
            monthData.expense -= amount;
          }
          monthDataMap.set(month, monthData);
        }

        const INITIAL_BALANCE = 0;
        let balance = INITIAL_BALANCE;

        const orderedMonthInfo = Array.from(monthDataMap.entries()).sort(([dateA], [dateB]) =>
          dateA.localeCompare(dateB),
        );

        const monthlyData: Array<MonthDataProto> = [];
        for (const [date, data] of orderedMonthInfo) {
          balance += data.income - data.expense;
          const monthBalance = balance;
          monthlyData.push({
            date,
            ...data,
            balance: monthBalance,
            currency,
          });
        }

        return {
          fromDate: filters.fromDate,
          toDate: filters.toDate,
          currency,
          monthlyData,
        };
      } catch (e) {
        console.error('Error fetching income/expense chart info', e);
        throw new GraphQLError((e as Error)?.message ?? 'Error fetching chart info');
      }
    },
  },
  IncomeExpenseChartMonthData: {
    date: proto => proto.date,
    income: proto => formatFinancialAmount(proto.income, proto.currency),
    expense: proto => formatFinancialAmount(proto.expense, proto.currency),
    balance: proto => formatFinancialAmount(proto.balance, proto.currency),
  },
};
