import { GraphQLError } from 'graphql';
import {
  AmexTransactionInput,
  CalTransactionInput,
  CurrencyRateInput,
  DiscountTransactionInput,
  IsracardTransactionInput,
  MaxTransactionInput,
  PoalimDepositTaxEventDetailInput,
  PoalimDepositTaxEventInput,
  PoalimForeignTransactionInput,
  PoalimForeignTransferBeneficiaryInput,
  PoalimForeignTransferOrderInput,
  PoalimIlsTransactionInput,
  PoalimSecurityInput,
  PoalimSecurityTransactionInput,
  PoalimSwiftTransactionInput,
} from '../../../__generated__/types.js';
import { TIMELESS_DATE_REGEX } from '../../../shared/constants.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  IUploadAmexTransactionsParams,
  IUploadCalTransactionsParams,
  IUploadCurrencyRatesParams,
  IUploadDiscountTransactionsParams,
  IUploadIsracardTransactionsParams,
  IUploadMaxTransactionsParams,
  IUploadPoalimDepositTaxEventsParams,
  IUploadPoalimForeignTransactionsParams,
  IUploadPoalimIlsTransactionsParams,
  IUploadPoalimSecuritiesParams,
  IUploadPoalimSecuritiesTransactionsParams,
  IUploadPoalimSwiftTransactionsParams,
  IUpsertPoalimForeignTransferBeneficiariesParams,
  IUpsertPoalimForeignTransferOrdersParams,
} from '../types.js';
import { toCalendarDate, toOptionalCalendarDate } from './utils.helper.js';

export function convertBooleanToBit<T extends boolean>(
  value: boolean | null | undefined,
  optional: T,
): 1 | 0 | (T extends false ? never : null) {
  if (value === null || value === undefined) {
    return optional ? (null as T extends false ? never : null) : 0;
  }
  return value ? 1 : 0;
}

export function validatePoalimIlsTransactions(
  transactions: readonly PoalimIlsTransactionInput[],
): IUploadPoalimIlsTransactionsParams['transactions'] {
  return transactions.map(t => ({
    eventDate: toCalendarDate(t.eventDate),
    formattedEventDate: t.formattedEventDate,
    serialNumber: t.serialNumber,
    activityTypeCode: t.activityTypeCode,
    activityDescription: t.activityDescription,
    textCode: t.textCode,
    referenceNumber: t.referenceNumber,
    referenceCatenatedNumber: t.referenceCatenatedNumber,
    valueDate: toCalendarDate(t.valueDate),
    formattedValueDate: t.formattedValueDate,
    eventAmount: t.eventAmount,
    eventActivityTypeCode: t.eventActivityTypeCode,
    currentBalance: t.currentBalance,
    internalLinkCode: t.internalLinkCode,
    originalEventCreateDate: t.originalEventCreateDate,
    formattedOriginalEventCreateDate: t.formattedOriginalEventCreateDate,
    transactionType: t.transactionType,
    dataGroupCode: t.dataGroupCode,
    beneficiaryDetailsData: t.beneficiaryDetailsData,
    expandedEventDate: t.expandedEventDate,
    executingBranchNumber: t.executingBranchNumber,
    eventId: t.eventId,
    details: t.details,
    pfmDetails: t.pfmDetails,
    differentDateIndication: t.differentDateIndication,
    rejectedDataEventPertainingIndication: t.rejectedDataEventPertainingIndication,
    tableNumber: t.tableNumber,
    recordNumber: t.recordNumber,
    contraBankNumber: t.contraBankNumber,
    contraBranchNumber: t.contraBranchNumber,
    contraAccountNumber: t.contraAccountNumber,
    contraAccountTypeCode: t.contraAccountTypeCode,
    marketingOfferContext: (t.marketingOfferContext ? '1' : '0') as unknown as boolean,
    commentExistenceSwitch: (t.commentExistenceSwitch ? '1' : '0') as unknown as boolean,
    englishActionDesc: t.englishActionDesc,
    fieldDescDisplaySwitch: (t.fieldDescDisplaySwitch ? '1' : '0') as unknown as boolean,
    urlAddressNiar: t.urlAddressNiar,
    offerActivityContext: t.offerActivityContext,
    comment: t.comment,
    beneficiaryDetailsDataPartyName: t.beneficiaryDetailsDataPartyName,
    beneficiaryDetailsDataMessageHeadline: t.beneficiaryDetailsDataMessageHeadline,
    beneficiaryDetailsDataPartyHeadline: t.beneficiaryDetailsDataPartyHeadline,
    beneficiaryDetailsDataMessageDetail: t.beneficiaryDetailsDataMessageDetail,
    beneficiaryDetailsDataTableNumber: t.beneficiaryDetailsDataTableNumber,
    beneficiaryDetailsDataRecordNumber: t.beneficiaryDetailsDataRecordNumber,
    activityDescriptionIncludeValueDate: t.activityDescriptionIncludeValueDate,
    bankNumber: t.bankNumber,
    branchNumber: t.branchNumber,
    accountNumber: t.accountNumber,
  }));
}

