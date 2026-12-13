import { describe, expect, it } from 'vitest';
import {
  SwiftTransactionCoreSchema,
  SwiftTransactionStrictSchema,
} from '../swift-transaction-schema.js';
import {
  SwiftTransactionsCoreSchema,
  SwiftTransactionsStrictSchema,
} from '../swift-transactions-schema.js';
import { validateTwoTier } from '../two-tier.js';

// Synthetic fixtures only — never lifted from a real bank capture.
const swiftItem = {
  startDate: 20_260_101,
  formattedStartDate: '2026-01-01T00:00:00.000Z',
  swiftStatusCode: '0Y',
  swiftStatusDesc: 'ההעברה בוצעה',
  amount: 100,
  currencyCodeCatenatedKey: '19',
  currencyLongDescription: 'דולר אמריקאי',
  chargePartyName: 'EXAMPLE PAYER',
  referenceNumber: 'REF0000000001',
  transferCatenatedId: '0000000000000001',
  dataOriginCode: 1,
  documentTypeCode: 1,
  swiftUrl: null,
};

function response(items: unknown[]) {
  return {
    metadata: { messages: [], links: {} },
    trailersCounter: items.length,
    minInputDate: 20_250_101,
    formattedMinInputDate: null,
    swiftsList: items,
    fyiMessages: [],
    currencyCodeCatenatedKey: { code: '-1', values: [] },
    swiftStatusCode: { code: '-1', values: [] },
  };
}

describe('SwiftTransactionsStrictSchema', () => {
  it('accepts an integer documentTypeCode', () => {
    expect(SwiftTransactionsStrictSchema.safeParse(response([swiftItem])).success).toBe(true);
  });

  it.each([null, 'x', 1.5])('rejects documentTypeCode %j', documentTypeCode => {
    const result = SwiftTransactionsStrictSchema.safeParse(
      response([{ ...swiftItem, documentTypeCode }]),
    );
    expect(result.success).toBe(false);
  });

  it('rejects an item without documentTypeCode', () => {
    const { documentTypeCode: _omitted, ...withoutCode } = swiftItem;
    expect(SwiftTransactionsStrictSchema.safeParse(response([withoutCode])).success).toBe(false);
  });
});

describe('SWIFT list: two tiers', () => {
  const validate = (raw: unknown) =>
    validateTwoTier(raw, SwiftTransactionsStrictSchema, SwiftTransactionsCoreSchema);

  it('is valid with no errors for a full list', () => {
    const raw = response([swiftItem]);

    expect(validate(raw)).toEqual({ data: raw, isValid: true, errors: null });
  });

  it.each(['0Y', '0W', '0B', '1C'])(
    'takes transfer status %s in both tiers, with no warning',
    swiftStatusCode => {
      const raw = response([{ ...swiftItem, swiftStatusCode }]);

      expect(validate(raw)).toEqual({ data: raw, isValid: true, errors: null });
    },
  );

  it('warns on a transfer status the bank did not send before, and keeps the transfer', () => {
    const raw = response([{ ...swiftItem, swiftStatusCode: 'ZZ' }]);

    expect(validate(raw)).toEqual({
      data: raw,
      isValid: false,
      errors: [
        'swiftsList[0].swiftStatusCode: Invalid option: expected one of "0Y"|"0W"|"0B"|"1C" (got "ZZ")',
      ],
    });
  });

  it('keeps a list with a new status and a new field, naming both', () => {
    const raw = response([{ ...swiftItem, swiftStatusCode: '9Z', newField: 1 }]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual([
      'swiftsList[0].swiftStatusCode: Invalid option: expected one of "0Y"|"0W"|"0B"|"1C" (got "9Z")',
      'swiftsList[0].newField: unrecognized key',
    ]);
  });

  it('has no data when a transfer cannot be addressed: never a partial list', () => {
    const { dataOriginCode: _omitted, ...withoutOrigin } = swiftItem;

    const result = validate(response([swiftItem, withoutOrigin]));

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
  });
});

describe('SWIFT details: two tiers', () => {
  const validate = (raw: unknown) =>
    validateTwoTier(raw, SwiftTransactionStrictSchema, SwiftTransactionCoreSchema);
  const details = (lines: unknown[]) => ({
    swiftBankDetails: {
      swiftIsnSerialNumber: '000001',
      swiftBankCode: 'EXAMPLEXXXX',
      orderCustomerName: 'EXAMPLE PAYER',
      beneficiaryEnglishStreetName1: 'PLACEHOLDER ST 1',
      beneficiaryEnglishCityName1: 'PLACEHOLDER CITY',
      beneficiaryEnglishCountryName: 'PLACEHOLDER',
    },
    swiftTransferDetailsList: lines,
  });
  const senderRef = {
    swiftTransferAttributeCode: ':20:',
    swiftTransferAttributeDesc: "SENDER'S REFERENCE",
    swiftTransferAttributeValue: 'REF0000000001',
  };

  it('is valid with no errors for known message lines', () => {
    const raw = details([senderRef]);

    expect(validate(raw)).toEqual({ data: raw, isValid: true, errors: null });
  });

  it('keeps details with a message tag the strict schema does not know', () => {
    const raw = details([
      senderRef,
      {
        swiftTransferAttributeCode: ':56A:',
        swiftTransferAttributeDesc: 'INTERMEDIARY',
        swiftTransferAttributeValue: 'EXAMPLEXXXX',
      },
    ]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
    expect(result.errors).not.toBeNull();
  });

  it('gives no data when a field the upload overwrites is renamed', () => {
    // The beneficiary's address refreshes the one stored with the transfer: a missing street key
    // would overwrite the stored street with null.
    const raw = details([senderRef]);
    const { beneficiaryEnglishStreetName1, ...bank } = raw.swiftBankDetails;
    const result = validate({
      ...raw,
      swiftBankDetails: { ...bank, beneficiaryEnglishStreetName: beneficiaryEnglishStreetName1 },
    });

    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors).toContain(
      'swiftBankDetails.beneficiaryEnglishStreetName1: Invalid input: expected string, received undefined',
    );
  });

  it('has no data when the bank details are missing', () => {
    const result = validate({ swiftTransferDetailsList: [senderRef] });

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
  });
});
