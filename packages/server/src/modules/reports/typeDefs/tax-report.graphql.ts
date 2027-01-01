import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Tax adjustment report (דוח התאמה לצורכי מס) of the request's business for a tax year, with other years for comparison: the path from the accounting profit before tax to the taxable income and the corporate income tax on it. Built from the ledger by invoice date, like profitAndLossReport, plus the two preceding years for the R&D spread. Amounts are in the local currency. Fails with 'No tax rate for year' when no corporate tax rate is defined for a year "
    taxReport(
      " the tax year to report; from 2000 up to the current year, otherwise the query fails with Invalid year "
      reportYear: Int!
      " years to compare with, same limits; pass an empty list for none. A year equal to reportYear is dropped "
      referenceYears: [Int!]!
    ): TaxReport! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " tax adjustment report of a year, with the comparison years "
  type TaxReport {
    id: ID!
    " the requested report year "
    report: TaxReportYear!
    " the comparison years "
    reference: [TaxReportYear!]!
  }

  " tax adjustment figures of a single year, in local currency. taxableIncome is profitBeforeTax plus every adjustment below, less specialTaxableIncome; add-backs are positive "
  type TaxReportYear {
    " not unique against ProfitAndLossReportYear: both use the form profit-and-loss-year-<year> "
    id: ID!
    year: Int!
    " accounting profit before tax, as in profitAndLossReport "
    profitBeforeTax: ReportCommentary!
    " the year's R&D expenses as booked (sort codes 920 to 925, 930 and 931), added back as a positive amount "
    researchAndDevelopmentExpensesByRecords: ReportCommentary!
    " R&D deduction allowed for the year: a third of the R&D expenses of this year and the two before it (negative), plus the add-back of sort code 922 expenses on tax-excluded categories "
    researchAndDevelopmentExpensesForTax: FinancialAmount!

    " fines, added back: the ledger records on the admin context's fines tax category "
    fines: ReportCommentary!
    " non-deductible gifts, added back: the admin context's untaxable gifts tax category "
    untaxableGifts: ReportCommentary!
    " non-deductible business trip expenses, added back: the excess expenditure of the trips dated in the year, plus sort code 945 expenses on tax-excluded categories "
    businessTripsExcessExpensesAmount: FinancialAmount!
    " problems that make the year's figures unreliable, each a whole sentence; empty when there are none. Today: business trips whose excess expenses may be missing from businessTripsExcessExpensesAmount, by name: a trip dated in the year whose summary reports a problem (see BusinessTripSummary.errors), and a trip with no attendee dates, which is in no year, that has ledger records in the year. Also, for a year up to 2024 whose ledger is locked: the part of the excess expenses of trips crossing the year end that the year leaves out. Business trips with a refund of accommodation, a first class flight or school fees that belongs to an earlier year, whose excess expenses are to be checked by hand. Why donations earned no tax credit in the year (see uncreditedDonations). The foreign tax and Israeli tax withheld, donations, R&D and losses and expenses of securities within priorPeriodAdjustments, which give no credit, spread or offset. And the tax the bank withheld on foreign securities that foreignTaxCredit does not count: Israeli tax and tax on bond redemptions, with what was assumed about amounts that could not be matched to the bank's tax and about records booked by hand "
    warnings: [String!]!
    " non-deductible salary expenses, added back: the admin context's salary excess expenses tax category "
    salaryExcessExpensesAmount: FinancialAmount!
    " reserves, added back: sort code 931 accounts that are not tax-excluded "
    reserves: ReportCommentary!
    " non-taxable linkage differences: sort code 990 accounts that are tax-excluded, with the sign reversed "
    nontaxableLinkage: ReportCommentary!
    " donations (תרומות), added back: the admin context's donations tax category, the amount form 6111 reports on line 183; a net refund is negative. They earn donationsTaxCredit instead "
    donations: ReportCommentary!
    " prior-period adjustments: the income and expenses booked in the year by charges that belong to an earlier tax year (Charge.priorPeriodYear), taken out of taxable income: an expense as a positive amount, an income as a negative one. Their records are in no other adjustment, nor in the R&D spread of this year or the next two "
    priorPeriodAdjustments: ReportCommentary!
    " the unrealized gain or loss of the year-end securities fair value charge and its reversal, and the year-end currency revaluation of the securities holding accounts, taken out of taxable income: a gain as a negative amount, a loss as a positive one "
    securitiesFairValue: ReportCommentary!

    " adjusted profit for tax purposes (רווח מתואם לצורכי מס), the subtotal before the income is split by tax rate: profitBeforeTax plus every adjustment above, which equals taxableIncome plus specialTaxableIncome; negative in a loss "
    adjustedProfit: FinancialAmount!
    " taxable income outside sort code 991, taxed at taxRate; negative in a loss "
    taxableIncome: FinancialAmount!
    " tax rate of the income outside sort code 991: the preferred rate under a tax incentive regime, otherwise the regular rate "
    taxRate: Float!
    " income taxed apart at specialTaxRate: the sort code 991 income (such as capital gains on fixed assets, interest and dividends) and the realized gain or loss of securities sales with the securities expenses (trading fees, investment management), whatever sort code they are booked on; negative in a loss. Without the unrealized securities amounts of securitiesFairValue, which are income of neither rate "
    specialTaxableIncome: ReportCommentary!
    " regular (non-preferred) tax rate, applied to the sort code 991 income "
    specialTaxRate: Float!
    " current tax for the year, before a loss carried from earlier years is used, before foreignTaxCredit, and after donationsTaxCredit; never negative (0 in a loss year). When taxRate and specialTaxRate differ, the two incomes are taxed apart: each rate on its own profit, and a loss in one lowers nothing of the other "
    annualTaxExpense: FinancialAmount!
    " tax credit for the year's donations (זיכוי בעד תרומות, section 46 of the Income Tax Ordinance), as a positive amount, or 0; already taken off annualTaxExpense. The regular corporate tax rate (specialTaxRate) on the donations, up to 30% of the taxable income or the year's cap, and never more than the tax left after foreignTaxCredit. Every booked donation is taken to be to an approved institution "
    donationsTaxCredit: FinancialAmount!
    " donations of the year that earned no credit in it, as a positive amount, or 0: above the ceiling, over what the tax due can use, not over the yearly minimum, or in a year whose yearly amounts are missing. warnings says which. Nothing is carried to another year, nor brought from an earlier one "
    uncreditedDonations: FinancialAmount!
    " total taxable loss for the year as a positive amount, or 0: taxableIncomeLoss plus specialTaxableIncomeLoss plus capitalLoss "
    taxableLoss: FinancialAmount!
    " loss of the income outside sort code 991, as a positive amount, or 0. When the two rates differ it is carried forward against that income only (קיזוז הפסדים); with one rate it is the loss of the whole year, after the sort code 991 income "
    taxableIncomeLoss: FinancialAmount!
    " loss of the income taxed at specialTaxRate, without the capital loss, as a positive amount, or 0, carried forward against that income only; always 0 when the two rates are the same "
    specialTaxableIncomeLoss: FinancialAmount!
    " capital loss of the year's securities sales, with the securities expenses (trading fees, investment management), that was offset against the securities dividends and interest of the same year (הפסד הון שוטף), as a positive amount, or 0. Interest on bank deposits is not offset, nor is the income whose tax foreignTaxCredit covers "
    capitalLossOffset: FinancialAmount!
    " capital loss of the year's securities sales left after that offset (הפסד הון מועבר), as a positive amount, or 0: carried forward against capital gains only, never against other income "
    capitalLoss: FinancialAmount!
    " foreign tax withheld on the year's foreign dividends and bond interest (זיכוי מס זר) that is credited against annualTaxExpense, as a positive amount, or 0: never more than the tax on that income. Israeli tax the bank withheld is not in it (it is a payment on account), nor is tax withheld on bond redemptions; warnings gives their amounts. A year up to 2024 whose ledger is locked keeps the credit it was reported with, and warnings says what it would be. The tax still to pay is annualTaxExpense less this "
    foreignTaxCredit: FinancialAmount!
    " the two rates differ and one income is in a loss while the other has a profit: the year has both a tax to pay and a loss to carry forward, because a loss is never offset against income of the other rate "
    mixedRateLoss: Boolean!
  }

  " a report line with its breakdown: the total, then by sort code, by account and by ledger record "
  type ReportCommentary {
    " total of the line, in local currency "
    amount: FinancialAmount!
    " the line broken down by sort code "
    records: [ReportCommentaryRecord!]!
  }

  " the part of a report line that belongs to one sort code "
  type ReportCommentaryRecord {
    " the sort code; fails when the business has no sort code with that number "
    sortCode: SortCode!
    " total of the sort code's accounts, in local currency "
    amount: FinancialAmount!
    " the sort code's part broken down by account "
    records: [ReportCommentarySubRecord!]!
  }

  " the part of a report line that belongs to one account "
  type ReportCommentarySubRecord {
    " the account: a business or a tax category "
    financialEntity: FinancialEntity!
    " total of the account's ledger records, in local currency "
    amount: FinancialAmount!
    " ledger records formulating the financial entity sum "
    ledgerRecords: [LedgerRecord!]!
  }
`;