export function validatePoalimForeignTransactions(
  transactions: readonly PoalimForeignTransactionInput[],
): IUploadPoalimForeignTransactionsParams['transactions'] {
  return transactions.map(t => ({
    metadataAttributesOriginalEventKey: t.metadataAttributesOriginalEventKey,
    metadataAttributesContraBranchNumber: t.metadataAttributesContraBranchNumber,
    metadataAttributesContraAccountNumber: t.metadataAttributesContraAccountNumber,
    metadataAttributesContraBankNumber: t.metadataAttributesContraBankNumber,
    metadataAttributesContraAccountFieldNameLable: t.metadataAttributesContraAccountFieldNameLable,
    metadataAttributesDataGroupCode: t.metadataAttributesDataGroupCode,
    metadataAttributesCurrencyRate: t.metadataAttributesCurrencyRate,
    metadataAttributesContraCurrencyCode: t.metadataAttributesContraCurrencyCode,
    metadataAttributesRateFixingCode: t.metadataAttributesRateFixingCode,
    executingDate: toCalendarDate(t.executingDate),
    formattedExecutingDate: t.formattedExecutingDate,
    valueDate: toCalendarDate(t.valueDate),
    formattedValueDate: t.formattedValueDate,
    originalSystemId: t.originalSystemId,
    activityDescription: t.activityDescription,
    eventAmount: t.eventAmount,
    currency: t.currency,
    currentBalance: t.currentBalance,
    referenceCatenatedNumber: t.referenceCatenatedNumber,
    referenceNumber: Number(t.referenceNumber),
    currencyRate: t.currencyRate,
    eventDetails: t.eventDetails,
    rateFixingCode: t.rateFixingCode,
    contraCurrencyCode: t.contraCurrencyCode,
    eventActivityTypeCode: t.eventActivityTypeCode,
    transactionType: t.transactionType,
    rateFixingShortDescription: t.rateFixingShortDescription,
    currencyLongDescription: t.currencyLongDescription,
    activityTypeCode: t.activityTypeCode,
    eventNumber: t.eventNumber,
    validityDate: toCalendarDate(t.validityDate),
    comments: t.comments,
    commentExistenceSwitch: (t.commentExistenceSwitch ? '1' : '0') as unknown as boolean,
    accountName: t.accountName,
    contraBankNumber: t.contraBankNumber,
    contraBranchNumber: t.contraBranchNumber,
    contraAccountNumber: t.contraAccountNumber,
    originalEventKey: (t.originalEventKey ? '1' : '0') as unknown as boolean,
    contraAccountFieldNameLable: t.contraAccountFieldNameLable,
    dataGroupCode: (t.dataGroupCode ? '1' : '0') as unknown as boolean,
    rateFixingDescription: t.rateFixingDescription,
    urlAddressNiar: t.urlAddressNiar,
    currencySwiftCode: t.currencySwiftCode,
    urlAddress: t.urlAddress,
    bankNumber: t.bankNumber,
    branchNumber: t.branchNumber,
    accountNumber: t.accountNumber,
  }));
}

export function validatePoalimSwiftTransactions(
  transactions: readonly PoalimSwiftTransactionInput[],
): IUploadPoalimSwiftTransactionsParams['transactions'] {
  return transactions.map(t => ({
    accountNumber: t.accountNumber,
    branchNumber: t.branchNumber,
    bankNumber: t.bankNumber,
    startDate: t.startDate,
    formattedStartDate: t.formattedStartDate,
    swiftStatusCode: t.swiftStatusCode,
    swiftStatusDesc: t.swiftStatusDesc,
    amount: t.amount?.toString(),
    currencyCodeCatenatedKey: t.currencyCodeCatenatedKey,
    currencyLongDescription: t.currencyLongDescription,
    chargePartyName: t.chargePartyName,
    referenceNumber: t.referenceNumber,
    transferCatenatedId: t.transferCatenatedId,
    dataOriginCode: t.dataOriginCode,
    documentTypeCode: t.documentTypeCode,
    swiftIsnSerialNumber: t.swiftIsnSerialNumber,
    swiftBankCode: t.swiftBankCode,
    orderCustomerName: t.orderCustomerName,
    beneficiaryEnglishStreetName: t.beneficiaryEnglishStreetName,
    beneficiaryEnglishCityName: t.beneficiaryEnglishCityName,
    beneficiaryEnglishCountryName: t.beneficiaryEnglishCountryName,
    swiftSendersReference20: t.swiftSendersReference20,
    swiftBankOperationCode23B: t.swiftBankOperationCode23B,
    swiftInstructionCode23E: t.swiftInstructionCode23E,
    swiftValueDateCurrencyAmount32A: t.swiftValueDateCurrencyAmount32A,
    swiftCurrencyInstructedAmount33B: t.swiftCurrencyInstructedAmount33B,
    swiftExchangeRate36: t.swiftExchangeRate36,
    swiftOrderingCustomer50K: t.swiftOrderingCustomer50K,
    swiftOrderingInstitution52A: t.swiftOrderingInstitution52A,
    swiftOrderingInstitution52D: t.swiftOrderingInstitution52D,
    swiftSendersCorrespondent53A: t.swiftSendersCorrespondent53A,
    swiftReceiversCorrespondent54A: t.swiftReceiversCorrespondent54A,
    swiftAccountWithInstitution57: t.swiftAccountWithInstitution57,
    swiftBeneficiaryCustomer59: t.swiftBeneficiaryCustomer59,
    swiftRemittanceInformation70: t.swiftRemittanceInformation70,
    swiftDetailsOfCharges71A: t.swiftDetailsOfCharges71A,
    swiftSendersCharges71F: t.swiftSendersCharges71F,
    swiftSendersToReceiverInformation72: t.swiftSendersToReceiverInformation72,
    swiftRegulatoryReporting77B: t.swiftRegulatoryReporting77B,
  }));
}

