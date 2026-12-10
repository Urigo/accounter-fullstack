import { describe, expect, it } from 'vitest';
import {
  HapoalimDepositsTaxCollectionCoreSchema,
  HapoalimDepositsTaxCollectionStrictSchema,
} from '../hapoalim-deposits-tax-collection-schema.js';
import { validateTwoTier } from '../two-tier.js';

// Synthetic fixtures only — never lifted from a real bank capture.
const capitalized = {
  eventSerialNumber: 1,
  executingDate: 20250102,
  formattedExecutingDate: '2025-01-02T00:00:00.000Z',
  actionTypeDescription: 'תשלום ריבית ל',
  shortProductName: 'פר"י',
  taxActionTypeDescription: 'תשלום',
  taxEventAmount: 3.21,
  debitCurrencyShortedDescription: 'ש"ח',
  debitAmount: 0,
  crditAmount: 0,
  additionalInformationExistenceSwitch: 1,
};
const paidOut = {
  ...capitalized,
  eventSerialNumber: 2,
  actionTypeDescription: 'משיכה',
  taxEventAmount: 0.05,
  debitAmount: 0.01,
};

describe('HapoalimDepositsTaxCollectionStrictSchema', () => {
  it('parses a report with capitalized and paid-out rows and the info message', () => {
    const result = HapoalimDepositsTaxCollectionStrictSchema.safeParse({
      savingsAndCurrentProductsTaxEvents: [capitalized, paidOut],
      messages: [{ messageCode: 5, messageDescription: 'לידיעה בלבד', messageTypeCode: 'I' }],
    });
    expect(result.success).toBe(true);
    expect(result.data?.savingsAndCurrentProductsTaxEvents).toHaveLength(2);
    expect(result.data?.savingsAndCurrentProductsTaxEvents[1]?.debitAmount).toBe(0.01);
  });

  it('defaults a missing events list to empty', () => {
    const result = HapoalimDepositsTaxCollectionStrictSchema.safeParse({ messages: [] });
    expect(result.success).toBe(true);
    expect(result.data?.savingsAndCurrentProductsTaxEvents).toEqual([]);
  });

  it('accepts unseen action types', () => {
    const result = HapoalimDepositsTaxCollectionStrictSchema.safeParse({
      savingsAndCurrentProductsTaxEvents: [{ ...capitalized, actionTypeDescription: 'פרעון' }],
    });
    expect(result.success).toBe(true);
  });

  it('rejects an unknown field so bank-side changes surface', () => {
    const result = HapoalimDepositsTaxCollectionStrictSchema.safeParse({
      savingsAndCurrentProductsTaxEvents: [{ ...capitalized, depositSerialId: 7 }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects a non-numeric amount', () => {
    const result = HapoalimDepositsTaxCollectionStrictSchema.safeParse({
      savingsAndCurrentProductsTaxEvents: [{ ...capitalized, taxEventAmount: '3.21' }],
    });
    expect(result.success).toBe(false);
  });
});

const validate = (raw: unknown) =>
  validateTwoTier(
    raw,
    HapoalimDepositsTaxCollectionStrictSchema,
    HapoalimDepositsTaxCollectionCoreSchema,
  );

describe('deposits tax collection: two tiers', () => {
  it('is valid when the report matches the strict schema', () => {
    const raw = { savingsAndCurrentProductsTaxEvents: [capitalized, paidOut] };
    expect(validate(raw)).toEqual({ data: raw, isValid: true, errors: null });
  });

  it('keeps the events and names the change when an event gains a field', () => {
    const raw = { savingsAndCurrentProductsTaxEvents: [{ ...capitalized, depositSerialId: 7 }] };
    const result = validate(raw);
    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual([
      'savingsAndCurrentProductsTaxEvents[0].depositSerialId: unrecognized key',
    ]);
  });

  it('keeps the events when an optional uploaded field is missing', () => {
    const { shortProductName: _name, ...withoutName } = capitalized;
    const result = validate({ savingsAndCurrentProductsTaxEvents: [withoutName] });
    expect(result.data?.savingsAndCurrentProductsTaxEvents).toHaveLength(1);
    expect(result.isValid).toBe(false);
  });

  it('returns no data when an amount is not a number', () => {
    const result = validate({
      savingsAndCurrentProductsTaxEvents: [{ ...capitalized, taxEventAmount: '3.21' }],
    });
    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors).toContain(
      'savingsAndCurrentProductsTaxEvents[0].taxEventAmount: Invalid input: expected number, received string',
    );
  });
});
