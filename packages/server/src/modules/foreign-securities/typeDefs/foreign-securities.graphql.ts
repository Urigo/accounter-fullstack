import { gql } from 'graphql-modules';

export default gql`
  extend type ForeignSecuritiesCharge {
    " Securities referenced by this charge's transactions, resolved against the ingested Poalim securities list "
    securities: [ChargeSecurity!]!
    " Main-counterparty candidates, after dropping securities whose trades cancel out within the charge. A single entry is the charge's counterparty; more than one means the charge spans several securities and has no single counterparty "
    counterparties: [FinancialEntity!]!
  }

  " A security key carried by a charge's transaction descriptions, with its reference details when ingested "
  type ChargeSecurity {
    id: ID!
    " Poalim security key, leading zeros stripped "
    securityKey: String!
    " Reference details; null when no matching security was ingested for this owner "
    details: Security
    " The security's own business, reached through the key -> ISIN identifier bridge. Null when the key has no security business yet — the reference feed can be ingested before the executions that create one "
    securityBusiness: SecurityBusiness
    " The charge's transactions whose description carries this key "
    transactions: [Transaction!]!
    " Ingested portfolio executions matched to those transactions by account, date and amount "
    executions: [SecurityExecution!]!
    " Net of the charge's non-fee transactions booked against the security's business. Null when the security has no business, or when those transactions move in more than one currency or are none "
    netAmount: FinancialAmount
    " Whether the security was left out of the charge's counterparties because its trades cancel out within the charge (say, a buy reversed by a sell of the same amount) "
    isOffsetting: Boolean!
  }

  " One executed action in a Poalim securities portfolio: a buy, sale, dividend, interest payment, redemption, distribution or transfer. Scraped from the bank's portfolio feed, not from the bank statement; the bank transaction that moved the cash is a separate record. Amounts are not converted: each field says which currency it is in "
  type SecurityExecution {
    id: UUID!
    " Trade (execution) date "
    tradeDate: TimelessDate!
    " Value date (YYYY-MM-DD). The cash movement is paired to the execution by this date: the bank transaction's debit date, or else its event date, is expected to equal it "
    valueDate: TimelessDate
    " Settlement date (YYYY-MM-DD), as the bank reports it "
    settlementDate: TimelessDate
    " Set for corporate actions such as dividends "
    paymentDate: TimelessDate
    " What the execution did: buy, sale, dividend or interest payment, redemption, stock distribution or transfer "
    tradeType: SecurityTradeType!
    " The coarser bucket the bank files the execution under "
    transactionType: SecurityTransactionType!
    " Set for corporate actions such as dividends "
    paymentType: SecurityPaymentType
    " Nominal value — source field NV. Fractional for ETFs and mutual funds "
    quantity: Float
    " The bank's quoted price of the trade, a bare number passed through as is (source field TradePrice): its unit is the bank's, not recorded or converted here. No amount is computed from it, so quantity times tradePrice is not guaranteed to equal the value of the trade. For money read tradeGrossValue or netValue, which carry their currency "
    tradePrice: Float
    " Value before commissions and taxes "
    tradeGrossValue: FinancialAmount
    " Net cash effect of the execution, in the trade currency "
    netValue: FinancialAmount
    " The same net effect in ILS, as the bank reports it "
    netValueIls: FinancialAmount
    " Trade commission, in the trade currency "
    tradeCommission: FinancialAmount
    " Management fees, in the trade currency "
    managementFees: FinancialAmount
    " Israeli tax, in the trade currency. Source column israe_tax_value — the missing letter is the bank's. The tax withheld from the cash leg, per kind and in the settlement currency, is in the fields below "
    israelTaxValue: FinancialAmount
    " Tax withheld abroad, in the settlement currency; negative for a refund. Source column foreign_tax_value_settlement_currency "
    foreignTaxValue: FinancialAmount
    " Israeli tax withheld on the payment, in the settlement currency; negative for a refund. Source column israel_tax_value_by_payments_settlement_currency "
    israelTaxValueByPayments: FinancialAmount
    " Capital gains tax, in the settlement currency; negative for a refund. Usually restates israelTaxValueByPayments rather than adding to it. Source column capital_tax_value_settlement_currency "
    capitalTaxValue: FinancialAmount
    " Nominal profit or loss in ILS, as the bank reports it. For a figure computed from the ingested FIFO lots use capitalGain "
    nominalProfitLoss: FinancialAmount
    " Real profit or loss in ILS, as the bank reports it "
    realProfitLoss: FinancialAmount
    " The security's symbol as carried by the execution row; null when the bank reports none "
    symbol: String
    " The security's ISIN as carried by the execution row; null when the bank reports none "
    isin: String
    " For a sale or a redemption: its capital gain, worked out from the FIFO lots of the account it was made in; lots moved in from another of the owner's accounts keep their cost. Null for any other execution and for a cancelled one "
    capitalGain: SecurityCapitalGainResult
  }

  " The capital gain of a sale or a redemption, from the FIFO lots it disposes of. Local amounts are at the Bank of Israel representative rates of the event dates (see SecurityExecution.eventDate) of the disposal and of each lot's acquisition, the rates the ledger books them at. The real/inflationary split is a company's, with the CPI as the index: for an individual, s.88 makes the exchange rate the index on foreign-currency securities, which is what the bank's figures follow. Commissions are left out: they are booked as fees "
  type SecurityCapitalGain {
    " The disposal's execution id "
    id: ID!
    " Units disposed of "
    quantity: Float!
    " What the units fetched before tax, in the currency they were paid in "
    proceeds: FinancialAmount!
    " The representative rate of the disposal's event date: a sale's trade date, a redemption's redemption date, or a corrected date entered by hand "
    saleRate: Float!
    " What the units cost, in the currency they were paid in "
    cost: FinancialAmount!
    " Proceeds less cost, in the currency they were paid in "
    originCurrencyGain: FinancialAmount!
    " Local proceeds at the sale rate, less each lot's local cost at its purchase rate "
    nominalGain: FinancialAmount!
    " The part of the nominal gain due to the price: originCurrencyGain at the sale rate "
    priceGain: FinancialAmount!
    " The part of the nominal gain due to the exchange rate: each lot's cost times the rate's change since its purchase "
    exchangeRateGain: FinancialAmount!
    " Income Tax Ordinance s.88, with the CPI as the index (a company's): the exempt part of the nominal gain (סכום אינפלציוני). Never negative, never more than the gain, and nothing on a loss "
    inflationaryAmount: FinancialAmount!
    " s.88: the nominal gain less the inflationary amount (רווח הון ריאלי). A loss is not indexed "
    realGain: FinancialAmount!
    " The acquisitions the disposed units are drawn from, first in, first out "
    lots: [SecurityCapitalGainLot!]!
  }

  " The units of a disposal drawn from one acquisition, first in, first out "
  type SecurityCapitalGainLot {
    id: ID!
    " The buy (or dividend in kind) the units came from "
    purchaseExecutionId: UUID!
    " Trade date of that acquisition (YYYY-MM-DD) "
    purchaseDate: TimelessDate!
    " Units of the disposal drawn from this acquisition "
    quantity: Float!
    " What the units cost, in the currency they were paid in "
    cost: FinancialAmount!
    " The cost at purchaseRate: the original price "
    costLocal: FinancialAmount!
    " Exchange rate to the local currency on the acquisition's event date: a buy's trade date, a dividend in kind's distribution date, or a corrected date entered by hand; 1 when the security is paid in the local currency "
    purchaseRate: Float!
    " The lot's share of the local proceeds: the consideration "
    consideration: FinancialAmount!
    " The month of the CPI known on the purchase date, YYYY-MM "
    purchaseIndexPeriod: String!
    " The month of the CPI known on the sale date, YYYY-MM "
    saleIndexPeriod: String!
    " The CPI known on the sale date over the CPI known on the purchase date "
    indexRatio: Float!
    " The lot's consideration less its local cost, in the local currency "
    nominalGain: FinancialAmount!
    " The lot's part of SecurityCapitalGain.inflationaryAmount, in the local currency "
    inflationaryAmount: FinancialAmount!
    " The lot's part of SecurityCapitalGain.realGain, in the local currency "
    realGain: FinancialAmount!
  }

  " A disposal's capital gain, or why it cannot be worked out "
  union SecurityCapitalGainResult = SecurityCapitalGain | CommonError

  " Direction of a securities execution, as the bank files it "
  enum SecurityTradeType {
    " adds units to the position; cash goes out "
    BUY
    " removes units from the position; cash comes in "
    SELL
    " cash comes in; the unit count does not change "
    DIVIDEND_PAYMENT
    " cash comes in; the unit count does not change "
    INTEREST_PAYMENT
    " removes units from the position; cash comes in "
    REDEMPTION
    " adds units with no cash movement, e.g. a dividend in kind "
    STOCK_DISTRIBUTION
    " units moved into the account; no cash movement "
    TRANSFER_IN
    " units moved out of the account; no cash movement "
    TRANSFER_OUT
    " two-sided transfer into the account: adds units, no cash movement "
    TRANSFER_IN_TWO_SIDED
    " two-sided transfer out of the account: removes units, no cash movement "
    TRANSFER_OUT_TWO_SIDED
  }

  " The bucket the bank files an execution under; coarser than SecurityTradeType "
  enum SecurityTransactionType {
    BUY
    SELL
    PAYMENTS_AND_CORPORATE_ACTIONS
    TRANSFERS
    " The bank's catch-all bucket (אחר) "
    OTHER
  }

  " The corporate action behind a payment execution "
  enum SecurityPaymentType {
    DIVIDEND
    " shares received instead of cash "
    DIVIDEND_IN_KIND
    INTEREST
    REDEMPTION
    EXPIRATION
    SHARE_CONSOLIDATION
    COMPULSORY_TENDER_OFFER
    CONSOLIDATION_OR_CAPITAL_REDUCTION
  }

  " Static reference details of a security held in a Poalim trading account "
  type Security {
    id: UUID!
    " Poalim security key, as reported by the bank (unpadded) "
    key: String!
    " English name, as the bank reports it "
    engName: String!
    " Hebrew name, as the bank reports it "
    hebName: String!
    symbol: String
    engSymbol: String
    hebSymbol: String
    " Instrument type label, as the bank reports it (free text) "
    itemType: String!
    stockType: String
    " Empty string in the source is normalized to null "
    exchange: String
    " Kept as a free string, not the Currency enum, for source fidelity "
    currencyCode: String!
    " Whether the bank flags the security as an ETF; null when not reported "
    isEtf: Boolean
    " The bank's raw flag, as reported. For locality against the tenant use SecurityBusiness.isForeign (null when unknown) "
    isForeign: Boolean! @deprecated(reason: "Use ChargeSecurity.securityBusiness.isForeign")
    " When the reference list was last scraped "
    asOfDate: DateTime!
  }
`;