/** ownerId is not derivable from the input — the provider stamps it from the auth context. */
export function validatePoalimSecurities(
  securities: readonly PoalimSecurityInput[],
): Omit<IUploadPoalimSecuritiesParams['securities'][number], 'ownerId'>[] {
  return securities.map(s => ({
    bankNumber: s.bankNumber,
    branchNumber: s.branchNumber,
    accountNumber: s.accountNumber,
    asOfDate: s.asOfDate,
    securityKey: s.securityKey,
    engName: s.engName,
    hebName: s.hebName,
    itemType: s.itemType,
    isEtf: s.isEtf,
    isForeign: s.isForeign,
    currencyCode: s.currencyCode,
    exchange: s.exchange,
    equityType: s.equityType,
    allowedOrderDirection: s.allowedOrderDirection,
    equitySubType: s.equitySubType,
    engSymbol: s.engSymbol,
    hebSymbol: s.hebSymbol,
    symbol: s.symbol,
    expirationDate: s.expirationDate,
    stockType: s.stockType,
    creationEquityNum: s.creationEquityNum,
    contractType: s.contractType,
  }));
}

/** ownerId is not derivable from the input — the provider stamps it from the auth context. */
export function validatePoalimSecuritiesTransactions(
  transactions: readonly PoalimSecurityTransactionInput[],
): Omit<
  IUploadPoalimSecuritiesTransactionsParams['transactions'][number],
  'ownerId' | 'occurrence'
>[] {
  return transactions.map(t => ({
    bankNumber: t.bankNumber,
    branchNumber: t.branchNumber,
    accountNumber: t.accountNumber,
    security: t.security,
    tradeDate: toCalendarDate(t.tradeDate),
    valueDate: toOptionalCalendarDate(t.valueDate),
    settlementDate: toOptionalCalendarDate(t.settlementDate),
    tradeType: t.tradeType,
    transactionType: t.transactionType,
    nv: t.nv,
    tradePrice: t.tradePrice,
    netValueTradeCurrency: t.netValueTradeCurrency,
    paymentType: t.paymentType,
    paymentDate: toOptionalCalendarDate(t.paymentDate),
    exDate: toOptionalCalendarDate(t.exDate),
    cancelDate: toOptionalCalendarDate(t.cancelDate),
    isin: t.isin,
    symbol: t.symbol,
    symbolOsi: t.symbolOsi,
    engName: t.engName,
    hebName: t.hebName,
    engNameFull: t.engNameFull,
    hebNameFull: t.hebNameFull,
    securityGroup: t.securityGroup,
    securitySubGroup: t.securitySubGroup,
    issueCurrency: t.issueCurrency,
    issuerCountry: t.issuerCountry,
    issuerCountryCode: t.issuerCountryCode,
    issuerExchange: t.issuerExchange,
    exchangeCountry: t.exchangeCountry,
    isTradable: t.isTradable,
    isUsEquity: t.isUsEquity,
    isJumbo: t.isJumbo,
    impliedAssetMult: t.impliedAssetMult,
    expiryDate: t.expiryDate,
    tradeCurrency: t.tradeCurrency,
    settlementCurrency: t.settlementCurrency,
    commissionsCurrency: t.commissionsCurrency,
    paymentCurrency: t.paymentCurrency,
    tradeGrossValueTradeCurrency: t.tradeGrossValueTradeCurrency,
    tradeGrossValueNis: t.tradeGrossValueNis,
    netValueNis: t.netValueNis,
    netValueSettlementCurrency: t.netValueSettlementCurrency,
    settlementPrice: t.settlementPrice,
    tradeCommissionPercent: t.tradeCommissionPercent,
    tradeCommissionValueNis: t.tradeCommissionValueNis,
    tradeCommissionValueTradeCurrency: t.tradeCommissionValueTradeCurrency,
    agentCommissionValueTradeCurrency: t.agentCommissionValueTradeCurrency,
    managementFeesPercent: t.managementFeesPercent,
    managementFeesValueNis: t.managementFeesValueNis,
    managementFeesValueTradeCurrency: t.managementFeesValueTradeCurrency,
    israeTaxValue: t.israeTaxValue,
    israelTaxPercent: t.israelTaxPercent,
    israelTaxValueByPaymentsSettlementCurrency: t.israelTaxValueByPaymentsSettlementCurrency,
    foreignTaxPercent: t.foreignTaxPercent,
    foreignTaxValueSettlementCurrency: t.foreignTaxValueSettlementCurrency,
    capitalTaxPercent: t.capitalTaxPercent,
    capitalTaxValueSettlementCurrency: t.capitalTaxValueSettlementCurrency,
    postDeductionTaxValueNis: t.postDeductionTaxValueNis,
    previousActionsDeductions: t.previousActionsDeductions,
    postActionDeductionBalance: t.postActionDeductionBalance,
    nominalProfitLossNis: t.nominalProfitLossNis,
    nominalProfitLossLinkage: t.nominalProfitLossLinkage,
    realProfitLossNis: t.realProfitLossNis,
    accumulatedInterest: t.accumulatedInterest,
    fundPlusAccumulatedInerestValue: t.fundPlusAccumulatedInerestValue,
    peymentPecentage: t.peymentPecentage,
    paymentLinkingValue: t.paymentLinkingValue,
    exDateBalance: t.exDateBalance,
    issueCurrencyToTradeCurrencyRate: t.issueCurrencyToTradeCurrencyRate,
    tradeCurrnecyRate: t.tradeCurrnecyRate,
    personalCurrencyRate: t.personalCurrencyRate,
    paymentName: t.paymentName,
    orderOrigin: t.orderOrigin,
    orderType: t.orderType,
    orderSubject: t.orderSubject,
    orderedNv: t.orderedNv,
    executedNv: t.executedNv,
    orderedValue: t.orderedValue,
    executionDate: toOptionalCalendarDate(t.executionDate),
    lastTranactionDate: toOptionalCalendarDate(t.lastTranactionDate),
    isCancelTransaction: t.isCancelTransaction,
    executingBranch: t.executingBranch,
    financialAccountBranch: t.financialAccountBranch,
    financialAccountNumber: t.financialAccountNumber,
    accountName: t.accountName,
  }));
}

