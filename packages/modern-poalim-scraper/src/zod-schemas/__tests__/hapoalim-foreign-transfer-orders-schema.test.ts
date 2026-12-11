import { describe, expect, it } from 'vitest';
import {
  HapoalimForeignTransferOrderCoreSchema,
  HapoalimForeignTransferOrderStrictSchema,
} from '../hapoalim-foreign-transfer-order-schema.js';
import {
  HapoalimForeignTransferOrdersCoreSchema,
  HapoalimForeignTransferOrdersStrictSchema,
} from '../hapoalim-foreign-transfer-orders-schema.js';
import { validateTwoTier } from '../two-tier.js';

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

describe('HapoalimForeignTransferOrdersStrictSchema', () => {
  it('parses a page of orders with a next link', () => {
    const result = HapoalimForeignTransferOrdersStrictSchema.safeParse({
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
    const result = HapoalimForeignTransferOrdersStrictSchema.safeParse({
      metadata: { messages: [], links: {} },
      transfersStatus: [{ ...summary, somethingNew: 1 }],
      messages: [],
    });
    expect(result.success).toBe(false);
  });
});

describe('HapoalimForeignTransferOrderStrictSchema', () => {
  it('parses an executed order', () => {
    const result = HapoalimForeignTransferOrderStrictSchema.safeParse(transferOrderFixture);
    expect(result.success).toBe(true);
    expect(result.data?.bankExtraData.accountNumber).toBe('DE00123456780000000000');
    expect(result.data?.orderDetailsData.paymentDetailsText1).toBe('INVOICE INV-2026-0001');
  });

  it('parses a cancelled order, which has no serial id', () => {
    const result = HapoalimForeignTransferOrderStrictSchema.safeParse({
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

const ordersPage = (rows: unknown[]) => ({
  metadata: { messages: [], links: {} },
  transfersStatus: rows,
  messages: [],
});

const validateOrders = (raw: unknown) =>
  validateTwoTier(
    raw,
    HapoalimForeignTransferOrdersStrictSchema,
    HapoalimForeignTransferOrdersCoreSchema,
  );

const validateOrder = (raw: unknown) =>
  validateTwoTier(
    raw,
    HapoalimForeignTransferOrderStrictSchema,
    HapoalimForeignTransferOrderCoreSchema,
  );

describe('transfer orders list: two tiers', () => {
  it('is valid when the page matches the strict schema', () => {
    const result = validateOrders(ordersPage([summary]));
    expect(result.isValid).toBe(true);
    expect(result.errors).toBeNull();
    expect(result.data?.transfersStatus[0]?.orderNumber).toBe(101);
  });

  it('keeps the orders and names the change when a row gains a field', () => {
    const result = validateOrders(ordersPage([{ ...summary, somethingNew: 1 }]));
    expect(result.isValid).toBe(false);
    expect(result.data?.transfersStatus[0]?.beneficiaryEnglishName).toBe('Example Supplier GmbH');
    expect(result.data?.transfersStatus[0]?.['somethingNew']).toBe(1);
    expect(result.errors).toEqual(['transfersStatus[0].somethingNew: unrecognized key']);
  });

  it('keeps the orders when a non-core field goes missing or changes type', () => {
    const { uetrSwitch: _uetr, ...withoutUetr } = summary;
    const result = validateOrders(ordersPage([{ ...withoutUetr, lastUpdatingTime: '101500' }]));
    expect(result.isValid).toBe(false);
    expect(result.data?.transfersStatus).toHaveLength(1);
    expect(result.errors?.length).toBe(2);
  });

  it('gives no data when a field the upload overwrites is renamed', () => {
    // The server overwrites a stored order's bank: a missing key would null the stored value.
    const { foreignTradeBankId, ...rest } = summary;
    const result = validateOrders(ordersPage([{ ...rest, beneficiaryBankId: foreignTradeBankId }]));
    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors).toContain(
      'transfersStatus[0].foreignTradeBankId: Invalid input: expected string, received undefined',
    );
  });

  it('returns no data when a core field is missing', () => {
    const { orderNumber: _number, ...withoutNumber } = summary;
    const result = validateOrders(ordersPage([withoutNumber]));
    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors).toContain(
      'transfersStatus[0].orderNumber: Invalid input: expected number, received undefined',
    );
  });
});

describe('transfer order details: two tiers', () => {
  it('is valid when the order matches the strict schema', () => {
    const result = validateOrder(transferOrderFixture);
    expect(result.isValid).toBe(true);
    expect(result.data?.orderDetailsData?.eventId).toBe(123456789);
  });

  it('keeps the order when a part gains a field or a part goes missing', () => {
    const { oldBeneficiaryData: _old, ...rest } = transferOrderFixture;
    const result = validateOrder({
      ...rest,
      bankExtraData: { ...transferOrderFixture.bankExtraData, somethingNew: 'x' },
    });
    expect(result.isValid).toBe(false);
    expect(result.data?.bankExtraData?.accountNumber).toBe('DE00123456780000000000');
    expect(result.errors).toEqual(
      expect.arrayContaining(['bankExtraData.somethingNew: unrecognized key']),
    );
  });

  it('returns no data when an uploaded field changes type', () => {
    const result = validateOrder({
      ...transferOrderFixture,
      orderDetailsData: { ...transferOrderFixture.orderDetailsData, eventId: 'abc' },
    });
    expect(result).toMatchObject({ data: null, isValid: false });
  });
});
