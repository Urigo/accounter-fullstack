import { describe, expect, it } from 'vitest';
import {
  matchBusinessByBeneficiary,
  normalizeBeneficiaryAccount,
  normalizeBeneficiaryName,
  type BeneficiaryHistoryEntry,
  type MatchableBusiness,
} from '../beneficiary-matching.helper.js';

// Synthetic names and accounts only.
const business = (
  id: string,
  name: string,
  suggestionData: unknown = null,
  hebrewName: string | null = null,
): MatchableBusiness => ({ id, name, hebrew_name: hebrewName, suggestion_data: suggestionData });

const beneficiary = (
  name: string | null,
  account: string | null = null,
  beneficiaryId: string | null = null,
) => ({ name, account, beneficiaryId });

const history = (
  businessId: string,
  fields: Partial<Omit<BeneficiaryHistoryEntry, 'business_id'>>,
): BeneficiaryHistoryEntry => ({
  beneficiary_name: null,
  beneficiary_account: null,
  beneficiary_id: null,
  ...fields,
  business_id: businessId,
});

describe('normalizeBeneficiaryName', () => {
  it('folds umlauts the way banks transliterate them', () => {
    expect(normalizeBeneficiaryName('Muster Rechtsanwälte PartG mbB')).toBe(
      normalizeBeneficiaryName('MUSTER RECHTSANWAELTE PARTG MBB'),
    );
  });

  it('drops punctuation and legal-form words', () => {
    expect(normalizeBeneficiaryName('Example, Inc.')).toBe('example');
    expect(normalizeBeneficiaryName('The Example Company Ltd')).toBe('example');
  });

  it('keeps non-Latin names', () => {
    expect(normalizeBeneficiaryName('דוגמה בע"מ')).toBe('דוגמה בע מ');
  });

  it('returns an empty string when nothing distinctive is left', () => {
    expect(normalizeBeneficiaryName('Inc.')).toBe('');
    expect(normalizeBeneficiaryName(null)).toBe('');
  });
});

describe('normalizeBeneficiaryAccount', () => {
  it('ignores spacing and case', () => {
    expect(normalizeBeneficiaryAccount('de00 1234 5678 0000 0000 00')).toBe('DE00123456780000000000');
  });
});

describe('matchBusinessByBeneficiary', () => {
  const businesses = [
    business('law', 'Muster Rechtsanwälte PartG mbB'),
    business('cloud', 'Example Cloud Inc', { phrases: ['EXAMPLE CLOUD'] }),
    business('cloud-eu', 'Example Cloud Europe GmbH'),
  ];

  it('prefers an earlier transfer to the same account', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('Someone Else Ltd', 'DE00 1234 5678 0000 0000 00'),
        [history('law', { beneficiary_account: 'DE00123456780000000000' })],
        businesses,
      ),
    ).toEqual({ businessId: 'law', reason: 'ACCOUNT_HISTORY' });
  });

  it('skips an account that earlier transfers gave different counterparties', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('Muster Rechtsanwaelte PartG mbB', 'DE00123456780000000000'),
        [
          history('law', { beneficiary_account: 'DE00123456780000000000' }),
          history('cloud', { beneficiary_account: 'DE00123456780000000000' }),
        ],
        businesses,
      ),
    ).toEqual({ businessId: 'law', reason: 'NAME' });
  });

  it('uses the saved beneficiary when the account is new', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('Renamed Supplier', 'GB00NEW', 'SUPPLIER 1'),
        [history('cloud-eu', { beneficiary_id: 'SUPPLIER 1', beneficiary_account: 'GB00OLD' })],
        businesses,
      ),
    ).toEqual({ businessId: 'cloud-eu', reason: 'SAVED_BENEFICIARY_HISTORY' });
  });

  it('uses an earlier transfer to a beneficiary of the same name', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('A Freelancer'),
        [history('cloud', { beneficiary_name: 'A FREELANCER' })],
        businesses,
      ),
    ).toEqual({ businessId: 'cloud', reason: 'NAME_HISTORY' });
  });

  it('matches the business name across transliteration and legal forms', () => {
    expect(
      matchBusinessByBeneficiary(beneficiary('MUSTER RECHTSANWAELTE PARTG MBB'), [], businesses),
    ).toEqual({ businessId: 'law', reason: 'NAME' });
  });

  it('matches the Hebrew name too', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('ספק לדוגמה'),
        [],
        [business('heb', 'Example Supplier', null, 'ספק לדוגמה')],
      ),
    ).toEqual({ businessId: 'heb', reason: 'NAME' });
  });

  it('falls back to a suggestion phrase, as whole words', () => {
    expect(
      matchBusinessByBeneficiary(beneficiary('EXAMPLE CLOUD, INC.'), [], [businesses[1]]),
    ).toEqual({ businessId: 'cloud', reason: 'NAME' });
    expect(
      matchBusinessByBeneficiary(beneficiary('EXAMPLE CLOUD SERVICES'), [], businesses),
    ).toEqual({ businessId: 'cloud', reason: 'PHRASE' });
    expect(
      matchBusinessByBeneficiary(beneficiary('EXAMPLECLOUDS LLC'), [], businesses),
    ).toBeNull();
  });

  it('prefers the higher-priority phrase', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('ACME WIDGETS'),
        [],
        [
          business('a', 'A', { phrases: ['ACME'], priority: 1 }),
          business('b', 'B', { phrases: ['WIDGETS'], priority: 5 }),
        ],
      ),
    ).toEqual({ businessId: 'b', reason: 'PHRASE' });
  });

  it('does not guess between two businesses of the same name', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('Twin Ltd'),
        [],
        [business('one', 'Twin Ltd'), business('two', 'TWIN LIMITED')],
      ),
    ).toBeNull();
  });

  it('ignores phrases too short to be distinctive', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('AB CONSULTING'),
        [],
        [business('x', 'X', { phrases: ['AB'] })],
      ),
    ).toBeNull();
  });

  it('returns null without a usable name or history', () => {
    expect(matchBusinessByBeneficiary(beneficiary(null), [], businesses)).toBeNull();
  });
});

describe('matchBusinessByBeneficiary — saved beneficiaries', () => {
  const saved = (businessId: string, beneficiaryId: string, account: string | null = null) => ({
    beneficiary_id: beneficiaryId,
    beneficiary_account: account,
    business_id: businessId,
  });

  it('takes the business set on the saved beneficiary over any history', () => {
    expect(
      matchBusinessByBeneficiary(
        beneficiary('Example Supplier', 'DE00 1234', '000123'),
        [history('from-history', { beneficiary_account: 'DE001234' })],
        [],
        [saved('from-saved', '123')],
      ),
    ).toEqual({ businessId: 'from-saved', reason: 'SAVED_BENEFICIARY' });
  });

  it('finds the saved beneficiary by account when the order names no id', () => {
    expect(
      matchBusinessByBeneficiary(beneficiary('Example Supplier', 'de00 1234'), [], [], [
        saved('from-saved', '999', 'DE001234'),
      ]),
    ).toEqual({ businessId: 'from-saved', reason: 'SAVED_BENEFICIARY' });
  });

  it('falls through when saved beneficiaries disagree', () => {
    expect(
      matchBusinessByBeneficiary(beneficiary('Unknown', null, '7'), [], [], [
        saved('a', '7'),
        saved('b', '007'),
      ]),
    ).toBeNull();
  });
});