/**
 * ownerId is not derivable from the input — the provider stamps it from the auth context.
 * Rejects rows the table could not hold meaningfully: an executing date that is not exactly a
 * real `YYYY-MM-DD` calendar date (checked on the whole string, so trailing garbage or an
 * impossible day such as 2025-02-30 is refused here rather than truncated or left to Postgres),
 * a non-finite amount (the ledger sums these, so NaN/Infinity must never land), or a blank
 * action type.
 */
export function validatePoalimDepositTaxEvents(
  events: readonly PoalimDepositTaxEventInput[],
): Omit<IUploadPoalimDepositTaxEventsParams['events'][number], 'ownerId'>[] {
  return events.map((e, index) => {
    const where = `deposit tax event #${index} (account ${e.branchNumber}-${e.accountNumber}, ${e.executingDate}, serial ${e.eventSerialNumber})`;
    if (!TIMELESS_DATE_REGEX.test(e.executingDate)) {
      throw new GraphQLError(`Invalid executingDate on ${where}`);
    }
    const executingDate = e.executingDate as TimelessDateString;
    for (const [field, value] of [
      ['taxEventAmount', e.taxEventAmount],
      ['debitAmount', e.debitAmount],
      ['crditAmount', e.crditAmount],
    ] as const) {
      if (!Number.isFinite(value)) {
        throw new GraphQLError(`Invalid ${field} on ${where}`);
      }
    }
    if (!e.actionTypeDescription?.trim()) {
      throw new GraphQLError(`Missing actionTypeDescription on ${where}`);
    }
    return {
      bankNumber: e.bankNumber,
      branchNumber: e.branchNumber,
      accountNumber: e.accountNumber,
      eventSerialNumber: e.eventSerialNumber,
      executingDate,
      formattedExecutingDate: e.formattedExecutingDate ?? null,
      actionTypeDescription: e.actionTypeDescription,
      shortProductName: e.shortProductName ?? null,
      taxActionTypeDescription: e.taxActionTypeDescription ?? null,
      taxEventAmount: e.taxEventAmount,
      debitCurrencyShortedDescription: e.debitCurrencyShortedDescription ?? null,
      debitAmount: e.debitAmount,
      crditAmount: e.crditAmount,
      additionalInformationExistenceSwitch: e.additionalInformationExistenceSwitch ?? null,
      ...validatePoalimDepositTaxEventDetail(e.detail ?? null, where),
    };
  });
}

/**
 * The detail columns of a deposits tax event, all null when the upload carries no detail (the
 * upsert then keeps the stored one). A detail is refused, like its row, on a value the table could
 * not hold meaningfully: a date that is not a real `YYYY-MM-DD`, a reference that is not digits, a
 * blank product id, or a non-finite amount.
 */
