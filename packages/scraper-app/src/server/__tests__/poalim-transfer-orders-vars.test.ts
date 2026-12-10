import { describe, expect, it } from 'vitest';
import type { UploadPoalimForeignTransferOrdersMutationVariables } from '../gql/index.js';
import { poalimTransferOrdersVars } from '../graphql/mutations.js';
import type { DecoratedTransferOrders } from '../scrapers/poalim.js';

const bankAccount = { bankNumber: 12, branchNumber: 600, accountNumber: 100000 };

type Order = DecoratedTransferOrders['orders'][number];

/** Codegen types a list input as `T | T[]`; normalise so tests can index it. */
function rows(vars: UploadPoalimForeignTransferOrdersMutationVariables) {
  return [vars.orders].flat();
}

// Synthetic fixtures only — never lifted from a real bank capture. Only the fields the mapping
// reads are filled in.
const summary = {
  orderNumber: 4242,
  foreignTradeEventStatusCode: '06',
  foreignTradeEventStatusDesc: 'בוצע',
  beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
  referenceNumber: 'INV-0001',
  eventAmount: 1500.25,
  currencySwiftCode: 'EUR',
  foreignTradeTransferEssenceDescription: 'Services',
  foreignTradeBankId: 'EXMPDEFFXXX',
  formattedLastUpdatingDateTime: '2026-01-05T10:00:00',
} as unknown as Order['summary'];

const details = {
  orderDetailsData: {
    foreignTradeEventStatusCode: '06',
    foreignTradeEventStatusDesc: 'בוצע',
    foreignTradeEventSerialId: '000000012345',
    eventId: 987654321,
    debitDate: 20260105,
    debitCurrencySwiftDescription: 'EUR',
    debitDetailedAccountTypeDescription: 'Foreign currency',
    foreignTradeTransferEssenceCode: 42,
    transferMethodDescription: 'SWIFT',
    bankCommissionDescription: 'Ours',
    foreignBankCommissionDescription: 'Shared',
    foreignBankCommissionCode: 3,
    eventTaxAmount: 0,
    paymentDetailsText1: 'Invoice INV-0001 ',
    paymentDetailsText2: '',
    paymentDetailsText3: null,
    paymentDetailsText4: 'Thank you',
    beneficiaryTypeDescription: 'Company',
  },
  beneficiaryData: {
    beneficiaryName: 'Example Supplier GmbH',
    streetName: 'Musterstrasse',
    buildingNumber: '1',
    cityName: 'Berlin',
    zipCode: '10115',
    beneficiaryEnglishCountryDescription: 'GERMANY',
  },
  bankExtraData: {
    accountNumber: 'DE00123456780000000000',
    englishBankName: 'EXAMPLE BANK AG',
    catenatedSwiftBankCode: 'EXMPDEFFXXX',
    bankEnglishStreetName: 'Bankplatz 1',
    bankEnglishCityName: 'Frankfurt',
    bankEnglishCountryDescription: 'GERMANY',
    clearingId: '',
  },
  beneficiaryIdentifierData: { foreignTradeBeneficiaryId: 77 },
} as unknown as NonNullable<Order['details']>;

describe('poalimTransferOrdersVars', () => {
  it('maps an executed order with its details', () => {
    const [order] = rows(poalimTransferOrdersVars({ orders: [{ summary, details }] }, bankAccount));

    expect(order).toMatchObject({
      bankNumber: 12,
      branchNumber: 600,
      accountNumber: 100000,
      orderNumber: 4242,
      statusCode: '06',
      beneficiaryName: 'Example Supplier GmbH',
      amount: 1500.25,
      currency: 'EUR',
      eventSerialId: '000000012345',
      eventId: '987654321',
      debitDate: '2026-01-05',
      paymentDetails: 'Invoice INV-0001\nThank you',
      beneficiaryStreet: 'Musterstrasse',
      beneficiaryBuildingNumber: '1',
      beneficiaryCity: 'Berlin',
      beneficiaryZipCode: '10115',
      beneficiaryCountry: 'GERMANY',
      beneficiaryAccount: 'DE00123456780000000000',
      beneficiaryBankName: 'EXAMPLE BANK AG',
      beneficiaryBankSwift: 'EXMPDEFFXXX',
      beneficiaryBankAddress: 'Bankplatz 1, Frankfurt',
      beneficiaryBankCountry: 'GERMANY',
      beneficiaryBankClearingId: null,
    });
    expect(JSON.parse(order.rawSummary)).toEqual(summary);
    expect(JSON.parse(order.rawDetails!)).toEqual(details);
  });

  it('falls back to the list row when the order has no details', () => {
    const [order] = rows(
      poalimTransferOrdersVars({ orders: [{ summary, details: null }] }, bankAccount),
    );

    expect(order).toMatchObject({
      beneficiaryName: 'EXAMPLE SUPPLIER GMBH',
      statusCode: '06',
      beneficiaryBankSwift: 'EXMPDEFFXXX',
      eventSerialId: null,
      eventId: null,
      debitDate: null,
      paymentDetails: null,
      beneficiaryAccount: null,
      rawDetails: null,
    });
  });

  it('maps an order whose optional fields and detail parts are missing', () => {
    const bare = {
      orderNumber: 4242,
      foreignTradeEventStatusCode: '06',
      beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
      referenceNumber: 'INV-0001',
      eventAmount: 1500.25,
      currencySwiftCode: 'EUR',
    } as Order['summary'];
    const [order] = rows(
      poalimTransferOrdersVars(
        { orders: [{ summary: bare, details: { orderDetailsData: {} } }] },
        bankAccount,
      ),
    );

    expect(order).toMatchObject({
      orderNumber: 4242,
      statusCode: '06',
      statusDescription: null,
      beneficiaryName: 'EXAMPLE SUPPLIER GMBH',
      transferPurpose: null,
      beneficiaryBankId: null,
      beneficiaryBankSwift: null,
      lastUpdatedAt: null,
      eventId: null,
      beneficiaryId: null,
      beneficiaryAccount: null,
    });
  });

  it('drops a debit date that is not yyyyMMdd', () => {
    const odd = {
      ...details,
      orderDetailsData: { ...details.orderDetailsData, debitDate: 0 },
    } as typeof details;
    const [order] = rows(poalimTransferOrdersVars({ orders: [{ summary, details: odd }] }, bankAccount));
    expect(order.debitDate).toBeNull();
  });
});
