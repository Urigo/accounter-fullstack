import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Money in and money out per calendar month, from the bank transactions of the business the request acts on. It counts what balanceReport counts without filters: transfers between the business's own accounts are left out, except for their fees. Positive amounts are income, negative ones expense. Amounts are converted to one currency at the exchange rates of each transaction's debit date. A transaction with no exchange rate counts as 0. This is a cash view, not the profit and loss report. "
    incomeExpenseChart(filters: IncomeExpenseChartFilters!): IncomeExpenseChart!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " income chart information "
  type IncomeExpenseChart {
    " the fromDate that was requested "
    fromDate: TimelessDate!
    " the toDate that was requested "
    toDate: TimelessDate!
    " the currency every amount is converted to "
    currency: Currency!
    " one entry per month that has transactions, oldest first; months with no transactions are left out "
    monthlyData: [IncomeExpenseChartMonthData!]!
  }

  " income chart month information "
  type IncomeExpenseChartMonthData {
    " first day of the month "
    date: TimelessDate!
    " sum of the positive transaction amounts of the month, in the chart currency "
    income: FinancialAmount!
    " sum of the negative transaction amounts of the month, as a positive number, in the chart currency "
    expense: FinancialAmount!
    " running total of income minus expense since the first month of the range; starts from zero, not from an account balance "
    balance: FinancialAmount!
  }

  " input variables for incomeExpenseChart filters "
  input IncomeExpenseChartFilters {
    " first debit date to include (YYYY-MM-DD), inclusive "
    fromDate: TimelessDate!
    " last debit date to include (YYYY-MM-DD), inclusive "
    toDate: TimelessDate!
    " the currency to convert every amount to; when omitted, the fiat currency the business converts crypto amounts to "
    currency: Currency
  }
`;