function validatePoalimDepositTaxEventDetail(
  d: PoalimDepositTaxEventDetailInput | null,
  where: string,
) {
  if (!d) {
    return {
      referenceNumber: null,
      valueDate: null,
      formattedValueDate: null,
      productId: null,
      fullProductName: null,
      exemptionTypeDescription: null,
      payingBankNumber: null,
      payingBranchNumber: null,
      payingAccountNumber: null,
      taxCalculationMethodDescription: null,
      currencyShortedDescription: null,
      eventAmount: null,
      exchangeRate: null,
      collectionMethodDescription: null,
      fieldBlockTypeCode: null,
      actionEventDate: null,
      actionTaxEventAmount: null,
      actionNisTaxEventAmount: null,
      actionEventsTaxPercent: null,
      actionCollectedTaxAmount: null,
      actionNisPaidTaxAmount: null,
    };
  }
  const detailWhere = `detail of ${where}`;
  if (!/^\d+$/.test(d.referenceNumber)) {
    throw new GraphQLError(`Invalid referenceNumber on ${detailWhere}`);
  }
  if (!TIMELESS_DATE_REGEX.test(d.valueDate)) {
    throw new GraphQLError(`Invalid valueDate on ${detailWhere}`);
  }
  if (d.eventActionDate != null && !TIMELESS_DATE_REGEX.test(d.eventActionDate)) {
    throw new GraphQLError(`Invalid eventActionDate on ${detailWhere}`);
  }
  if (!d.productId.trim()) {
    throw new GraphQLError(`Missing productId on ${detailWhere}`);
  }
  for (const [field, value] of [
    ['eventAmount', d.eventAmount],
    ['exchangeRate', d.exchangeRate],
    ['eventActionTaxEventAmount', d.eventActionTaxEventAmount],
    ['eventActionNisTaxEventAmount', d.eventActionNisTaxEventAmount],
    ['eventActionEventsTaxPercent', d.eventActionEventsTaxPercent],
    ['eventActionCollectedTaxAmount', d.eventActionCollectedTaxAmount],
    ['eventActionNisPaidTaxAmount', d.eventActionNisPaidTaxAmount],
  ] as const) {
    if (value != null && !Number.isFinite(value)) {
      throw new GraphQLError(`Invalid ${field} on ${detailWhere}`);
    }
  }
  return {
    referenceNumber: d.referenceNumber,
    valueDate: d.valueDate as TimelessDateString,
    formattedValueDate: d.formattedValueDate ?? null,
    productId: d.productId,
    fullProductName: d.fullProductName ?? null,
    exemptionTypeDescription: d.exemptionTypeDescription ?? null,
    payingBankNumber: d.payingBankNumber ?? null,
    payingBranchNumber: d.payingBranchNumber ?? null,
    payingAccountNumber: d.payingAccountNumber ?? null,
    taxCalculationMethodDescription: d.taxCalculationMethodDescription ?? null,
    currencyShortedDescription: d.currencyShortedDescription ?? null,
    eventAmount: d.eventAmount,
    exchangeRate: d.exchangeRate,
    collectionMethodDescription: d.collectionMethodDescription ?? null,
    fieldBlockTypeCode: d.fieldBlockTypeCode ?? null,
    actionEventDate: (d.eventActionDate ?? null) as TimelessDateString | null,
    actionTaxEventAmount: d.eventActionTaxEventAmount ?? null,
    actionNisTaxEventAmount: d.eventActionNisTaxEventAmount ?? null,
    actionEventsTaxPercent: d.eventActionEventsTaxPercent ?? null,
    actionCollectedTaxAmount: d.eventActionCollectedTaxAmount ?? null,
    actionNisPaidTaxAmount: d.eventActionNisPaidTaxAmount ?? null,
  };
}

export function validateCalTransactions(
  transactions: readonly CalTransactionInput[],
): IUploadCalTransactionsParams['transactions'] {
  return transactions.map(t => ({
    card: t.card,
    trnIntId: t.trnIntId,
    trnNumaretor: t.trnNumaretor,
    merchantName: t.merchantName,
    trnPurchaseDate: t.trnPurchaseDate,
    trnAmt: t.trnAmt,
    trnCurrencySymbol: t.trnCurrencySymbol,
    trnType: t.trnType,
    trnTypeCode: t.trnTypeCode,
    debCrdDate: t.debCrdDate,
    amtBeforeConvAndIndex: t.amtBeforeConvAndIndex,
    debCrdCurrencySymbol: t.debCrdCurrencySymbol,
    merchantAddress: t.merchantAddress,
    merchantPhoneNo: t.merchantPhoneNo,
    branchCodeDesc: t.branchCodeDesc,
    transCardPresentInd: t.transCardPresentInd,
    curPaymentNum: t.curPaymentNum,
    numOfPayments: t.numOfPayments,
    tokenInd: t.tokenInd,
    walletProviderCode: t.walletProviderCode,
    walletProviderDesc: t.walletProviderDesc,
    tokenNumberPart4: t.tokenNumberPart4,
    cashAccountTrnAmt: t.cashAccountTrnAmt,
    chargeExternalToCardComment: t.chargeExternalToCardComment,
    refundInd: t.refundInd,
    isImmediateCommentInd: t.isImmediateCommentInd,
    isImmediateHhkInd: t.isImmediateHhkInd,
    isMargarita: t.isMargarita,
    isSpreadPaymenstAbroad: t.isSpreadPaymenstAbroad,
    trnExacWay: t.trnExacWay,
    debitSpreadInd: t.debitSpreadInd,
    onGoingTransactionsComment: t.onGoingTransactionsComment,
    earlyPaymentInd: t.earlyPaymentInd,
    merchantId: t.merchantId,
    crdExtIdNumTypeCode: t.crdExtIdNumTypeCode,
    transSource: t.transSource,
    isAbroadTransaction: t.isAbroadTransaction,
  }));
}

