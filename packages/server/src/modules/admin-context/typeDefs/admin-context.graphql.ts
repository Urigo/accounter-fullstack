import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The admin context of the business the request acts on: the registry that maps well-known accounting roles (VAT, tax, fee, exchange-rate, salary and depreciation tax categories, the bank and card businesses) to concrete entities, with the default currencies and the ledger lock date. Ledger generation depends on it. Fails with code FORBIDDEN when the business has no admin context. "
    adminContext(
      " ignored: the context returned is always that of the business the request acts on "
      ownerId: UUID
    ): AdminContextInfo! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Change which tax category, business or tag fills an accounting role in the admin context of the business the request acts on, or its default local currency, locality, ledger lock date and establishment details. Omitted or null fields keep their value, so a role or the ledger lock cannot be cleared here. context.ownerId and context.defaultForeignCurrency are ignored. Returns the context after the update. For the securities roles use updateSecuritiesContext. The reports of every year read some roles as they are now (fines, untaxable gifts, salary excess expenses, donations, dividends, foreign and local development, and the salary, imputed benefits, social security, training fund, pension fund, compensation fund and recovery reserve expenses): while a ledger lock is set, changing one of them, or setting it for the first time, is refused (error code LEDGER_LOCK_SETTING_ERROR) when the tax category it names or the new one has ledger records dated on or before the lock date, because the tax report and forms 6111, 1214 and 973 of those closed years would change. Instead, change the classification of the tax category itself from a tax year on (classificationFromYear), or choose a tax category with no records in the locked years. Several roles in one request are all named in the refusal. Other roles a report reads are not refused, only logged: the tax categories the year-end charges are recognised by, the exchange rate and fee categories, and the bank and card businesses. Every change is written to the audit log with the values before and after. "
    updateAdminContext(context: AdminContextInput!): AdminContextInfo!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Set or clear the securities ledger configuration of the business the request acts on: the general foreign-securities business, the sort code for new securities tax categories, and the tax category per securities key. Only the fields and keys passed change. Every tax category and the business must belong to that business and the sort code must exist, otherwise the call fails and nothing is saved. The tax computation of every year reads the sale, fair value, exchange revaluation, fees, financial consultancy, dividend and bond interest income and withholding tax keys as they are now, and the semi-annual securities report reads the local ones: while a ledger lock is set, assigning, replacing or clearing one of them is refused (error code LEDGER_LOCK_SETTING_ERROR) when the tax category it names or the new one has ledger records dated on or before the lock date. Every change is written to the audit log with the values before and after. "
    updateSecuritiesContext(input: SecuritiesContextInput!): SecuritiesContext!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " an admin context tax category a ledger can find unset or misconfigured; each names the AdminContextInfo field (and the AdminContextInput field with an Id suffix) that holds it "
  enum AdminContextTaxCategoryRole {
    " deferredTaxAssetTaxCategory: deferred taxes receivable, a balance sheet tax category under the debtors sort code "
    DEFERRED_TAX_ASSET
    " deferredTaxExpensesTaxCategory: deferred tax expenses, on the same sort code as the tax expenses "
    DEFERRED_TAX_EXPENSES
  }

  " the tax categories securities income, withheld tax and sale and redemption gains are booked to "
  enum SecuritiesTaxCategoryKey {
    FOREIGN_SECURITIES_FEES
    FOREIGN_DIVIDEND_INCOME
    LOCAL_DIVIDEND_INCOME
    FOREIGN_DIVIDEND_WITHHOLDING_TAX
    LOCAL_DIVIDEND_WITHHOLDING_TAX
    FOREIGN_BOND_INTEREST_INCOME
    LOCAL_BOND_INTEREST_INCOME
    FOREIGN_BOND_WITHHOLDING_TAX
    LOCAL_BOND_WITHHOLDING_TAX
    FOREIGN_SECURITIES_SALE_GAIN
    FOREIGN_SECURITIES_SALE_LOSS
    FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN
    FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS
    " the balance sheet side of the year-end fair value charge of Marketable securities; the charge is tagged with it "
    FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT
    " unrealized gain of the year-end fair value charge; left out of taxable income "
    FOREIGN_SECURITIES_FAIR_VALUE_GAIN
    " unrealized loss of the year-end fair value charge; left out of taxable income "
    FOREIGN_SECURITIES_FAIR_VALUE_LOSS
    " the year-end currency revaluation of the securities holding accounts (the foreign securities account's tax categories, Long-Term Investments included), booked by the revaluation charge instead of the general exchange revaluation tax category; the currency revaluation of investments is left out of taxable income "
    FOREIGN_SECURITIES_EXCHANGE_REVALUATION
    " the securities clearing account: a trade or payment whose event date is not the day the bank moved its cash is booked against it on the event date, and cleared against the bank on the bank's date "
    FOREIGN_SECURITIES_CLEARING
    " investment advice and portfolio management; counted with the fees as securities expenses "
    FINANCIAL_CONSULTANCY
  }

  " the tenant's securities ledger configuration "
  type SecuritiesContext {
    id: ID!
    " the general foreign-securities business "
    foreignSecuritiesBusiness: Business
    " the sort code new securities tax categories are created under "
    sortCode: SortCode
    " one entry per key, with a null tax category for an unassigned one "
    taxCategories: [SecuritiesTaxCategoryAssignment!]!
  }

  " a securities tax category key and the tax category assigned to it "
  type SecuritiesTaxCategoryAssignment {
    id: ID!
    key: SecuritiesTaxCategoryKey!
    " the tax category assigned to the key; null when none is assigned "
    taxCategory: TaxCategory
  }

  " input variables for updateSecuritiesContext; omitted fields are left as they are "
  input SecuritiesContextInput {
    " null clears the stored business "
    foreignSecuritiesBusinessId: UUID
    " null clears the stored sort code "
    sortCode: Int
    " assignments to change; keys not listed keep their tax category "
    taxCategories: [SecuritiesTaxCategoryAssignmentInput!]
  }

  " a tax category to assign to a securities key; a null taxCategoryId unassigns it "
  input SecuritiesTaxCategoryAssignmentInput {
    key: SecuritiesTaxCategoryKey!
    " must be passed explicitly: an id assigns it, null unassigns the key. Leaving it out is rejected "
    taxCategoryId: UUID
  }

  " input variables for updateAdminContext. Every field is optional in effect: an omitted or null field keeps its stored value, so nothing can be cleared. Each field sets the role of the same name on AdminContextInfo "
  input AdminContextInput {
    " ignored: the context updated is always that of the business the request acts on "
    ownerId: UUID!
    " the currency the books are kept in "
    defaultLocalCurrency: Currency
    " ignored: the stored value is not changed "
    defaultForeignCurrency: Currency
    defaultTaxCategoryId: UUID
    " country of the business, as a three-letter country code (ISR for Israel); a counterparty of another country is treated as foreign "
    locality: String
    vatBusinessId: UUID
    inputVatTaxCategoryId: UUID
    outputVatTaxCategoryId: UUID
    propertyOutputVatTaxCategoryId: UUID
    taxBusinessId: UUID
    taxExpensesTaxCategoryId: UUID
    " deferred taxes receivable (deferred tax asset): the balance sheet tax category, under the debtors sort code, that a tax-loss year's deferred tax is debited to "
    deferredTaxAssetTaxCategoryId: UUID
    " deferred tax expenses: the tax category, on the same sort code as the tax expenses, that a tax-loss year's deferred tax is credited to "
    deferredTaxExpensesTaxCategoryId: UUID
    socialSecurityBusinessId: UUID
    exchangeRateTaxCategoryId: UUID
    incomeExchangeRateTaxCategoryId: UUID
    exchangeRateRevaluationTaxCategoryId: UUID
    feeTaxCategoryId: UUID
    generalFeeTaxCategoryId: UUID
    fineTaxCategoryId: UUID
    untaxableGiftsTaxCategoryId: UUID
    balanceCancellationTaxCategoryId: UUID
    developmentForeignTaxCategoryId: UUID
    developmentLocalTaxCategoryId: UUID
    accumulatedDepreciationTaxCategoryId: UUID
    rndDepreciationExpensesTaxCategoryId: UUID
    gnmDepreciationExpensesTaxCategoryId: UUID
    marketingDepreciationExpensesTaxCategoryId: UUID
    depreciationDisposalGainTaxCategoryId: UUID
    depreciationDisposalLossTaxCategoryId: UUID
    depreciationCorrectionTaxCategoryId: UUID
    bankDepositInterestIncomeTaxCategoryId: UUID
    bankDepositWithholdingTaxCategoryId: UUID
    businessTripTaxCategoryId: UUID
    " id of the tag that marks business-trip charges "
    businessTripTagId: UUID
    expensesToPayTaxCategoryId: UUID
    expensesInAdvanceTaxCategoryId: UUID
    incomeToCollectTaxCategoryId: UUID
    incomeInAdvanceTaxCategoryId: UUID
    zkufotExpensesTaxCategoryId: UUID
    zkufotIncomeTaxCategoryId: UUID
    socialSecurityExpensesTaxCategoryId: UUID
    salaryExpensesTaxCategoryId: UUID
    trainingFundExpensesTaxCategoryId: UUID
    pensionFundExpensesTaxCategoryId: UUID
    compensationFundExpensesTaxCategoryId: UUID
    batchedEmployeesBusinessId: UUID
    batchedFundsBusinessId: UUID
    taxDeductionsBusinessId: UUID
    recoveryReserveExpensesTaxCategoryId: UUID
    recoveryReserveTaxCategoryId: UUID
    vacationReserveExpensesTaxCategoryId: UUID
    vacationReserveTaxCategoryId: UUID
    " working days in a month that the vacation reserve divides a monthly wage by for an employee with a 5-day week, 1 to 31 (21.67 when never set) "
    vacationReserveDivisorFiveDayWeek: Float
    " working days in a month that the vacation reserve divides a monthly wage by for an employee with a 6-day week, 1 to 31 (25 when never set) "
    vacationReserveDivisorSixDayWeek: Float
    " a flat employer cost rate for the vacation reserve, in percent of the vacation pay, for every employee, 0 to 100. Used only when vacationReserveIncludeEmployerCosts is on; 0 or never set: each employee's rate is derived from their December salary record "
    vacationReserveEmployerCostRate: Float
    " add the employer costs on vacation pay (Bituach Leumi, pension, severance, training fund) to the vacation reserve; off: the reserve is the vacation pay only "
    vacationReserveIncludeEmployerCosts: Boolean
    poalimBusinessId: UUID
    discountBusinessId: UUID
    otsarHahayalBusinessId: UUID
    isracardBusinessId: UUID
    amexBusinessId: UUID
    calBusinessId: UUID
    otsarHahayalCreditCardBusinessId: UUID
    etanaBusinessId: UUID
    payoneerBusinessId: UUID
    krakenBusinessId: UUID
    etherscanBusinessId: UUID
    swiftBusinessId: UUID
    bankDepositBusinessId: UUID
    dividendWithholdingTaxBusinessId: UUID
    dividendTaxCategoryId: UUID
    salaryExcessExpensesTaxCategoryId: UUID
    " Tax category of donations: added back for tax, and reported on SHAAM 6111 line 183 "
    donationsTaxCategoryId: UUID
    " the retained earnings account (יתרת עודפים, עודפים), a balance sheet tax category in equity. Income and expense accounts open a year at zero, and the profit or loss of the earlier years opens on this account: the uniform format export (uniformFormat) reads it and fails with a message naming it when it is needed and not set. Not a profit and loss tax category (sort codes 800 to 999). Once a ledger lock is set, a chosen account cannot be replaced by another "
    retainedEarningsTaxCategoryId: UUID
    " the ledger lock date (YYYY-MM-DD). Not settable here: a value is refused. Move the lock with lockLedgerRecords (forward) or unlockLedger (back, with a reason) "
    ledgerLock: TimelessDate @deprecated(reason: "Use lockLedgerRecords or unlockLedger")
    foreignSecuritiesBusinessId: UUID
      @deprecated(reason: "Use updateSecuritiesContext(input: { foreignSecuritiesBusinessId })")
    foreignSecuritiesFeesCategoryId: UUID
      @deprecated(
        reason: "Use updateSecuritiesContext with the FOREIGN_SECURITIES_FEES tax category"
      )
    " The date the business started. The same date as AdminBusiness.registrationDate: setting one sets the other "
    dateEstablished: TimelessDate
    " first tax year the business keeps its books in Accounter "
    initialAccounterYear: Int
  }

  " The admin context of one business: the registry mapping well-known accounting roles to concrete entity ids, which the ledger engine depends on. A non-null role that is not configured fails with an error naming the role "
  type AdminContextInfo {
    " same value as ownerId "
    id: ID!
    " the business this context configures "
    ownerId: UUID!
    " the currency the books are kept in "
    defaultLocalCurrency: Currency!
    " the fiat currency crypto-currency amounts are converted to "
    defaultForeignCurrency: Currency!
    " fallback tax category ledger generation uses when a charge with documents has none of its own "
    defaultTaxCategory: TaxCategory!
    " country of the business, as a three-letter country code (ISR for Israel); a counterparty of another country is treated as foreign "
    locality: String!
    " the VAT authority, as a business "
    vatBusiness: Business!
    " VAT on purchases (input VAT) is booked to this tax category "
    inputVatTaxCategory: TaxCategory!
    " VAT on sales (output VAT) is booked to this tax category "
    outputVatTaxCategory: TaxCategory!
    " output VAT on property is booked to this tax category. Fails with an error, rather than returning null, when it is not configured "
    propertyOutputVatTaxCategory: TaxCategory
    " the income tax authority, as a business; used by the tax-expenses ledger of financial charges "
    taxBusiness: Business!
    " tax expenses are booked to this tax category "
    taxExpensesTaxCategory: TaxCategory!
    " deferred taxes receivable (deferred tax asset), a balance sheet tax category under the debtors sort code. The year-end tax expenses charge debits it with the negative tax of a tax-loss year, and credits it in a later profitable year as the carried loss is used. Null when not configured; a loss year then fails with an error naming it "
    deferredTaxAssetTaxCategory: TaxCategory
    " deferred tax expenses, on the same sort code as the tax expenses: the profit and loss side of the deferred tax asset booked by the year-end tax expenses charge. Null when not configured "
    deferredTaxExpensesTaxCategory: TaxCategory
    " the social security authority, as a business; used by salary ledger generation "
    socialSecurityBusiness: Business!
    " exchange-rate differences between a document and its payment are booked to this tax category, where ledger generation does not book them to the tax category of the document itself "
    exchangeRateTaxCategory: TaxCategory!
    " exchange-rate differences of income charges are booked to this tax category "
    incomeExchangeRateTaxCategory: TaxCategory!
    " revaluation of foreign-currency balances is booked to this tax category "
    exchangeRateRevaluationTaxCategory: TaxCategory!
    " fee transactions are booked to this tax category "
    feeTaxCategory: TaxCategory!
    " general bank fees are booked to this tax category; a charge assigned to it needs no documents "
    generalFeeTaxCategory: TaxCategory!
    " fines; the tax report totals the amounts booked to it separately "
    fineTaxCategory: TaxCategory!
    " gifts that are not tax deductible; the tax report totals the amounts booked to it separately "
    untaxableGiftsTaxCategory: TaxCategory!
    " balances cancelled during salary and monthly VAT ledger generation are booked to this tax category "
    balanceCancellationTaxCategory: TaxCategory!
    " development expenses abroad; used by the corporate-tax ruling compliance report "
    developmentForeignTaxCategory: TaxCategory!
    " local development expenses; used by the corporate-tax ruling compliance report "
    developmentLocalTaxCategory: TaxCategory!
    accumulatedDepreciationTaxCategory: TaxCategory
    " depreciation expenses of research and development assets "
    rndDepreciationExpensesTaxCategory: TaxCategory
    " depreciation expenses of general and management assets "
    gnmDepreciationExpensesTaxCategory: TaxCategory
    marketingDepreciationExpensesTaxCategory: TaxCategory
    depreciationDisposalGainTaxCategory: TaxCategory
    depreciationDisposalLossTaxCategory: TaxCategory
    " Ordinary income from cost refunds of depreciated assets (the depreciation they reverse) "
    depreciationCorrectionTaxCategory: TaxCategory
    bankDepositInterestIncomeTaxCategory: TaxCategory
    " Withholding tax receivable for tax the bank withholds on deposit interest "
    bankDepositWithholdingTaxCategory: TaxCategory
    businessTripTaxCategory: TaxCategory
    " the tag that marks business-trip charges "
    businessTripTag: Tag
    " mediating tax category for the part of a spread expense that belongs to a year before its document "
    expensesToPayTaxCategory: TaxCategory!
    " mediating tax category for the part of a spread expense that belongs to a year after its document "
    expensesInAdvanceTaxCategory: TaxCategory!
    " mediating tax category for the part of spread income that belongs to a year before its document "
    incomeToCollectTaxCategory: TaxCategory!
    " mediating tax category for the part of spread income that belongs to a year after its document; the default tax category when none is configured "
    incomeInAdvanceTaxCategory: TaxCategory
    zkufotExpensesTaxCategory: TaxCategory
    zkufotIncomeTaxCategory: TaxCategory
    socialSecurityExpensesTaxCategory: TaxCategory
    salaryExpensesTaxCategory: TaxCategory
    trainingFundExpensesTaxCategory: TaxCategory
    pensionFundExpensesTaxCategory: TaxCategory
    compensationFundExpensesTaxCategory: TaxCategory
    " the business that stands for all employees together: a salary payment made to it is split between the employees by salary ledger generation "
    batchedEmployeesBusiness: Business
    " the business that stands for all funds together: a payment made to it is split between the funds by salary ledger generation "
    batchedFundsBusiness: Business
    " the business that tax deducted from salaries is owed to in salary ledger records "
    taxDeductionsBusiness: Business
    recoveryReserveExpensesTaxCategory: TaxCategory
    recoveryReserveTaxCategory: TaxCategory
    vacationReserveExpensesTaxCategory: TaxCategory
    vacationReserveTaxCategory: TaxCategory
    " working days in a month that the vacation reserve divides a monthly wage by, 5-day week; null: 21.67 "
    vacationReserveDivisorFiveDayWeek: Float
    " working days in a month that the vacation reserve divides a monthly wage by, 6-day week; null: 25 "
    vacationReserveDivisorSixDayWeek: Float
    " flat employer cost rate for the vacation reserve, in percent, used when vacationReserveIncludeEmployerCosts is on; null or 0: derived per employee from the December salary record "
    vacationReserveEmployerCostRate: Float
    " whether the vacation reserve adds the employer costs on vacation pay; false (the default): vacation pay only "
    vacationReserveIncludeEmployerCosts: Boolean!
    " the business that stands for Bank Hapoalim; one of the financial-accounts businesses (see UserContext.financialAccountsBusinessesIds) "
    poalimBusiness: Business
    " the business that stands for Discount Bank; one of the financial-accounts businesses "
    discountBusiness: Business
    " the business that stands for Otsar Hahayal bank; one of the financial-accounts businesses "
    otsarHahayalBusiness: Business
    " the business that stands for the Isracard card company; one of the financial-accounts businesses "
    isracardBusiness: Business
    " the business that stands for the Amex card company; one of the financial-accounts businesses "
    amexBusiness: Business
    " the business that stands for the Cal card company; one of the financial-accounts businesses "
    calBusiness: Business
    " the business that stands for Otsar Hahayal credit cards; one of the financial-accounts businesses "
    otsarHahayalCreditCardBusiness: Business
    " the business that stands for Etana; one of the financial-accounts businesses "
    etanaBusiness: Business
    " the business that stands for Payoneer; one of the financial-accounts businesses "
    payoneerBusiness: Business
    " the business that stands for Kraken; one of the financial-accounts businesses "
    krakenBusiness: Business
    " the business that stands for Etherscan (on-chain wallets); one of the financial-accounts businesses "
    etherscanBusiness: Business
    " the business that stands for SWIFT; ledger generation treats a fee transaction against it as a fee taken by an intermediary, not by the institution holding the account "
    swiftBusiness: Business
    " the business that stands for bank deposits; a charge with it as a party is a bank deposit charge "
    bankDepositBusiness: Business
    " the business that tax withheld on paid dividends is credited to in the dividend ledger "
    dividendWithholdingTaxBusiness: Business
    " the tax category paid dividends are debited to in the dividend ledger "
    dividendTaxCategory: TaxCategory
    " excess salary expenses; the tax report totals the amounts booked to it separately "
    salaryExcessExpensesTaxCategory: TaxCategory!
    " Tax category of donations: added back for tax, and reported on SHAAM 6111 line 183 "
    donationsTaxCategory: TaxCategory
    " the retained earnings account (יתרת עודפים, עודפים), a balance sheet tax category in equity. Income and expense accounts open a year at zero, and the profit or loss of the earlier years opens on this account: the uniform format export (uniformFormat) reads it and fails with a message naming it when it is needed and not set. Null when not configured "
    retainedEarningsTaxCategory: TaxCategory
    " the ledger lock date: a charge whose earliest date (over its transactions, documents and ledger records) is on or before it is locked and its ledger is not regenerated. Null when no lock is set "
    ledgerLock: TimelessDate
    foreignSecuritiesBusiness: Business
      @deprecated(reason: "Use securitiesContext.foreignSecuritiesBusiness")
    foreignSecuritiesFeesCategory: TaxCategory
      @deprecated(
        reason: "Use the FOREIGN_SECURITIES_FEES entry of securitiesContext.taxCategories"
      )
    " the securities ledger configuration: the general foreign-securities business, the sort code and the tax category per securities key "
    securitiesContext: SecuritiesContext!
    " The date the business started. The same date as AdminBusiness.registrationDate; null when not recorded "
    dateEstablished: TimelessDate
    " first tax year the business keeps its books in Accounter; null when not recorded "
    initialAccounterYear: Int
  }
`;
