import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    adminContext(ownerId: UUID): AdminContextInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    updateAdminContext(context: AdminContextInput!): AdminContextInfo!
      @requiresAuth
      @requiresRole(role: "business_owner")
    " set or clear the tenant's securities tax categories and sort code "
    updateSecuritiesContext(input: SecuritiesContextInput!): SecuritiesContext!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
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
    taxCategory: TaxCategory
  }

  " input variables for updateSecuritiesContext; omitted fields are left as they are "
  input SecuritiesContextInput {
    " null clears the stored business "
    foreignSecuritiesBusinessId: UUID
    " null clears the stored sort code "
    sortCode: Int
    taxCategories: [SecuritiesTaxCategoryAssignmentInput!]
  }

  " a tax category to assign to a securities key; a null taxCategoryId unassigns it "
  input SecuritiesTaxCategoryAssignmentInput {
    key: SecuritiesTaxCategoryKey!
    taxCategoryId: UUID
  }

  " input variables for updateAdminContext "
  input AdminContextInput {
    ownerId: UUID!
    defaultLocalCurrency: Currency
    defaultForeignCurrency: Currency
    defaultTaxCategoryId: UUID
    locality: String
    vatBusinessId: UUID
    inputVatTaxCategoryId: UUID
    outputVatTaxCategoryId: UUID
    propertyOutputVatTaxCategoryId: UUID
    taxBusinessId: UUID
    taxExpensesTaxCategoryId: UUID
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
    ledgerLock: TimelessDate
    foreignSecuritiesBusinessId: UUID
      @deprecated(reason: "Use updateSecuritiesContext(input: { foreignSecuritiesBusinessId })")
    foreignSecuritiesFeesCategoryId: UUID
      @deprecated(
        reason: "Use updateSecuritiesContext with the FOREIGN_SECURITIES_FEES tax category"
      )
    " The date the business started. The same date as AdminBusiness.registrationDate: setting one sets the other "
    dateEstablished: TimelessDate
    initialAccounterYear: Int
  }

  " defines a tag / category for charge arrangement"
  type AdminContextInfo {
    id: ID!
    ownerId: UUID!
    defaultLocalCurrency: Currency!
    defaultForeignCurrency: Currency!
    defaultTaxCategory: TaxCategory!
    locality: String!
    vatBusiness: Business!
    inputVatTaxCategory: TaxCategory!
    outputVatTaxCategory: TaxCategory!
    propertyOutputVatTaxCategory: TaxCategory
    taxBusiness: Business!
    taxExpensesTaxCategory: TaxCategory!
    socialSecurityBusiness: Business!
    exchangeRateTaxCategory: TaxCategory!
    incomeExchangeRateTaxCategory: TaxCategory!
    exchangeRateRevaluationTaxCategory: TaxCategory!
    feeTaxCategory: TaxCategory!
    generalFeeTaxCategory: TaxCategory!
    fineTaxCategory: TaxCategory!
    untaxableGiftsTaxCategory: TaxCategory!
    balanceCancellationTaxCategory: TaxCategory!
    developmentForeignTaxCategory: TaxCategory!
    developmentLocalTaxCategory: TaxCategory!
    accumulatedDepreciationTaxCategory: TaxCategory
    rndDepreciationExpensesTaxCategory: TaxCategory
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
    businessTripTag: Tag
    expensesToPayTaxCategory: TaxCategory!
    expensesInAdvanceTaxCategory: TaxCategory!
    incomeToCollectTaxCategory: TaxCategory!
    incomeInAdvanceTaxCategory: TaxCategory
    zkufotExpensesTaxCategory: TaxCategory
    zkufotIncomeTaxCategory: TaxCategory
    socialSecurityExpensesTaxCategory: TaxCategory
    salaryExpensesTaxCategory: TaxCategory
    trainingFundExpensesTaxCategory: TaxCategory
    pensionFundExpensesTaxCategory: TaxCategory
    compensationFundExpensesTaxCategory: TaxCategory
    batchedEmployeesBusiness: Business
    batchedFundsBusiness: Business
    taxDeductionsBusiness: Business
    recoveryReserveExpensesTaxCategory: TaxCategory
    recoveryReserveTaxCategory: TaxCategory
    vacationReserveExpensesTaxCategory: TaxCategory
    vacationReserveTaxCategory: TaxCategory
    poalimBusiness: Business
    discountBusiness: Business
    otsarHahayalBusiness: Business
    isracardBusiness: Business
    amexBusiness: Business
    calBusiness: Business
    otsarHahayalCreditCardBusiness: Business
    etanaBusiness: Business
    payoneerBusiness: Business
    krakenBusiness: Business
    etherscanBusiness: Business
    swiftBusiness: Business
    bankDepositBusiness: Business
    dividendWithholdingTaxBusiness: Business
    dividendTaxCategory: TaxCategory
    salaryExcessExpensesTaxCategory: TaxCategory!
    ledgerLock: TimelessDate
    foreignSecuritiesBusiness: Business
      @deprecated(reason: "Use securitiesContext.foreignSecuritiesBusiness")
    foreignSecuritiesFeesCategory: TaxCategory
      @deprecated(
        reason: "Use the FOREIGN_SECURITIES_FEES entry of securitiesContext.taxCategories"
      )
    securitiesContext: SecuritiesContext!
    " The date the business started. The same date as AdminBusiness.registrationDate "
    dateEstablished: TimelessDate
    initialAccounterYear: Int
  }
`;