export function validateDiscountTransactions(
  transactions: readonly DiscountTransactionInput[],
): IUploadDiscountTransactionsParams['transactions'] {
  return transactions.map(t => ({
    operationDate: t.operationDate,
    valueDate: t.valueDate,
    operationCode: t.operationCode,
    operationDescription: t.operationDescription,
    operationDescription2: t.operationDescription2,
    operationDescription3: t.operationDescription3,
    operationBranch: t.operationBranch,
    operationBank: t.operationBank,
    accountNumber: t.accountNumber,
    channel: t.channel,
    channelName: t.channelName,
    checkNumber: t.checkNumber,
    instituteCode: t.instituteCode,
    operationAmount: t.operationAmount,
    balanceAfterOperation: t.balanceAfterOperation,
    operationNumber: t.operationNumber,
    branchTreasuryNumber: t.branchTreasuryNumber,
    urn: t.urn,
    operationDetailsServiceName: t.operationDetailsServiceName,
    commissionChannelCode: t.commissionChannelCode,
    commissionChannelName: t.commissionChannelName,
    commissionTypeName: t.commissionTypeName,
    businessDayDate: t.businessDayDate,
    eventName: t.eventName,
    categoryCode: t.categoryCode,
    categoryDescCode: t.categoryDescCode,
    categoryDescription: t.categoryDescription,
    operationDescriptionToDisplay: t.operationDescriptionToDisplay,
    operationOrder: t.operationOrder,
    isLastSeen: t.isLastSeen,
  }));
}

export function validateMaxTransactions(
  transactions: readonly MaxTransactionInput[],
): IUploadMaxTransactionsParams['transactions'] {
  return transactions.map(t => ({
    actualPaymentAmount: t.actualPaymentAmount,
    arn: t.arn,
    cardIndex: t.cardIndex,
    categoryId: t.categoryId,
    comments: t.comments,
    dealDataAcq: t.dealDataAcq,
    dealDataAdjustmentAmount: t.dealDataAdjustmentAmount,
    dealDataAdjustmentType: t.dealDataAdjustmentType,
    dealDataAmount: t.dealDataAmount,
    dealDataAmountIls: t.dealDataAmountIls,
    dealDataAmountLeft: t.dealDataAmountLeft,
    dealDataArn: t.dealDataArn,
    dealDataAuthorizationNumber: t.dealDataAuthorizationNumber,
    dealDataCardName: t.dealDataCardName,
    dealDataCardToken: t.dealDataCardToken,
    dealDataCommissionVat: t.dealDataCommissionVat,
    dealDataDirectExchange: t.dealDataDirectExchange,
    dealDataExchangeCommissionAmount: t.dealDataExchangeCommissionAmount,
    dealDataExchangeCommissionMaam: t.dealDataExchangeCommissionMaam,
    dealDataExchangeCommissionType: t.dealDataExchangeCommissionType,
    dealDataExchangeDirect: t.dealDataExchangeDirect,
    dealDataExchangeRate: t.dealDataExchangeRate,
    dealDataIndexRateBase: t.dealDataIndexRateBase,
    dealDataIndexRatePmt: t.dealDataIndexRatePmt,
    dealDataInterestAmount: t.dealDataInterestAmount,
    dealDataIsAllowedSpreadWithBenefit: convertBooleanToBit(
      t.dealDataIsAllowedSpreadWithBenefit,
      false,
    ) as unknown as boolean,
    dealDataIssuerCurrency: t.dealDataIssuerCurrency,
    dealDataIssuerExchangeRate: t.dealDataIssuerExchangeRate,
    dealDataOriginalTerm: t.dealDataOriginalTerm,
    dealDataPercentMaam: t.dealDataPercentMaam,
    dealDataPlan: t.dealDataPlan,
    dealDataPosEntryEmv: t.dealDataPosEntryEmv,
    dealDataProcessingDate: toOptionalCalendarDate(t.dealDataProcessingDate),
    dealDataPurchaseAmount: t.dealDataPurchaseAmount,
    dealDataPurchaseTime: t.dealDataPurchaseTime,
    dealDataRefNbr: t.dealDataRefNbr,
    dealDataShowCancelDebit: convertBooleanToBit(
      t.dealDataShowCancelDebit,
      false,
    ) as unknown as boolean,
    dealDataShowSpread: convertBooleanToBit(t.dealDataShowSpread, false) as unknown as boolean,
    dealDataShowSpreadBenefitButton: convertBooleanToBit(
      t.dealDataShowSpreadBenefitButton,
      false,
    ) as unknown as boolean,
    dealDataShowSpreadButton: convertBooleanToBit(
      t.dealDataShowSpreadButton,
      false,
    ) as unknown as boolean,
    dealDataShowSpreadForLeumi: convertBooleanToBit(
      t.dealDataShowSpreadForLeumi,
      false,
    ) as unknown as boolean,
    dealDataTdmCardToken: t.dealDataTdmCardToken,
    dealDataTdmTransactionType: t.dealDataTdmTransactionType,
    dealDataTransactionType: t.dealDataTransactionType,
    dealDataTxnCode: t.dealDataTxnCode,
    dealDataUserName: t.dealDataUserName,
    dealDataWithdrawalCommissionAmount: t.dealDataWithdrawalCommissionAmount,
    discountKeyAmount: t.discountKeyAmount,
    discountKeyRecType: t.discountKeyRecType,
    ethocaInd: convertBooleanToBit(t.ethocaInd, false) as unknown as boolean,
    fundsTransferComment: t.fundsTransferComment,
    fundsTransferReceiverOrTransfer: t.fundsTransferReceiverOrTransfer,
    isRegisterCh: convertBooleanToBit(t.isRegisterCh, false) as unknown as boolean,
    isSpreadingAutorizationAllowed: convertBooleanToBit(
      t.isSpreadingAutorizationAllowed,
      false,
    ) as unknown as boolean,
    issuerId: t.issuerId,
    merchantAddress: t.merchantAddress,
    merchantCoordinates: t.merchantCoordinates,
    merchantMaxPhone: convertBooleanToBit(t.merchantMaxPhone, true) as unknown as boolean,
    merchant: t.merchant,
    merchantCommercialName: t.merchantCommercialName,
    merchantNumber: t.merchantNumber,
    merchantPhone: t.merchantPhone,
    merchantTaxId: t.merchantTaxId,
    merchantName: t.merchantName,
    originalAmount: t.originalAmount,
    originalCurrency: t.originalCurrency,
    paymentCurrency: t.paymentCurrency,
    paymentDate: toOptionalCalendarDate(t.paymentDate),
    planName: t.planName,
    planTypeId: t.planTypeId,
    promotionAmount: t.promotionAmount,
    promotionClub: t.promotionClub,
    promotionType: t.promotionType,
    purchaseDate: toCalendarDate(t.purchaseDate),
    receiptPDF: t.receiptPDF,
    refIndex: t.refIndex,
    runtimeReferenceInternalId: t.runtimeReferenceInternalId,
    runtimeReferenceType: t.runtimeReferenceType,
    runtimeReferenceId: t.runtimeReferenceId,
    shortCardNumber: t.shortCardNumber,
    spreadTransactionByCampainInd: convertBooleanToBit(
      t.spreadTransactionByCampainInd,
      false,
    ) as unknown as boolean,
    spreadTransactionByCampainNumber: t.spreadTransactionByCampainNumber,
    tableType: t.tableType,
    tag: t.tag,
    uid: t.uid,
    upSaleForTransactionResult: t.upSaleForTransactionResult,
    userIndex: t.userIndex,
  }));
}

