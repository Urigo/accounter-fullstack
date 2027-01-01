import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " A company's semi-annual report on its securities income (Income Tax Ordinance s.91(d)): sales turnover, capital gains, dividends, interest, the tax on them and the advance due. Computed on each call, in the company's local currency, from the securities executions of the half (by trade date) and the ledger records on the securities tax categories (by invoice date); nothing is saved. Read issues before relying on the figures "
    securitiesSemiAnnualReport(
      " the tax year, from 2000 up to the current year "
      year: Int!
      " the half of the year to report "
      half: YearHalf!
      " Capital losses carried forward from prior tax years, as of 1 January of the year, in ILS; a non-negative amount, 0 when omitted "
      priorYearsLosses: Float
      " The company to report for, which must be within your read scope; the request's business when omitted "
      businessId: UUID
      " Which dividends and interest the year's capital loss may offset (s.92(a)(4)). When omitted, as in the annual tax computation: the taxable dividends and interest less the part whose tax the foreign tax credit covers (NOT_COVERED_BY_FOREIGN_TAX_CREDIT). Applies to the whole year: in the second half it also decides what the first half's loss offset, and so what it carries "
      capitalLossOffset: SecuritiesCapitalLossOffsetInput
    ): SecuritiesSemiAnnualReport!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " A half of a tax year "
  enum YearHalf {
    " January to June, reported by 31 July "
    H1
    " July to December, reported by 31 January of the next year "
    H2
  }

  " A kind of income a security pays "
  enum SecuritiesIncomeKind {
    " a dividend a security paid "
    DIVIDEND
    " interest a security paid, such as a bond coupon "
    INTEREST
  }

  " Where the issuer of a security resides, relative to the owner "
  enum SecuritiesIncomeLocality {
    " the issuer resides in the owner's country "
    LOCAL
    " the issuer resides abroad "
    FOREIGN
  }

  " Which dividends and interest a year's capital loss may offset (s.92(a)(4)). Offsetting income on which foreign tax was withheld loses its foreign tax credit, so the accountant chooses "
  enum SecuritiesCapitalLossOffsetRule {
    " The default, as in the annual tax computation: the taxable dividends and interest less the part whose tax the foreign tax credit covers (the creditable foreign tax divided by the tax rate) "
    NOT_COVERED_BY_FOREIGN_TAX_CREDIT
    " The earlier calculation, to reproduce a report filed under it: every taxable dividend and interest, including what the foreign tax credit covers, the loss and the expenses spread in one pass "
    ALL_TAXABLE_INCOME
    " Only the dividends and interest named in itemIds "
    SELECTED_ITEMS
  }

  " The dividends and interest a year's capital loss may offset in the semi-annual securities report "
  input SecuritiesCapitalLossOffsetInput {
    rule: SecuritiesCapitalLossOffsetRule!
    " For SELECTED_ITEMS: the income records to offset, each by its ledger record id, its charge id or its execution id (see incomeItems). An empty list offsets no income; not allowed with another rule "
    itemIds: [ID!]
  }

  " Why the advance is lower than the tax on the half's events, or nothing at all "
  enum SemiAnnualAdvanceNote {
    " Capital losses carried forward absorbed the half's capital gains "
    CAPITAL_GAINS_OFFSET_BY_CARRIED_FORWARD_LOSSES
    " The half's sales ended in a net capital loss "
    CAPITAL_LOSS_IN_PERIOD
    " The first half's capital loss, carried into the second, offset the half's dividends and interest (s.92(a)(4)); an offset by the half's own loss goes with CAPITAL_LOSS_IN_PERIOD "
    CAPITAL_LOSS_OFFSET_AGAINST_INCOME
    " The foreign tax withheld covers the Israeli tax on the dividends and interest "
    INCOME_TAX_COVERED_BY_FOREIGN_TAX
    " The Israeli tax withheld at source covers the tax liability "
    LIABILITY_COVERED_BY_WITHHOLDING
    " No sale, dividend or interest in the half "
    NO_TAXABLE_EVENTS
  }

  " A company's semi-annual securities report. Amounts of the declaration are in whole shekels "
  type SecuritiesSemiAnnualReport {
    id: ID!
    " The company the report is for "
    owner: AdminBusiness!
    " the tax year "
    year: Int!
    half: YearHalf!
    " first day of the half: 1 January or 1 July "
    fromDate: TimelessDate!
    " last day of the half: 30 June or 31 December "
    toDate: TimelessDate!
    " The day the report and the advance are due "
    dueDate: TimelessDate!
    " The regular corporate tax rate the half is taxed at, as a fraction (0.23); null when none is set "
    taxRate: Float

    " (a) Sales turnover: the consideration of every sale and redemption in the half "
    salesTurnover: FinancialIntAmount!
    " (b) The real capital gains of the sales that ended in a gain "
    totalRealGains: FinancialIntAmount!
    " (c) The capital losses of the sales that ended in a loss, as a positive amount "
    totalLosses: FinancialIntAmount!
    " The half's net real capital gain: gains less losses; negative on a net loss "
    periodNetRealCapitalGain: FinancialIntAmount!
    " The exempt inflationary part of the gains (s.88), for information "
    inflationaryAmount: FinancialIntAmount!
    " Capital losses carried forward from prior years, as given "
    priorYearsLosses: FinancialIntAmount!
    " For the second half: the first half's net real capital gain, which it carries losses from "
    firstHalfNetRealCapitalGain: FinancialIntAmount
    " The carried-forward losses available to this half: prior years', plus the first half's unused loss in the second half "
    lossesCarriedForward: FinancialIntAmount!
    " (d) The net real capital gain after carried-forward losses; negative when losses remain "
    netRealCapitalGain: FinancialIntAmount!

    " Dividend income of the half, local and foreign "
    dividendIncome: FinancialIntAmount!
    " Interest income of the half, local and foreign "
    interestIncome: FinancialIntAmount!
    " The half's dividend and interest income by kind and locality "
    incomeSummary: [SecuritiesIncomeSummary!]!
    " The year's capital loss offset against the half's dividends and interest (s.92(a)(4)) "
    capitalLossOffsetAgainstIncome: FinancialIntAmount!
    " The rule that chose the dividends and interest the capital loss could offset; see incomeItems for what it offset in each "
    capitalLossOffsetRule: SecuritiesCapitalLossOffsetRule!
    " The itemIds of the SELECTED_ITEMS selection that name no dividend or interest record of the year (either half), so the loss offsets nothing for them. Empty with another rule "
    capitalLossOffsetUnmatchedItemIds: [ID!]!
    " For the second half: what the first half's capital loss offset against the first half's own dividends and interest under this selection. The selection is the year's, so this must match the first half's report as filed; otherwise the second half carries a different loss than the first half left. Null in the first half "
    firstHalfCapitalLossOffsetAgainstOwnIncome: FinancialIntAmount
    " Of the capital loss offset against the dividends and interest, the part from the first half's loss, carried into the second (the older loss is used first); the rest is the half's own "
    firstHalfCapitalLossOffsetAgainstIncome: FinancialIntAmount!

    " The half's securities expenses: the fees and the financial consultancy the ledger booked "
    securitiesExpenses: FinancialIntAmount!
    " The securities expenses by tax category "
    expenseSummary: [SecuritiesSemiAnnualExpense!]!
    " The part of the expenses deducted from the capital gain "
    expensesDeductedFromGains: FinancialIntAmount!
    " The part of the expenses deducted from the dividends and interest "
    expensesDeductedFromIncome: FinancialIntAmount!
    " Expenses beyond the half's taxable income, left for the annual return "
    unusedExpenses: FinancialIntAmount!
    " The capital gain the tax is on: after carried-forward losses and expenses "
    taxableCapitalGain: FinancialIntAmount!

    " The tax on the net real capital gain (the s.91(d) advance before credits) "
    capitalGainsTax: FinancialIntAmount
    " The tax on taxable dividends (foreign ones: local dividends are exempt for a company) "
    dividendsTax: FinancialIntAmount
    " The tax on interest, local and foreign "
    interestTax: FinancialIntAmount
    " Capital gains tax plus the tax on dividends and interest "
    grossTax: FinancialIntAmount
    " Foreign tax credited, each income bucket capped at the Israeli tax on it "
    foreignTaxCredit: FinancialIntAmount
    " The tax liability from the half's events: gross tax less the foreign tax credit "
    taxLiability: FinancialIntAmount
    " Israeli tax withheld at source on the half's sales "
    israeliTaxWithheldOnSales: FinancialIntAmount!
    " Israeli tax withheld at source on the half's taxable dividends and interest "
    israeliTaxWithheldOnIncome: FinancialIntAmount!
    " Israeli tax withheld at source on exempt income (local dividends): not credited against the advance, but refunded in the annual return "
    israeliTaxWithheldOnExemptIncome: FinancialIntAmount!
    " (e) The advance to pay: the tax liability less the Israeli tax withheld at source, never below zero "
    taxAdvance: FinancialIntAmount
    " Israeli tax withheld beyond the liability, to claim in the annual return "
    excessCredits: FinancialIntAmount
    " Why the advance is lower than the tax, or nothing "
    advanceNotes: [SemiAnnualAdvanceNote!]!

    " The half's sales and redemptions "
    sales: [SecuritiesSemiAnnualSale!]!
    " The half's dividend and interest ledger records "
    incomeItems: [SecuritiesSemiAnnualIncomeItem!]!
    " For the second half: the first half's dividend and interest ledger records, with what the year's capital loss offset selection lets the first half's loss offset in each. Null in the first half "
    firstHalfIncomeItems: [SecuritiesSemiAnnualIncomeItem!]
    " What the report could not work out, or may have missed "
    issues: [SecuritiesSemiAnnualIssue!]!
  }

  " A sale or redemption of the half "
  type SecuritiesSemiAnnualSale {
    " The execution id "
    id: ID!
    " The security business the execution belongs to, if its Poalim key resolves to one "
    securityBusinessId: UUID
    " the day of the sale or redemption; it decides the half "
    tradeDate: TimelessDate!
    " SELL or REDEMPTION "
    tradeType: SecurityTradeType!
    " The security, as the bank names it "
    security: String!
    " Units disposed of "
    quantity: Float!
    " The consideration in ILS, at the Bank of Israel rate of the trade date "
    consideration: FinancialAmount!
    " The FIFO cost in ILS, each lot at the rate of its purchase date; null when it cannot be worked out "
    cost: FinancialAmount
    " The nominal gain in ILS: the consideration less the FIFO cost; null when the cost cannot be worked out "
    nominalGain: FinancialAmount
    " The exempt inflationary part of the gain (s.88), in ILS; null when the gain cannot be worked out "
    inflationaryAmount: FinancialAmount
    " The real capital gain, or the (nominal) capital loss when negative "
    realGain: FinancialAmount
    " Israeli tax withheld at source on the sale, in ILS "
    israeliTaxWithheld: FinancialAmount!
    " Why the gain could not be worked out "
    error: String
  }

  " The half's dividend and interest income, of one kind and locality "
  type SecuritiesIncomeSummary {
    id: ID!
    kind: SecuritiesIncomeKind!
    locality: SecuritiesIncomeLocality!
    " The gross income of the bucket, before any tax withheld "
    gross: FinancialIntAmount!
    " Foreign tax withheld at source on it "
    foreignTaxWithheld: FinancialIntAmount!
    " Israeli tax withheld at source on it "
    israeliTaxWithheld: FinancialIntAmount!
    " Whether a company is taxed on it (local dividends are exempt) "
    taxable: Boolean!
    " The year's capital loss offset against it (s.92(a)(4)) "
    capitalLossOffset: FinancialIntAmount!
    " The securities expenses deducted from it "
    expensesDeducted: FinancialIntAmount!
    " The Israeli tax on it, before the foreign tax credit; null when no corporate tax rate is set "
    tax: FinancialIntAmount
    " The foreign tax credited against its tax, capped at that tax "
    foreignTaxCredit: FinancialIntAmount
  }

  " A dividend or interest ledger record of the half "
  type SecuritiesSemiAnnualIncomeItem {
    " Unique to this report: the report's id, which carries its capital loss offset selection, and the ledger record's. The offset on the record depends on the selection, so a record has an id of its own in each report "
    id: ID!
    " The ledger record id "
    ledgerRecordId: UUID!
    " The kind and locality of the securities income tax category the record is booked on "
    kind: SecuritiesIncomeKind!
    locality: SecuritiesIncomeLocality!
    " The charge the ledger record belongs to "
    chargeId: UUID!
    " The securities execution behind the record, when it can be traced "
    executionId: UUID
    " The ledger record's invoice date; it decides the half "
    date: TimelessDate!
    " The security, as the bank names it, when the record's execution is known "
    security: String
    " The ledger record's description "
    description: String
    " The gross income, in ILS; negative on a reversal "
    gross: FinancialAmount!
    " Foreign tax withheld at source on the record's income, in ILS "
    foreignTaxWithheld: FinancialAmount!
    " Israeli tax withheld at source on the record's income, in ILS "
    israeliTaxWithheld: FinancialAmount!
    " Whether the capital loss offset selection lets the year's capital loss offset this record; never for exempt local dividends "
    capitalLossOffsetEligible: Boolean!
    " The year's capital loss offset against this record (s.92(a)(4)), in ILS "
    capitalLossOffset: FinancialAmount!
  }

  " A securities expense tax category and what the ledger booked on it in the half "
  type SecuritiesSemiAnnualExpense {
    id: ID!
    " The role the tax category plays in the securities settings: the fees or the financial consultancy "
    key: SecuritiesTaxCategoryKey!
    taxCategoryId: UUID!
    " The tax category's name; the role's default label when the category is not found "
    name: String!
    " What the ledger booked on the category in the half (by invoice date), in whole shekels "
    amount: FinancialIntAmount!
  }

  " Something the semi-annual report could not work out, or may have missed "
  type SecuritiesSemiAnnualIssue {
    id: ID!
    " What is missing or uncertain, as text for a person to read "
    message: String!
    " The securities execution the issue is about, when it is about one "
    executionId: UUID
    " The charge the issue is about, when it is about one "
    chargeId: UUID
    " A securities tax category the report needs and the securities settings lack "
    missingTaxCategory: SecuritiesTaxCategoryKey
  }
`;
