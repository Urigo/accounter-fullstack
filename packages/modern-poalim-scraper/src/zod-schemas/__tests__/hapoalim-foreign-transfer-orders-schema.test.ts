import { describe, expect, it } from 'vitest';
import { HapoalimForeignTransferOrderSchema } from '../hapoalim-foreign-transfer-order-schema.js';
import { HapoalimForeignTransferOrdersSchema } from '../hapoalim-foreign-transfer-orders-schema.js';

// Synthetic fixtures only — never lifted from a real bank capture.
const summary = {
  trailersCounter: 2,
  orderNumber: 101,
  beneficiaryEnglishName: 'Example Supplier GmbH',
  referenceNumber: 'EXAMPLE SUPPLIER 1',
  eventAmount: 1234.5,
  currencyCodeCatenatedKey: '320;12;19;',
  currencyLongDescription: 'אירו',
  currencySwiftCode: 'EUR',
  lastUpdatingDate: 20260105,
  lastUpdatingTime: 101500,
  foreignTradeEventStatusCode: '06',
  foreignTradeEventStatusDesc: 'בוצעה',
  eventDisplaySwitch: 1,
  updateIndication: 0,
  eventCopySwitch: 1,
  eventDeleteSwitch: 0,
  foreignTradeEventTypeCode: null,
  foreignTradeEventDesc: null,
  foreignTradeStepCatenatedKey: null,
  foreignTradeEventStepDesc: null,
  formattedLastUpdatingDateTime: '2026-01-05T10:15:00.000Z',
  foreignTradeDeletedEventStatusDisplaySwitch: 0,
  foreignTradeTransferEssenceDescription: 'שירותים',
  inquiriesCounter: 0,
  foreignTradeBankId: 'EXMPDEFF',
  displayCancellationReasonDescription: null,
  uetrSwitch: 1,
  status_DPT: 'Dpt0001',
};

const metadata = { attributes: { partyName: { hidden: 'true' } }, links: {} };
const currencyKey = (swift: string) => ({
  code: '320;12;19;',
  value: {
    systemCode: 320,
    bankNumber: 12,
    currencyCode: 19,
    currencyShortedDescription: swift,
    currencySwiftCode: swift,
    currencyLongDescription: swift,
    compKey: null,
    currencyUnitsQuantity: 1,
  },
});