export function validateIsracardAmexTransactions<
  T extends IsracardTransactionInput | AmexTransactionInput,
>(
  transactions: readonly T[],
): (T extends IsracardTransactionInput
  ? IUploadIsracardTransactionsParams
  : IUploadAmexTransactionsParams)['transactions'] {
  return transactions.map(t => {
    const validatedCard = Number.parseInt(t.card, 10);
    if (Number.isNaN(validatedCard)) {
      throw new Error(`Invalid card number: ${t.card}`);
    }
    return {
      specificDate: t.specificDate,
      cardIndex: t.cardIndex,
      dealsInbound: t.dealsInbound,
      supplierId: t.supplierId,
      supplierName: t.supplierName,
      dealSumType: t.dealSumType,
      paymentSumSign: t.paymentSumSign,
      purchaseDate: t.purchaseDate,
      fullPurchaseDate: t.fullPurchaseDate,
      moreInfo: t.moreInfo,
      horaatKeva: t.horaatKeva,
      voucherNumber: t.voucherNumber,
      voucherNumberRatz: t.voucherNumberRatz,
      solek: t.solek,
      purchaseDateOutbound: t.purchaseDateOutbound,
      fullPurchaseDateOutbound: t.fullPurchaseDateOutbound,
      currencyId: t.currencyId,
      currentPaymentCurrency: t.currentPaymentCurrency,
      city: t.city,
      supplierNameOutbound: t.supplierNameOutbound,
      fullSupplierNameOutbound: t.fullSupplierNameOutbound,
      paymentDate: t.paymentDate,
      fullPaymentDate: t.fullPaymentDate,
      isShowDealsOutbound: t.isShowDealsOutbound,
      adendum: t.adendum,
      voucherNumberRatzOutbound: t.voucherNumberRatzOutbound,
      isShowLinkForSupplierDetails: t.isShowLinkForSupplierDetails,
      dealSum: t.dealSum,
      paymentSum: t.paymentSum,
      fullSupplierNameHeb: t.fullSupplierNameHeb,
      dealSumOutbound: t.dealSumOutbound,
      paymentSumOutbound: t.paymentSumOutbound,
      isHoraatKeva: t.isHoraatKeva,
      stage: t.stage,
      returnCode: t.returnCode,
      message: t.message,
      returnMessage: t.returnMessage,
      displayProperties: t.displayProperties,
      tablePageNum: (t.tablePageNum ? '1' : '0') as unknown as boolean,
      isError: t.isError,
      isCaptcha: t.isCaptcha,
      isButton: t.isButton,
      siteName: t.siteName,
      clientIpAddress: t.clientIpAddress,
      card: validatedCard,
      chargingDate: t.chargingDate,
      kodMatbeaMekori: t.kodMatbeaMekori,
      esbServicesCall: t.esbServicesCall,
    };
  });
}

export function validateRates(
  rates: readonly CurrencyRateInput[],
): IUploadCurrencyRatesParams['rates'] {
  return rates.map(r => ({
    exchangeDate: r.exchangeDate,
    usd: r.usd,
    eur: r.eur,
    gbp: r.gbp,
    cad: r.cad,
    jpy: r.jpy,
    aud: r.aud,
    sek: r.sek,
  }));
}

