import { describe, expect, it } from 'vitest';
import { HapoalimDepositsTaxEventDetailSchema } from '../hapoalim-deposits-tax-event-detail-schema.js';

// Synthetic fixtures only — never lifted from a real bank capture.
const shekelDetail = {
  referenceNumber: 1001,
  valueDate: 20250102,
  formattedValueDate: '2025-01-02T00:00:00.000Z',
  productId: '00000000001',
  fullProductName: 'פר"י',
  exemptionTypeDescription: 'פטור אישי לחשבון',
  payingBankNumber: 912,
  payingBranchNumber: 100,
  payingAccountNumber: 123456,
  taxCalculationMethodDescription: 'נומינלי',
  currencyShortedDescription: 'ש"ח',
  eventAmount: 10000,
  exchangeRate: 0,
  collectionMethodDescription: 'שקל',
  fieldBlockTypeCode: 1,
  eventActions: [
    {
      eventDate: 20250102,
      formattedEventDate: '2025-01-02T00:00:00.000Z',
      taxEventAmount: 0,
      nisTaxEventAmount: 3.21,
      eventsTaxPercent: 0,
      collectedTaxAmount: 0,
      nisPaidTaxAmount: 0,
    },
  ],
  messages: [{ messageCode: 5, messageDescription: 'לידיעה בלבד', messageTypeCode: 'I' }],
};

const dollarDetail = {
  ...shekelDetail,
  referenceNumber: 2002,
  productId: '00000000002',
  fullProductName: 'פיקדון דו מטבעי',
  taxCalculationMethodDescription: 'ריאלי',
  currencyShortedDescription: 'דולר',
  eventAmount: 50000,
  exchangeRate: 3.5,
  collectionMethodDescription: 'מט"ח',
  fieldBlockTypeCode: 2,
  eventActions: [
    {
      ...shekelDetail.eventActions[0],
      taxEventAmount: 1250,
      nisTaxEventAmount: 4375,
    },
  ],
};

describe('HapoalimDepositsTaxEventDetailSchema', () => {
  it('parses a shekel deposit event detail', () => {
    const result = HapoalimDepositsTaxEventDetailSchema.safeParse(shekelDetail);
    expect(result.success).toBe(true);
    expect(result.data?.productId).toBe('00000000001');
    expect(result.data?.eventActions[0]?.nisTaxEventAmount).toBe(3.21);
  });

  it('parses a foreign-currency deposit event detail', () => {
    const result = HapoalimDepositsTaxEventDetailSchema.safeParse(dollarDetail);
    expect(result.success).toBe(true);
    const action = result.data!.eventActions[0]!;
    expect(action.taxEventAmount * result.data!.exchangeRate).toBeCloseTo(
      action.nisTaxEventAmount,
      2,
    );
  });

  it('keeps the product id as a string, leading zeros included', () => {
    const result = HapoalimDepositsTaxEventDetailSchema.safeParse({
      ...shekelDetail,
      productId: 1,
    });
    expect(result.success).toBe(false);
  });

  it('defaults a missing actions list to empty', () => {
    const { eventActions: _, ...withoutActions } = shekelDetail;
    const result = HapoalimDepositsTaxEventDetailSchema.safeParse(withoutActions);
    expect(result.success).toBe(true);
    expect(result.data?.eventActions).toEqual([]);
  });

  it('rejects an unknown field so bank-side changes surface', () => {
    const result = HapoalimDepositsTaxEventDetailSchema.safeParse({
      ...shekelDetail,
      depositSerialId: 7,
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown action field', () => {
    const result = HapoalimDepositsTaxEventDetailSchema.safeParse({
      ...shekelDetail,
      eventActions: [{ ...shekelDetail.eventActions[0], extra: 1 }],
    });
    expect(result.success).toBe(false);
  });
});
