import { describe, expect, it } from 'vitest';
import {
  HapoalimAccountDataCoreSchema,
  HapoalimAccountDataStrictSchema,
} from '../hapoalim-account-data-schema.js';
import { validateTwoTier } from '../two-tier.js';

const validate = (raw: unknown) =>
  validateTwoTier(raw, HapoalimAccountDataStrictSchema, HapoalimAccountDataCoreSchema);

// Synthetic fixtures only — never lifted from a real bank capture.
const account = {
  accountAgreementOpeningDate: 0,
  accountClosingReasonCode: 0,
  accountDealDate: 0,
  accountNumber: 100_000,
  accountUpdateDate: 0,
  bankNumber: 12,
  branchNumber: 600,
  branchTypeCode: 0,
  extendedBankNumber: 912,
  isClosed: false,
  isPinned: false,
  kodHarshaatPeilut: 1,
  metegDoarNet: 0,
  mymailEntitlementSwitch: 0,
  partyAccountInvolvementCode: 1,
  partyPreferredIndication: 0,
  productLabel: 'Placeholder',
  serviceAuthorizationDesc: 'פעולות ומידע',
};

describe('account data: two tiers', () => {
  it('is valid with no errors for a full account', () => {
    expect(validate([account])).toEqual({ data: [account], isValid: true, errors: null });
  });

  it('keeps an account with a new field and a changed closed-set value, naming both', () => {
    const changed = { ...account, newField: 1, kodHarshaatPeilut: 7 };

    const result = validate([changed]);

    expect(result.data).toEqual([changed]);
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual([
      '[0].kodHarshaatPeilut: Invalid input',
      '[0].newField: unrecognized key',
    ]);
  });

  it('has no data when an account number is not a number', () => {
    const result = validate([{ ...account, accountNumber: '100000' }]);

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain(
      '[0].accountNumber: Invalid input: expected number, received string',
    );
  });

  it('has no data for an empty list: there is nothing to scrape', () => {
    const result = validate([]);

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
  });
});
