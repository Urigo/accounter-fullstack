import { gql } from 'graphql-modules';

export default gql`
  " Summary of a single inserted transaction row "
  type InsertedTransactionSummary {
    id: ID!
    date: String
    description: String
    amount: String
    account: String
    " The charge the row is in, when it has one: link to it in the Accounter web app as /charges/<chargeId> "
    chargeId: UUID
  }

  " A field that changed on an existing row (reserved for future upsert logic) "
  type ChangedField {
    field: String!
    oldValue: String
    newValue: String
  }

  " What a value date the bank restated means for the ledger of the row's charge "
  type ValueDateRestatement {
    " yyyy-mm-dd, as the other changed values of a scrape are strings "
    oldValueDate: String
    newValueDate: String
    " the charge already has ledger records, built with the old value date "
    ledgerBuilt: Boolean!
    " the old or the new value date is on or before the ledger lock "
    inLockedPeriod: Boolean!
  }

  " A value date the bank restated on a row of a charge whose ledger was already built, or that falls on or before the ledger lock. Shown on the charge until its ledger is regenerated or it is dismissed "
  type BankValueDateRestatement {
    id: UUID!
    " the scraped row the bank restated "
    sourceRowId: UUID!
    oldValueDate: TimelessDate
    newValueDate: TimelessDate
    ledgerBuilt: Boolean!
    inLockedPeriod: Boolean!
    " when a scrape first brought the restatement "
    detectedAt: DateTime!
  }

  " Where a foreign (SWIFT) transfer stands at the bank "
  enum SwiftTransferState {
    PENDING
    AWAITING_FOREIGN_BANK
    DONE
    CANCELLED
    UNKNOWN
  }

  " The bank's status of the foreign (SWIFT) transfer a transaction came from "
  type SwiftTransferStatus {
    state: SwiftTransferState!
    " the bank's own status code (0W pending, 0B awaiting the foreign bank, 0Y done, 1C cancelled by the sender) "
    code: String
    " the bank's own description of the status, in Hebrew "
    description: String
  }

  " The SWIFT message of a foreign bank transfer (wire), field by field as the bank received it. A field the message does not have is null. Text is as the banks wrote it, line breaks included; names in it are what the sender typed "
  type SwiftTransferDetails {
    " the other party, as the bank lists the transfer "
    partyName: String
    " the sender's name, as the bank reads it from the message "
    orderingCustomerName: String
    " field 20: the reference the sending bank gave the transfer "
    sendersReference: String
    " field 23B: the kind of transfer, usually CRED "
    bankOperationCode: String
    " field 23E: instructions for the receiving bank "
    instructionCode: String
    " field 32A: value date, currency and the amount that settled between the banks, such as 240115USD4980,00 "
    valueDateAndAmount: String
    " field 33B: currency and the amount the sender ordered, before fees on the way, such as USD5000,00 "
    instructedAmount: String
    " field 36: exchange rate, when the ordered and the settled currency differ "
    exchangeRate: String
    " field 50F or 50K: the sender (ordering customer): account, name and address. In the 50F form each line opens with its number, such as 1/ before the name "
    orderingCustomer: String
    " field 52A or 52D: the sender's bank "
    orderingInstitution: String
    " field 53A or 53B: the correspondent bank of the sending bank "
    sendersCorrespondent: String
    " field 54A: the correspondent bank of the receiving bank "
    receiversCorrespondent: String
    " field 57A or 57D: the bank that holds the beneficiary's account "
    accountWithInstitution: String
    " field 59 or 59F: the beneficiary: account, name and address "
    beneficiaryCustomer: String
    " field 70: remittance information, what the payment is for: invoice numbers, a transfer id (after /ROC/) "
    remittanceInformation: String
    " field 71A: who pays the banks' charges: OUR (sender), SHA (shared) or BEN (beneficiary) "
    detailsOfCharges: String
    " field 71F: charges the banks on the way took off the amount "
    sendersCharges: String
    " field 72: notes from the sending bank to the receiving bank "
    senderToReceiverInformation: String
    " field 77B: regulatory reporting "
    regulatoryReporting: String
  }

  extend interface Transaction {
    " the bank's status of the foreign (SWIFT) transfer this transaction came from, such as a transfer's fee; null for any other transaction "
    swiftStatus: SwiftTransferStatus
    " the full SWIFT message of the foreign transfer (wire) this transaction came from: sender, banks on the way, references, amounts and what it was for. It is on the transfer's fee line, which sits in the charge of the transfer; null for any other transaction "
    swiftTransfer: SwiftTransferDetails
  }

  extend type CommonTransaction {
    swiftStatus: SwiftTransferStatus
    swiftTransfer: SwiftTransferDetails
  }

  extend type ConversionTransaction {
    swiftStatus: SwiftTransferStatus
    swiftTransfer: SwiftTransferDetails
  }

  extend type ChargeMetadata {
    " value dates the bank restated after the charge's ledger was built or that fall in the locked period, until the ledger is regenerated or they are dismissed "
    bankValueDateRestatements: [BankValueDateRestatement!]!
  }

  " A stored row the bank sent again with different values "
  type ChangedTransaction {
    id: ID!
    changedFields: [ChangedField!]!
    " set when the bank restated the row's value date and the row is in a charge: whether that charge's ledger is built or locked "
    valueDateRestatement: ValueDateRestatement
    " The charge the row is in, when it has one: link to it in the Accounter web app as /charges/<chargeId> "
    chargeId: UUID
  }

  " Result of a scraper upload mutation "
  type ScraperUploadResult {
    inserted: Int!
    skipped: Int!
    insertedIds: [String!]!
    insertedTransactions: [InsertedTransactionSummary!]!
    changedTransactions: [ChangedTransaction!]!
    " Stored rows the bank restated, held back until the user approves them (Otsar Hahayal credit cards only) "
    pendingRestatements: [PendingRestatement!]
  }

  " A stored deal the bank restated: applied only once the user approves it "
  type PendingRestatement {
    " The stored row the restatement would rewrite "
    id: ID!
    " Index of the restating deal in the uploaded transactions "
    incomingIndex: Int!
    changedFields: [ChangedField!]!
  }

  # ── Poalim ILS ──────────────────────────────────────────────────────────────

  " Input for a Poalim ILS (NIS) bank account transaction "
  input PoalimIlsTransactionInput {
    accountNumber: Int!
    activityDescription: String!
    activityDescriptionIncludeValueDate: String
    activityTypeCode: Int!
    bankNumber: Int!
    beneficiaryDetailsData: String
    beneficiaryDetailsDataMessageDetail: String
    beneficiaryDetailsDataMessageHeadline: String
    beneficiaryDetailsDataPartyHeadline: String
    beneficiaryDetailsDataPartyName: String
    beneficiaryDetailsDataRecordNumber: Int
    beneficiaryDetailsDataTableNumber: Int
    branchNumber: Int!
    comment: String
    commentExistenceSwitch: Boolean!
    contraAccountNumber: Int!
    contraAccountTypeCode: Int!
    contraBankNumber: Int!
    contraBranchNumber: Int!
    currentBalance: Float!
    dataGroupCode: Int!
    details: String
    differentDateIndication: String!
    englishActionDesc: String
    eventActivityTypeCode: Int!
    eventAmount: Float!
    eventDate: String!
    eventId: String!
    executingBranchNumber: Int!
    expandedEventDate: String!
    fieldDescDisplaySwitch: Boolean!
    formattedEventDate: String!
    formattedOriginalEventCreateDate: String
    formattedValueDate: String
    internalLinkCode: Int!
    marketingOfferContext: Boolean!
    offerActivityContext: String
    originalEventCreateDate: Int!
    pfmDetails: String
    recordNumber: Int!
    referenceCatenatedNumber: Int!
    referenceNumber: String!
    rejectedDataEventPertainingIndication: String
    serialNumber: Int!
    tableNumber: Int!
    textCode: Int!
    transactionType: String!
    urlAddressNiar: String
    valueDate: String!
  }

  # ── Poalim Foreign ──────────────────────────────────────────────────────────

  " Input for a Poalim foreign currency bank account transaction "
  input PoalimForeignTransactionInput {
    accountName: String
    accountNumber: Int!
    activityDescription: String!
    activityTypeCode: Int!
    bankNumber: Int!
    branchNumber: Int!
    commentExistenceSwitch: Boolean!
    comments: String
    contraAccountFieldNameLable: String
    contraAccountNumber: Int!
    contraBankNumber: Int!
    contraBranchNumber: Int!
    contraCurrencyCode: Int!
    currency: Currency!
    currencyLongDescription: String!
    currencyRate: Float!
    currencySwiftCode: String!
    currentBalance: Float!
    dataGroupCode: Boolean!
    eventActivityTypeCode: Int!
    eventAmount: Float!
    eventDetails: String
    eventNumber: Int!
    executingDate: String!
    formattedExecutingDate: String!
    formattedValueDate: String
    metadataAttributesContraAccountFieldNameLable: String
    metadataAttributesContraAccountNumber: String
    metadataAttributesContraBankNumber: String
    metadataAttributesContraBranchNumber: String
    metadataAttributesContraCurrencyCode: String
    metadataAttributesCurrencyRate: String
    metadataAttributesDataGroupCode: String
    metadataAttributesOriginalEventKey: String
    metadataAttributesRateFixingCode: String
    originalEventKey: Boolean!
    originalSystemId: Int!
    rateFixingCode: Int!
    rateFixingDescription: String
    rateFixingShortDescription: String!
    referenceCatenatedNumber: Int!
    referenceNumber: String!
    transactionType: String!
    urlAddress: String
    urlAddressNiar: String
    validityDate: String!
    valueDate: String!
  }

  # ── Poalim Securities ───────────────────────────────────────────────────────

  " Static reference info for a single security held in a Poalim portfolio account (no holdings or balances) "
  input PoalimSecurityInput {
    accountNumber: Int!
    allowedOrderDirection: String
    asOfDate: String!
    bankNumber: Int!
    branchNumber: Int!
    contractType: String
    creationEquityNum: String
    currencyCode: String!
    engName: String!
    engSymbol: String
    equitySubType: Int!
    equityType: Int!
    exchange: String!
    expirationDate: String
    hebName: String!
    hebSymbol: String
    isEtf: Boolean
    isForeign: Boolean!
    itemType: String!
    securityKey: String!
    stockType: String
    symbol: String
  }

  # ── Poalim Security Prices ──────────────────────────────────────────────────

  " Where a Poalim security price comes from "
  enum PoalimSecurityPriceSource {
    " A daily close from the bank's market history, for exchange-traded securities "
    HISTORY
    " The bank's last known price and its date, for securities with no market history (bonds, non-traded funds) "
    LAST_KNOWN
  }

  " The market price of a security on a date, as the bank reports it "
  input PoalimSecurityPriceInput {
    " The bank's own security number, as in PoalimSecurityInput.securityKey "
    securityKey: String!
    " The trading day of a HISTORY close, or the date of a LAST_KNOWN price "
    date: TimelessDate!
    " The price exactly as the bank sends it, with no divider applied. Must be positive "
    closePrice: Float!
    " The bank's own currency code of the price "
    currencyCode: String
    " 1 or 100. 100 means the price is in minor units (cents, pence, agorot), or percent of face value for a bond. Null reads as 1 "
    currencyDivider: Int
    source: PoalimSecurityPriceSource!
  }

  " What an upload of security prices did, each price counted against what was stored before the upload "
  type PoalimSecurityPriceUploadResult {
    " Prices for a key and date that had none "
    inserted: Int!
    " Prices that changed a stored price: a history close over a last known price, or a last known price that moved "
    updated: Int!
    " Prices equal to the stored one, and last known prices for a date that has a history close "
    unchanged: Int!
    " Every open restatement of the business, found by this upload or an earlier one: rewrites of a security's history by the bank, held back until the user applies them. Differing history closes are not counted above "
    pendingRestatements: [PoalimSecurityPriceRestatement!]!
  }

  " A rewrite of a security's price history by the bank, held back until the user applies it. A security can have several: the bank can rewrite again before the user decides "
  type PoalimSecurityPriceRestatement {
    " The open restatement "
    id: UUID!
    " The bank's own security number "
    securityKey: String!
    " When the rewrite was first detected "
    firstDetectedAt: DateTime!
    " When an upload last found differing prices of the security while this restatement was open "
    lastDetectedAt: DateTime!
    " The newest date that differed on first detection "
    lastChangedDate: TimelessDate!
    " The first day of the security's full history, never later than its oldest stored history close: fetch from here before applying "
    fetchFrom: TimelessDate!
    " The median of new price divided by stored price over the differing dates: a split shows as its ratio "
    impliedRatio: Float
    " How many dates differed on first detection "
    changedCount: Int!
    " The dates that differed on first detection, oldest first, at most 50 "
    changes: [PoalimSecurityPriceChange!]!
  }

  " A date whose new history close differs from the stored one "
  type PoalimSecurityPriceChange {
    date: TimelessDate!
    " The stored close, as the bank sent it "
    storedPrice: Float!
    " The new close, as the bank sends it now "
    newPrice: Float!
  }

  " A restatement the user approved: the security's full history, to replace the stored one "
  input PoalimSecurityPriceRestatementInput {
    " The bank's own security number "
    securityKey: String!
    " The newest restatement of the security the user was offered, which must be open. Refused if the security has a newer one by now: the bank rewrote its history again, so fetch it again "
    basedOnRestatementId: UUID!
    " The security's full history: history closes only (a last known price is refused), at least one, starting no later than its oldest stored close, and reaching every stored close written before the rewrite. Every price must be of this security "
    prices: [PoalimSecurityPriceInput!]!
  }

  " What applying restatements did, each price counted against what was stored before. Every applied price is written again, under the security's newest restatement, whatever its count "
  type PoalimSecurityPricesApplyResult {
    " Prices for a key and date that had none "
    inserted: Int!
    " Prices that changed a stored price "
    updated: Int!
    " Prices equal to the stored one; written again all the same "
    unchanged: Int!
    " Stored history closes deleted because the applied history does not have their date. Closes dated after the applied history are kept and not counted "
    removed: Int!
  }

  " A security the scraper should fetch prices for "
  type PoalimSecurityPriceTarget {
    " The bank's own security number "
    securityKey: String!
    " The first day to fetch prices from "
    fetchFrom: TimelessDate!
  }

  # ── Poalim Securities Transactions ──────────────────────────────────────────

  # Field names mirror the bank's own, misspellings included (israeTaxValue,
  # peymentPecentage, tradeCurrnecyRate, lastTranactionDate,
  # fundPlusAccumulatedInerestValue), so the mapping stays mechanical.
  " A single executed activity inside a Poalim securities portfolio — buy, sell, dividend or interest payment, redemption or other corporate action "
  input PoalimSecurityTransactionInput {
    accountName: String
    accountNumber: Int!
    accumulatedInterest: Float
    agentCommissionValueTradeCurrency: Float
    bankNumber: Int!
    branchNumber: Int!
    cancelDate: String
    capitalTaxPercent: Float
    capitalTaxValueSettlementCurrency: Float
    commissionsCurrency: String
    engName: String
    engNameFull: String
    exDate: String
    exDateBalance: Float
    exchangeCountry: String
    executedNv: Float
    executingBranch: String
    executionDate: String
    expiryDate: String
    financialAccountBranch: String
    financialAccountNumber: String
    foreignTaxPercent: Float
    foreignTaxValueSettlementCurrency: Float
    fundPlusAccumulatedInerestValue: Float
    hebName: String
    hebNameFull: String
    impliedAssetMult: Float
    isCancelTransaction: String
    isJumbo: Boolean
    isTradable: String
    isUsEquity: String
    isin: String
    israeTaxValue: Float
    israelTaxPercent: Float
    israelTaxValueByPaymentsSettlementCurrency: Float
    issueCurrency: String
    issueCurrencyToTradeCurrencyRate: Float
    issuerCountry: String
    issuerCountryCode: String
    issuerExchange: String
    lastTranactionDate: String
    managementFeesPercent: Float
    managementFeesValueNis: Float
    managementFeesValueTradeCurrency: Float
    netValueNis: Float
    netValueSettlementCurrency: Float
    netValueTradeCurrency: Float
    nominalProfitLossLinkage: Float
    nominalProfitLossNis: Float
    nv: Float
    orderOrigin: String
    orderSubject: String
    orderType: String
    orderedNv: Float
    orderedValue: Float
    paymentCurrency: String
    paymentDate: String
    paymentLinkingValue: Float
    paymentName: String
    paymentType: String
    personalCurrencyRate: Float
    peymentPecentage: Float
    postActionDeductionBalance: Float
    postDeductionTaxValueNis: Float
    previousActionsDeductions: Float
    realProfitLossNis: Float
    security: String!
    securityGroup: String
    securitySubGroup: String
    settlementCurrency: String
    settlementDate: String
    settlementPrice: Float
    symbol: String
    symbolOsi: String
    tradeCommissionPercent: Float
    tradeCommissionValueNis: Float
    tradeCommissionValueTradeCurrency: Float
    tradeCurrency: String
    tradeCurrnecyRate: Float
    tradeDate: String!
    tradeGrossValueNis: Float
    tradeGrossValueTradeCurrency: Float
    tradePrice: Float
    tradeType: String!
    transactionType: String!
    valueDate: String
  }

  # ── Poalim Swift ────────────────────────────────────────────────────────────

  " Input for a saved beneficiary of a Poalim account's foreign transfers "
  input PoalimForeignTransferBeneficiaryInput {
    " the account the beneficiary is saved on "
    bankNumber: Int!
    branchNumber: Int!
    accountNumber: Int!
    " the bank's id of the beneficiary: transfer orders name it "
    beneficiaryId: String!
    beneficiaryExtensionId: String
    name: String!
    typeCode: Int
    typeDescription: String
    relationshipCode: Int
    relationshipDescription: String
    country: String
    " the beneficiary's account at their bank: an IBAN, or a local account number "
    beneficiaryAccount: String
    bankName: String
    bankId: String
    bankCountry: String
    " YYYY-MM-DD "
    lastTransferDate: String
    " the beneficiary as the bank returned it, as JSON "
    raw: String!
  }

  " Input for a Poalim outgoing foreign transfer order: the list row, and the order details when they were fetched "
  input PoalimForeignTransferOrderInput {
    " the account the order was sent from "
    bankNumber: Int!
    branchNumber: Int!
    accountNumber: Int!
    orderNumber: Int!
    " the bank's order status code; 06 is executed "
    statusCode: String!
    statusDescription: String
    beneficiaryName: String!
    " the free-text reference typed when the transfer was sent "
    reference: String
    amount: Float!
    " ISO 4217 code of the transfer currency "
    currency: String!
    " the Bank of Israel transfer purpose "
    transferPurpose: String
    " the beneficiary bank's SWIFT (BIC) prefix, from the list row "
    beneficiaryBankId: String
    " ISO timestamp of the order's last status change "
    lastUpdatedAt: String
    " 12-digit serial; its last 5 digits are the account statement row's reference "
    eventSerialId: String
    eventId: String
    " YYYY-MM-DD "
    debitDate: String
    debitCurrency: String
    debitAccountType: String
    transferPurposeCode: String
    transferMethod: String
    bankFeeTerms: String
    foreignFeeTerms: String
    foreignFeeTermsCode: String
    taxAmount: Float
    " the payment details sent with the transfer, one line per bank field "
    paymentDetails: String
    " the beneficiary's id in the account's saved-beneficiaries list "
    beneficiaryId: String
    beneficiaryType: String
    beneficiaryStreet: String
    beneficiaryBuildingNumber: String
    beneficiaryCity: String
    beneficiaryZipCode: String
    beneficiaryCountry: String
    " the beneficiary's account at their bank: an IBAN, or a local account number "
    beneficiaryAccount: String
    beneficiaryBankName: String
    beneficiaryBankSwift: String
    beneficiaryBankAddress: String
    beneficiaryBankCountry: String
    beneficiaryBankClearingId: String
    " the list row as the bank returned it, as JSON "
    rawSummary: String!
    " the order details as the bank returned them, as JSON "
    rawDetails: String
  }

  " Input for a Poalim SWIFT international wire transfer "
  input PoalimSwiftTransactionInput {
    accountNumber: Int
    amount: Float
    bankNumber: Int
    beneficiaryEnglishCityName: String
    beneficiaryEnglishCountryName: String
    beneficiaryEnglishStreetName: String
    branchNumber: Int
    chargePartyName: String
    currencyCodeCatenatedKey: String
    currencyLongDescription: String
    dataOriginCode: String
    documentTypeCode: Int
    formattedStartDate: String
    orderCustomerName: String
    referenceNumber: String
    startDate: String
    swiftAccountWithInstitution57: String
    swiftBankCode: String
    swiftBankOperationCode23B: String
    swiftBeneficiaryCustomer59: String
    swiftCurrencyInstructedAmount33B: String
    swiftDetailsOfCharges71A: String
    swiftExchangeRate36: String
    swiftInstructionCode23E: String
    swiftIsnSerialNumber: String
    swiftOrderingCustomer50K: String
    swiftOrderingInstitution52A: String
    swiftOrderingInstitution52D: String
    swiftReceiversCorrespondent54A: String
    swiftRegulatoryReporting77B: String
    swiftRemittanceInformation70: String
    swiftSendersCharges71F: String
    swiftSendersCorrespondent53A: String
    swiftSendersReference20: String
    swiftSendersToReceiverInformation72: String
    swiftStatusCode: String
    swiftStatusDesc: String
    swiftValueDateCurrencyAmount32A: String
    transferCatenatedId: String
  }

  # ── Isracard ────────────────────────────────────────────────────────────────

  " Input for an Isracard credit card transaction "
  input IsracardTransactionInput {
    adendum: String
    card: String!
    cardIndex: Int!
    chargingDate: String
    city: String
    clientIpAddress: String
    currencyId: String
    currentPaymentCurrency: String
    dealSum: String
    dealSumOutbound: String
    dealSumType: String
    dealsInbound: String
    displayProperties: String
    esbServicesCall: String
    fullPaymentDate: String
    fullPurchaseDate: String
    fullPurchaseDateOutbound: String
    fullSupplierNameHeb: String
    fullSupplierNameOutbound: String
    horaatKeva: String
    isButton: String!
    isCaptcha: String!
    isError: String!
    isHoraatKeva: String!
    isShowDealsOutbound: String
    isShowLinkForSupplierDetails: String
    kodMatbeaMekori: String
    message: String
    moreInfo: String
    paymentDate: String
    paymentSum: String
    paymentSumOutbound: String
    paymentSumSign: String
    purchaseDate: String
    purchaseDateOutbound: String
    returnCode: String
    returnMessage: String
    siteName: String
    solek: String
    specificDate: String
    stage: String
    supplierId: Int
    supplierName: String
    supplierNameOutbound: String
    tablePageNum: Boolean!
    voucherNumber: Int
    voucherNumberRatz: Int
    voucherNumberRatzOutbound: Int
  }

  # ── Amex ────────────────────────────────────────────────────────────────────

  " Input for an American Express credit card transaction "
  input AmexTransactionInput {
    adendum: String
    card: String!
    cardIndex: Int!
    chargingDate: String
    city: String
    clientIpAddress: String
    currencyId: String
    currentPaymentCurrency: String
    dealSum: String
    dealSumOutbound: String
    dealSumType: String
    dealsInbound: String
    displayProperties: String
    esbServicesCall: String
    fullPaymentDate: String
    fullPurchaseDate: String
    fullPurchaseDateOutbound: String
    fullSupplierNameHeb: String
    fullSupplierNameOutbound: String
    horaatKeva: String
    isButton: String!
    isCaptcha: String!
    isError: String!
    isHoraatKeva: String!
    isShowDealsOutbound: String
    isShowLinkForSupplierDetails: String
    kodMatbeaMekori: String
    message: String
    moreInfo: String
    paymentDate: String
    paymentSum: String
    paymentSumOutbound: String
    paymentSumSign: String
    purchaseDate: String
    purchaseDateOutbound: String
    returnCode: String
    returnMessage: String
    siteName: String
    solek: String
    specificDate: String
    stage: String
    supplierId: Int
    supplierName: String
    supplierNameOutbound: String
    tablePageNum: Boolean!
    voucherNumber: Int
    voucherNumberRatz: Int
    voucherNumberRatzOutbound: Int
  }

  # ── Cal ─────────────────────────────────────────────────────────────────────

  " Input for a Cal (Visa Cal) credit card transaction "
  input CalTransactionInput {
    amtBeforeConvAndIndex: String
    branchCodeDesc: String
    card: Int!
    cashAccountTrnAmt: String
    chargeExternalToCardComment: String
    crdExtIdNumTypeCode: String
    curPaymentNum: Int
    debCrdCurrencySymbol: String
    debCrdDate: String
    debitSpreadInd: Boolean
    earlyPaymentInd: Boolean
    isAbroadTransaction: Boolean
    isImmediateCommentInd: Boolean
    isImmediateHhkInd: Boolean
    isMargarita: Boolean
    isSpreadPaymenstAbroad: Boolean
    merchantAddress: String
    merchantId: String
    merchantName: String
    merchantPhoneNo: String
    numOfPayments: Int
    onGoingTransactionsComment: String
    refundInd: Boolean
    tokenInd: Int
    tokenNumberPart4: String
    transCardPresentInd: Boolean
    transSource: String
    trnAmt: String
    trnCurrencySymbol: String
    trnExacWay: Int
    trnIntId: String
    trnNumaretor: Int
    trnPurchaseDate: String
    trnType: String
    trnTypeCode: String
    walletProviderCode: Int
    walletProviderDesc: String
  }

  # ── Discount ────────────────────────────────────────────────────────────────

  " Input for a Discount Bank account transaction "
  input DiscountTransactionInput {
    accountNumber: String
    balanceAfterOperation: String
    branchTreasuryNumber: String
    businessDayDate: String
    categoryCode: Int
    categoryDescCode: Int
    categoryDescription: String
    channel: String
    channelName: String
    checkNumber: Int
    commissionChannelCode: String
    commissionChannelName: String
    commissionTypeName: String
    eventName: String
    instituteCode: String
    isLastSeen: Boolean
    operationAmount: String
    operationBank: Int
    operationBranch: Int
    operationCode: String
    operationDate: String
    operationDescription: String
    operationDescription2: String
    operationDescription3: String
    operationDescriptionToDisplay: String
    operationDetailsServiceName: String
    operationNumber: Int
    operationOrder: Int
    urn: String
    valueDate: String
  }

  # ── Max ─────────────────────────────────────────────────────────────────────

  " Input for a Max (formerly Leumi Card) credit card transaction "
  input MaxTransactionInput {
    actualPaymentAmount: String
    arn: String
    cardIndex: Int!
    categoryId: Int!
    comments: String!
    dealDataAcq: String
    dealDataAdjustmentAmount: String
    dealDataAdjustmentType: Float
    dealDataAmount: Float
    dealDataAmountIls: Float
    dealDataAmountLeft: Float
    dealDataArn: String
    dealDataAuthorizationNumber: String
    dealDataCardName: String
    dealDataCardToken: String
    dealDataCommissionVat: Float
    dealDataDirectExchange: String
    dealDataExchangeCommissionAmount: String
    dealDataExchangeCommissionMaam: String
    dealDataExchangeCommissionType: String
    dealDataExchangeDirect: String
    dealDataExchangeRate: Float
    dealDataIndexRateBase: String
    dealDataIndexRatePmt: String
    dealDataInterestAmount: Float
    dealDataIsAllowedSpreadWithBenefit: Boolean
    dealDataIssuerCurrency: String
    dealDataIssuerExchangeRate: String
    dealDataOriginalTerm: String
    dealDataPercentMaam: Float
    dealDataPlan: Float
    dealDataPosEntryEmv: Float
    dealDataProcessingDate: String
    dealDataPurchaseAmount: String
    dealDataPurchaseTime: String
    dealDataRefNbr: String
    dealDataShowCancelDebit: Boolean
    dealDataShowSpread: Boolean
    dealDataShowSpreadBenefitButton: Boolean
    dealDataShowSpreadButton: Boolean
    dealDataShowSpreadForLeumi: Boolean
    dealDataTdmCardToken: String
    dealDataTdmTransactionType: Int
    dealDataTransactionType: Int
    dealDataTxnCode: Int
    dealDataUserName: String
    dealDataWithdrawalCommissionAmount: String
    discountKeyAmount: String
    discountKeyRecType: String
    ethocaInd: Boolean!
    fundsTransferComment: String
    fundsTransferReceiverOrTransfer: String
    isRegisterCh: Boolean!
    isSpreadingAutorizationAllowed: Boolean!
    issuerId: Int!
    merchant: String!
    merchantAddress: String
    merchantCommercialName: String
    merchantCoordinates: String
    merchantMaxPhone: Boolean!
    merchantName: String!
    merchantNumber: String!
    merchantPhone: String!
    merchantTaxId: String!
    originalAmount: Float!
    originalCurrency: String!
    paymentCurrency: Int
    paymentDate: String
    planName: String!
    planTypeId: Int!
    promotionAmount: Float
    promotionClub: String
    promotionType: String
    purchaseDate: String!
    receiptPDF: String
    refIndex: Int!
    runtimeReferenceId: String
    runtimeReferenceInternalId: String!
    runtimeReferenceType: Int!
    shortCardNumber: String
    spreadTransactionByCampainInd: Boolean!
    spreadTransactionByCampainNumber: Int
    tableType: Int!
    tag: String
    uid: String!
    upSaleForTransactionResult: String
    userIndex: Int!
  }

  # ── Currency Rates ───────────────────────────────────────────────────────────

  " Input for daily currency exchange rates "
  input CurrencyRateInput {
    exchangeDate: TimelessDate!
    aud: Float
    cad: Float
    eur: Float
    gbp: Float
    jpy: Float
    sek: Float
    usd: Float
  }

  # ── Otsar HaHayal ILS ────────────────────────────────────────────────────────

  " Input for an Otsar HaHayal ILS (NIS) bank account transaction "
  input OtsarHahayalIlsTransactionInput {
    accountNumber: Int!
    accountType: Int!
    branchNumber: Int!
    actionCode: Int!
    bfbSource: String!
    closingBalance: Float!
    correspondentAccount: Int!
    correspondentAccountType: Int!
    correspondentBank: Int!
    correspondentBranch: Int!
    creditAmount: Float!
    customerName: String!
    dateOfBusinessDay: String!
    dateOfRegistration: String!
    debitAmount: Float!
    depositorId: Int!
    description: String!
    drillDownUrl: String!
    drillDownData: String
    firstTransactionOfDay: Boolean!
    lastTransactionOfDay: Boolean!
    name: String!
    openingBalance: Float!
    operationSource: String!
    reference: Int!
    salaryInd: Int!
    transactionSource: String!
    transactionReason: String!
    originReference: String
  }

  # ── Otsar HaHayal Foreign ─────────────────────────────────────────────────────

  " Input for an Otsar HaHayal foreign currency bank account transaction "
  input OtsarHahayalForeignTransactionInput {
    account: Int!
    branch: Int!
    accountType: String!
    currency: String!
    openingBalance: Float!
    balance: Float
    valueDate: String!
    credit: Float!
    debit: Float!
    description: String!
    sp: Int
    reference: String!
    date: String!
    subTransactions: String!
  }

  # ── Payoneer ────────────────────────────────────────────────────────────────

  " Input for a Payoneer account activity item (from the activity details of the item) "
  input PayoneerTransactionInput {
    " Payoneer account holder ID (activityMainData.EntityId) "
    accountId: String!
    " Activity item ID (activityMainData.ActivityItemId) "
    transactionId: String!
    " Activity type code (e.g. 10 = incoming payment, 1 = withdrawal to bank) "
    activityType: Int!
    " Activity item status code (2 = completed) "
    status: Int
    " Activity time; Payoneer reports UTC, and a time without an offset is read as UTC "
    activityDate: String!
    currency: String!
    " Change to the Payoneer balance, fee included "
    amount: Float!
    " Fee Payoneer took, as a non-positive number (0 when none) "
    fee: Float!
    " Balance after the item "
    balance: Float
    " Description as listed in the transactions list "
    description: String!
    " Payer name for payments, target bank account name for withdrawals "
    counterpartyName: String
    " Payment description (remittance info) or the user's withdrawal description "
    paymentDescription: String
    " Payoneer receiving account the payment arrived to "
    receivingAccount: String
    " Withdrawal transfer ID (activityDetails.LoadId) "
    transferId: String
    " Withdrawal target account (IBAN) "
    targetAccount: String
    " Gross payment amount, before the fee "
    grossAmount: Float
    " Amount sent to the bank on a withdrawal, after the fee "
    amountSent: Float
    " The full activity details response, as JSON "
    rawData: String
  }

  # ── Otsar HaHayal Credit Card ─────────────────────────────────────────────────

  " A restatement the user approved: the stored row and the deal that restates it "
  input OtsarHahayalCreditCardRestatementInput {
    storedId: ID!
    transaction: OtsarHahayalCreditCardTransactionInput!
  }

  " Input for an Otsar HaHayal credit card transaction "
  input OtsarHahayalCreditCardTransactionInput {
    " UUID of the card resource (from CreditCardsResponse) "
    resourceId: String!
    " Masked PAN of the card (from CreditCardsResponse) "
    maskedPan: String!
    " Card type code (from CreditCardsResponse) "
    cardType: Int!
    " Deal group key (e.g. localDeals, euroDeals) "
    dealGroup: String!
    " Transaction date "
    date: String!
    " Charge date "
    chargeDate: String!
    " Merchant / transaction name "
    name: String!
    " Original deal amount in deal currency "
    dealAmount: Float!
    " Charged amount in charge currency "
    chargeAmount: Float!
    " Additional notes "
    notes: String!
    " Wallet type code "
    walletType: Int!
    " Currency the charge is made in "
    chargeCurrency: String!
    " Currency of the original deal "
    dealCurrency: String!
    " Counter for deduplicating identical transactions in the same billing period "
    counter: Int!
  }

  # ── Bank Leumi ───────────────────────────────────────────────────────────────

  " Input for a Bank Leumi shekel account transaction "
  input LeumiIlsTransactionInput {
    " Full account number, as set up in the financial accounts "
    accountNumber: String!
    " Transaction date (YYYY-MM-DD) "
    date: String!
    " Value date (YYYY-MM-DD) "
    effectiveDate: String!
    " Signed amount: negative for a debit "
    amount: Float!
    credit: Float!
    debit: Float!
    description: String!
    additionalData: String
    " Account balance after this transaction "
    runningBalance: Float!
    " The bank's reference number, as a string of digits "
    referenceNumber: String!
    checkNumber: String!
    " The bank's ID for the row; not unique on its own "
    fitid: String!
    typeCode: Int!
    additionalActivityType: Int!
    extensionTypeCode: Int!
    segmentationFlag: Int!
    creditCardIndex: Int!
    ifLink: Int!
  }

  " Input for a Bank Leumi foreign-currency account transaction "
  input LeumiForeignTransactionInput {
    " Full number of the foreign-currency account (each currency has its own) "
    accountNumber: String!
    " ISO currency code "
    currency: String!
    " Transaction date (YYYY-MM-DD) "
    date: String!
    description: String!
    reference: String!
    debit: Float!
    credit: Float!
    " Account balance after this transaction "
    balance: Float!
  }

  " Input for a transaction of a credit card issued by Bank Leumi "
  input LeumiCreditCardTransactionInput {
    " Last four digits of the card, as set up in the financial accounts "
    cardLast4: String!
    " Full number of the account the card is attached to "
    relatedAccountNumber: String!
    " The bank's ID for the transaction "
    cardTransactionId: String!
    " Date of the deal (YYYY-MM-DD) "
    dealDate: String!
    " Date the billing cycle is debited (YYYY-MM-DD) "
    debitDate: String!
    merchantName: String!
    dealDescription: String
    " Amount of the deal, in its own currency "
    dealAmount: Float!
    " The bank's code for the deal currency, as sent "
    dealCurrencyCode: String!
    " Amount debited in this cycle; negative for a refund "
    chargeAmount: Float!
    " ISO code of the currency the cycle is debited in "
    chargeCurrency: String!
    transactionType: Int!
    " Which of the cycle's tables the row was listed in "
    tableId: Int!
  }

  # ── Poalim Deposit Tax Events ───────────────────────────────────────────────

  # Field names mirror the bank's own, misspelling included (crditAmount), so the mapping stays
  # mechanical. The response rows carry no account; bank/branch/account are the requested account.
  " A single deposits tax event from Poalim's deposits tax-collection report: interest realized on a deposit event (paid out on withdrawal, or capitalized into the deposit) and the tax charged or credited on it "
  input PoalimDepositTaxEventInput {
    bankNumber: Int!
    branchNumber: Int!
    accountNumber: Int!
    " Serial of the event within its executing date (restarts every day) "
    eventSerialNumber: Int!
    " Executing date, YYYY-MM-DD "
    executingDate: String!
    formattedExecutingDate: String
    " e.g. 'תשלום ריבית ל' (interest capitalized into the deposit), 'משיכה' (interest paid out on withdrawal) or 'פרעון' (interest paid out on redemption) "
    actionTypeDescription: String!
    shortProductName: String
    taxActionTypeDescription: String
    " Taxable amount (gross interest) "
    taxEventAmount: Float!
    debitCurrencyShortedDescription: String
    " Tax charged "
    debitAmount: Float!
    " Tax credited (bank's spelling) "
    crditAmount: Float!
    additionalInformationExistenceSwitch: Int
  }

  # ── Account set-up check ─────────────────────────────────────────────────────

  " A source whose accounts a scraper can check before uploading "
  enum ScraperAccountSource {
    LEUMI
  }

  " The kind of financial account a scraper uploads to "
  enum ScraperAccountType {
    BANK_ACCOUNT
    CREDIT_CARD
  }

  " Why an upload would be refused for an account (ACCOUNT_NOT_SET_UP) "
  enum ScraperAccountSetUpReason {
    " Not in Accounter for this business "
    NOT_SET_UP
    " In Accounter, but without bank details "
    NO_BANK_DETAILS
    " In Accounter, under another bank or branch "
    BANK_BRANCH_MISMATCH
  }

  " An account or card a scraper found, as its upload would name it "
  input ScraperAccountInput {
    " The number exactly as the upload sends it "
    accountNumber: String!
    accountType: ScraperAccountType!
  }

  " The bank details an account is set up with in Accounter "
  type ScraperAccountBankDetails {
    bankNumber: Int!
    branchNumber: Int!
  }

  " An account or card an upload would be refused for, and why "
  type ScraperMissingAccount {
    accountNumber: String!
    accountType: ScraperAccountType!
    reason: ScraperAccountSetUpReason!
    " For BANK_BRANCH_MISMATCH: the bank details it is set up with "
    setUpAs: [ScraperAccountBankDetails!]
  }

  " Which of the given accounts the API key's business would be refused for on upload "
  type ScraperAccountsSetUp {
    " The business the API key uploads for "
    businessId: UUID!
    " The accounts an upload would be refused for (ACCOUNT_NOT_SET_UP), in input order "
    missing: [ScraperMissingAccount!]!
  }

  extend type Query {
    " Checks, without uploading, which accounts an upload from the source would be refused for "
    scraperAccountsSetUp(
      source: ScraperAccountSource!
      accounts: [ScraperAccountInput!]!
    ): ScraperAccountsSetUp! @requiresAuth @requiresRole(role: "scraper")

    " The securities the scraper should fetch market prices for, each with the day to fetch from: every security the business ever traded or held at Bank Hapoalim "
    poalimSecurityPriceTargets: [PoalimSecurityPriceTarget!]!
      @requiresAuth
      @requiresRole(role: "scraper")
  }

  # ── Mutations ────────────────────────────────────────────────────────────────

  extend type Mutation {
    " Hide a bank value-date restatement from its charge, once reviewed. Returns false when it was already dismissed or does not exist "
    dismissBankValueDateRestatement(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Store the shekel account transactions of Bank Hapoalim. Rows already stored are skipped "
    uploadPoalimIlsTransactions(transactions: [PoalimIlsTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the foreign currency account transactions of Bank Hapoalim. Rows already stored are skipped "
    uploadPoalimForeignTransactions(
      transactions: [PoalimForeignTransactionInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Store the SWIFT transfers of Bank Hapoalim. Rows already stored are skipped "
    uploadPoalimSwiftTransactions(swifts: [PoalimSwiftTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Upserts outgoing foreign transfer orders and links them to the transactions of their account statement rows "
    uploadPoalimForeignTransferOrders(
      orders: [PoalimForeignTransferOrderInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Upserts the saved beneficiaries of foreign transfers; never changes which business a beneficiary is "
    uploadPoalimForeignTransferBeneficiaries(
      beneficiaries: [PoalimForeignTransferBeneficiaryInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Store the securities held at Bank Hapoalim. Rows already stored are skipped "
    uploadPoalimSecurities(securities: [PoalimSecurityInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the securities transactions of Bank Hapoalim. A row already stored is updated with the fields the bank restated "
    uploadPoalimSecuritiesTransactions(
      transactions: [PoalimSecurityTransactionInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Stores market prices of securities by date. A history close overwrites a last known price for the same date, never the other way round. A history close that differs from the stored one is never written: it is reported in pendingRestatements for the user to decide "
    uploadPoalimSecurityPrices(
      prices: [PoalimSecurityPriceInput!]!
    ): PoalimSecurityPriceUploadResult! @requiresRole(role: "scraper")

    " Applies restatements the user approved from an upload's pendingRestatements: deletes each security's stored history closes up to the last given date and writes the given ones, keeps its later history closes (stored while the history was being fetched) and its last known prices where no new history close has their date, and closes its open restatements up to the one the apply is based on "
    applyPoalimSecurityPriceRestatements(
      restatements: [PoalimSecurityPriceRestatementInput!]!
    ): PoalimSecurityPricesApplyResult! @requiresRole(role: "scraper")

    " Store the tax events of deposits at Bank Hapoalim. An event already stored is updated "
    uploadPoalimDepositTaxEvents(events: [PoalimDepositTaxEventInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the credit card transactions of Isracard. Rows already stored are skipped "
    uploadIsracardTransactions(transactions: [IsracardTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the credit card transactions of American Express. Rows already stored are skipped "
    uploadAmexTransactions(transactions: [AmexTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the credit card transactions of Cal. Rows already stored are skipped "
    uploadCalTransactions(transactions: [CalTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the account transactions of Discount Bank. Rows already stored are skipped "
    uploadDiscountTransactions(transactions: [DiscountTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the credit card transactions of Max. Rows already stored are skipped "
    uploadMaxTransactions(transactions: [MaxTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store daily exchange rates. Dates already stored are skipped "
    uploadCurrencyRates(rates: [CurrencyRateInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")
      @deprecated(
        reason: "The server syncs Bank of Israel exchange rates itself (syncExchangeRates and a daily job). Kept for the legacy scraper rollback path."
      )

    " Store the shekel account transactions of Bank Otsar Hahayal. Rows already stored are skipped "
    uploadOtsarHahayalIlsTransactions(
      transactions: [OtsarHahayalIlsTransactionInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Store the foreign currency account transactions of Bank Otsar Hahayal. Rows already stored are skipped "
    uploadOtsarHahayalForeignTransactions(
      transactions: [OtsarHahayalForeignTransactionInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Store the credit card transactions of Bank Otsar Hahayal. Rows already stored are skipped; ones the bank restated wait in pendingRestatements "
    uploadOtsarHahayalCreditCardTransactions(
      transactions: [OtsarHahayalCreditCardTransactionInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Applies restatements the user approved from an upload's pendingRestatements "
    applyOtsarHahayalCreditCardRestatements(
      restatements: [OtsarHahayalCreditCardRestatementInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Store the shekel account transactions of Bank Leumi. Rows already stored are skipped "
    uploadLeumiIlsTransactions(transactions: [LeumiIlsTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")

    " Store the foreign currency account transactions of Bank Leumi. Rows already stored are skipped "
    uploadLeumiForeignTransactions(
      transactions: [LeumiForeignTransactionInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Store the credit card transactions of Bank Leumi. Rows already stored are skipped "
    uploadLeumiCreditCardTransactions(
      transactions: [LeumiCreditCardTransactionInput!]!
    ): ScraperUploadResult! @requiresRole(role: "scraper")

    " Store the account transactions of Payoneer. Rows already stored are skipped "
    uploadPayoneerTransactions(transactions: [PayoneerTransactionInput!]!): ScraperUploadResult!
      @requiresRole(role: "scraper")
  }
`;