/** A JSON text from the scraper, checked to parse; null stays null. */
function jsonText(value: string | null | undefined, field: string, optional: true): string | null;
function jsonText(value: string, field: string, optional: false): string;
function jsonText(value: string | null | undefined, field: string, optional: boolean) {
  if (value == null || value === '') {
    if (optional) {
      return null;
    }
    throw new GraphQLError(`${field} is required`, { extensions: { code: 'BAD_USER_INPUT' } });
  }
  try {
    JSON.parse(value);
  } catch {
    throw new GraphQLError(`${field} is not valid JSON`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return value;
}

/** Blank strings from the bank become null, so they never overwrite a stored value. */
function optionalText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed || null;
}

export function validatePoalimForeignTransferBeneficiaries(
  beneficiaries: readonly PoalimForeignTransferBeneficiaryInput[],
  ownerId: string,
): IUpsertPoalimForeignTransferBeneficiariesParams['beneficiaries'] {
  return beneficiaries.map(b => {
    const beneficiaryId = b.beneficiaryId.trim();
    const name = b.name.trim();
    if (!beneficiaryId || !name) {
      throw new GraphQLError('A saved beneficiary needs an id and a name', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
    return {
      ownerId,
      bankNumber: b.bankNumber,
      branchNumber: b.branchNumber,
      accountNumber: b.accountNumber,
      beneficiaryId,
      beneficiaryExtensionId: optionalText(b.beneficiaryExtensionId) ?? '',
      name,
      typeCode: b.typeCode ?? null,
      typeDescription: optionalText(b.typeDescription),
      relationshipCode: b.relationshipCode ?? null,
      relationshipDescription: optionalText(b.relationshipDescription),
      country: optionalText(b.country),
      beneficiaryAccount: optionalText(b.beneficiaryAccount),
      bankName: optionalText(b.bankName),
      bankId: optionalText(b.bankId),
      bankCountry: optionalText(b.bankCountry),
      lastTransferDate: toOptionalCalendarDate(b.lastTransferDate),
      raw: jsonText(b.raw, `raw of saved beneficiary ${beneficiaryId}`, false),
    };
  });
}

export function validatePoalimForeignTransferOrders(
  orders: readonly PoalimForeignTransferOrderInput[],
  ownerId: string,
): IUpsertPoalimForeignTransferOrdersParams['orders'] {
  return orders.map(o => {
    const currency = o.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new GraphQLError(
        `Invalid currency "${o.currency}" on transfer order ${o.orderNumber}`,
        {
          extensions: { code: 'BAD_USER_INPUT' },
        },
      );
    }
    const beneficiaryName = o.beneficiaryName.trim();
    if (!beneficiaryName) {
      throw new GraphQLError(`Transfer order ${o.orderNumber} has no beneficiary name`, {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
    const lastUpdatedAt = optionalText(o.lastUpdatedAt);
    if (lastUpdatedAt && Number.isNaN(Date.parse(lastUpdatedAt))) {
      throw new GraphQLError(
        `Invalid last update time "${lastUpdatedAt}" on transfer order ${o.orderNumber}`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    }
    return {
      ownerId,
      bankNumber: o.bankNumber,
      branchNumber: o.branchNumber,
      accountNumber: o.accountNumber,
      orderNumber: o.orderNumber,
      statusCode: o.statusCode.trim(),
      statusDescription: optionalText(o.statusDescription),
      beneficiaryName,
      reference: optionalText(o.reference),
      amount: o.amount,
      currency,
      transferPurpose: optionalText(o.transferPurpose),
      beneficiaryBankId: optionalText(o.beneficiaryBankId),
      lastUpdatedAt,
      eventSerialId: optionalText(o.eventSerialId),
      eventId: optionalText(o.eventId),
      debitDate: toOptionalCalendarDate(o.debitDate),
      debitCurrency: optionalText(o.debitCurrency),
      debitAccountType: optionalText(o.debitAccountType),
      transferPurposeCode: optionalText(o.transferPurposeCode),
      transferMethod: optionalText(o.transferMethod),
      bankFeeTerms: optionalText(o.bankFeeTerms),
      foreignFeeTerms: optionalText(o.foreignFeeTerms),
      foreignFeeTermsCode: optionalText(o.foreignFeeTermsCode),
      taxAmount: o.taxAmount ?? null,
      paymentDetails: optionalText(o.paymentDetails),
      beneficiaryId: optionalText(o.beneficiaryId),
      beneficiaryType: optionalText(o.beneficiaryType),
      beneficiaryStreet: optionalText(o.beneficiaryStreet),
      beneficiaryBuildingNumber: optionalText(o.beneficiaryBuildingNumber),
      beneficiaryCity: optionalText(o.beneficiaryCity),
      beneficiaryZipCode: optionalText(o.beneficiaryZipCode),
      beneficiaryCountry: optionalText(o.beneficiaryCountry),
      beneficiaryAccount: optionalText(o.beneficiaryAccount),
      beneficiaryBankName: optionalText(o.beneficiaryBankName),
      beneficiaryBankSwift: optionalText(o.beneficiaryBankSwift),
      beneficiaryBankAddress: optionalText(o.beneficiaryBankAddress),
      beneficiaryBankCountry: optionalText(o.beneficiaryBankCountry),
      beneficiaryBankClearingId: optionalText(o.beneficiaryBankClearingId),
      rawSummary: jsonText(o.rawSummary, 'rawSummary', false),
      rawDetails: jsonText(o.rawDetails, 'rawDetails', true),
    };
  });
}