const transferOrderFixture = {
  metadata: { messages: [], links: {} },
  beneficiaryIdentifierData: {
    foreignTradeBeneficiaryId: 'EXAMPLE SUPPLIER',
    foreignTradeBeneficiaryExtensionId: '00001',
    foreignTradeBankId: 'EXMPDE',
    foreignTradeBranchId: 'FF123',
  },
  beneficiaryDetailsData: {
    beneficiaryTypeCode: null,
    beneficiaryEnglishName: null,
    beneficiaryEnglishStreetName: null,
    buildingNumber: 0,
    cityName: null,
    beneficiaryZipCode: null,
    beneficiaryCountryId: 0,
    beneficiaryEnglishCountryDescription: null,
    isoBeneficiaryStateCode: null,
    beneficiaryEnglishStateDescription: null,
  },
  oldBeneficiaryData: {
    beneficiaryEnglishName1: null,
    beneficiaryEnglishStreetName1: null,
    beneficiaryEnglishCityName1: null,
    beneficiaryEnglishCountryName: null,
  },
  bankExtraData: {
    englishBankName: 'EXAMPLE BANK AG',
    bankEnglishStreetName: 'BANKSTRASSE 1',
    bankEnglishCityName: 'FRANKFURT AM MAIN',
    bankEnglishStateDescription: null,
    bankEnglishCountryDescription: 'GERMANY',
    cityName: null,
    bankCountryCode: 49,
    catenatedSwiftBankCode: 'EXMPDEFFXXX',
    clearingId: '12345678',
    isoBankStateCode: null,
    foreignTradeBankId: null,
    foreignTradeBranchId: null,
    useDpt: false,
    bankEnglishCountryName: 'GERMANY',
    accountNumber: 'DE00123456780000000000',
  },
  orderDetailsData: {
    metadata,
    orderNumber: 101,
    deliveryAmount: 1234.5,
    eventCurrencyCatenatedKey: currencyKey('EUR'),
    debitCurrencyCatenatedKey: currencyKey('USD'),
    eventCurrencyDescription: 'אירו',
    englishEventCurrencyDescription: 'EURO',
    currencySwiftCode: 'EUR',
    debitCurrencyLongDescription: 'דולר',
    englishDebitCurrencyDescription: 'US DOLLAR',
    debitCurrencySwiftDescription: 'USD',
    debitDetailedAccountTypeCode: 142,
    accountTypeCatenatedKey: '12;142;',
    debitDetailedAccountTypeDescription: 'עו"ש',
    transferExecutingMethodCode: 'S',
    transferMethodDescription: 'בסוויפט',
    debitDate: 20260105,
    formattedDebitDate: '2026-01-05T00:00:00.00',
    bankCommissionCode: 'A',
    bankCommissionDescription: 'מהחשבון שלי',
    foreignBankCommissionCode: 'N',
    foreignBankCommissionDescription: 'מהחשבון שלי',
    foreignTradeTransferEssenceCode: '1234',
    foreignTradeTransferEssenceDescription: 'שירותים',
    vatDebitSwitch: 0,
    taxDebitSwitch: 0,
    taxPercentCalculatingMethodCode: 0,
    taxCalculationMethodDescription: null,
    eventsTaxPercent: 0,
    eventTaxAmount: 0,
    vatPaymentDateCode: 0,
    vatPaymentDateDescription: null,
    referenceNumber: 'EXAMPLE SUPPLIER 1',
    paymentDetailsText1: 'INVOICE INV-2026-0001',
    paymentDetailsText2: null,
    paymentDetailsText3: null,
    paymentDetailsText4: null,
    eventOrderText1: null,
    eventOrderText2: null,
    eventOrderText3: null,
    eventOrderText4: null,
    eventOrderText5: null,
    foreignTradeEventStatusCode: '06',
    foreignTradeEventStatusDesc: 'בוצעה',
    foreignTradeEventSerialId: '000000012345',
    beneficiaryTypeDescription: 'מזדמן',
    collectionNumber: 0,
    signatureRoundCommentText: null,
    partyIdTypeCode: 0,
    partyName: null,
    partyId: null,
    ultimateCreditorName: null,
    ultimateCreditorId: null,
    eventId: 123456789,
  },
  actionSwitchesData: {
    eventDisplaySwitch: 1,
    updateIndication: 0,
    eventCopySwitch: 1,
    eventDeleteSwitch: 0,
    msgLinkDisplaySwitch: 0,
    draftStatusChangeEnablingSwitch: 0,
  },
  invoiceData: [],
  beneficiaryData: {
    beneficiaryEnglishName1: null,
    beneficiaryEnglishStreetName1: null,
    beneficiaryEnglishCityName1: null,
    beneficiaryEnglishCountryName: null,
    beneficiaryCountryId: 49,
    beneficiaryEnglishCountryDescription: 'GERMANY',
    isoBeneficiaryStateCode: 0,
    beneficiaryEnglishStateDescription: null,
    beneficiaryName: 'Example Supplier GmbH',
    streetName: 'Beispielweg',
    cityName: 'Frankfurt am Main',
    districtName: null,
    subDistrictName: null,
    regionName: null,
    buildingNumber: '7',
    buildingName: null,
    zipCode: '60000',
    postOfficeBox: null,
    subDepartmentName: null,
    departmentName: null,
    floorNumber: null,
    roomNumber: null,
    oldBeneAddress: null,
  },
};

describe('HapoalimForeignTransferOrdersSchema', () => {
  it('parses a page of orders with a next link', () => {
    const result = HapoalimForeignTransferOrdersSchema.safeParse({
      metadata: {
        messages: [{ messageDescription: 'לידיעה', messageCode: 67, severity: 'I' }],
        links: { next: '/ServerServices/foreign-trade/v3/transfersStatus?offset=50&limit=50' },
      },
      transfersStatus: [summary],
      messages: [{ messageCode: 67, messageTypeCode: 'I', screenCommentText: 'לידיעה' }],
    });
    expect(result.success).toBe(true);
    expect(result.data?.transfersStatus[0]?.beneficiaryEnglishName).toBe('Example Supplier GmbH');
  });

  it('rejects a row with a field the bank did not send before', () => {
    const result = HapoalimForeignTransferOrdersSchema.safeParse({
      metadata: { messages: [], links: {} },
      transfersStatus: [{ ...summary, somethingNew: 1 }],
      messages: [],
    });
    expect(result.success).toBe(false);
  });
});

describe('HapoalimForeignTransferOrderSchema', () => {
  it('parses an executed order', () => {
    const result = HapoalimForeignTransferOrderSchema.safeParse(transferOrderFixture);
    expect(result.success).toBe(true);
    expect(result.data?.bankExtraData.accountNumber).toBe('DE00123456780000000000');
    expect(result.data?.orderDetailsData.paymentDetailsText1).toBe('INVOICE INV-2026-0001');
  });

  it('parses a cancelled order, which has no serial id', () => {
    const result = HapoalimForeignTransferOrderSchema.safeParse({
      ...transferOrderFixture,
      orderDetailsData: {
        ...transferOrderFixture.orderDetailsData,
        foreignTradeEventStatusCode: '08',
        foreignTradeEventSerialId: null,
      },
    });
    expect(result.success).toBe(true);
  });
});
