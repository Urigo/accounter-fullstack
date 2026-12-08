import { describe, expect, it } from 'vitest';
import {
  accountsNotSetUpError,
  findMissingAccounts,
  isracardAmexLooksUpCard,
  leumiAccountSetup,
  poalimSwiftLooksUpAccount,
  type AccountSetupRule,
  type StoredAccount,
} from '../account-setup.helper.js';

const OWNER = '00000000-0000-0000-0000-00000000000a';
const OTHER_OWNER = '00000000-0000-0000-0000-00000000000b';

function stored(overrides: Partial<StoredAccount> = {}): StoredAccount {
  return {
    account_number: '123456',
    type: 'BANK_ACCOUNT',
    owner: OWNER,
    owner_id: OWNER,
    bank_number: 12,
    branch_number: 532,
    ...overrides,
  };
}

const poalim: AccountSetupRule = { source: 'Poalim', kind: 'bank' };

describe('findMissingAccounts', () => {
  it('accepts an account set up with the same bank and branch', () => {
    expect(
      findMissingAccounts(
        [{ number: '123456', bankNumber: 12, branchNumber: 532 }],
        [stored()],
        poalim,
      ),
    ).toEqual([]);
  });

  it('reports an account with no row, and a null number, as not set up', () => {
    expect(
      findMissingAccounts([{ number: '999' }, { number: null }], [stored()], poalim),
    ).toEqual([
      { accountNumber: '999', reason: 'NOT_SET_UP' },
      { accountNumber: null, reason: 'NOT_SET_UP' },
    ]);
  });

  it('reports each account once', () => {
    expect(
      findMissingAccounts([{ number: '999' }, { number: '999' }], [], poalim),
    ).toHaveLength(1);
  });

  it('checks no bank details when the upload gives no bank number', () => {
    expect(
      findMissingAccounts(
        [{ number: '123456' }],
        [stored({ bank_number: null, branch_number: null })],
        poalim,
      ),
    ).toEqual([]);
  });

  it('reports an account without bank details', () => {
    expect(
      findMissingAccounts(
        [{ number: '123456', bankNumber: 12, branchNumber: 532 }],
        [stored({ bank_number: null, branch_number: null })],
        poalim,
      ),
    ).toEqual([
      { accountNumber: '123456', bankNumber: 12, branchNumber: 532, reason: 'NO_BANK_DETAILS' },
    ]);
  });

  it('reports a different branch, naming the one set up', () => {
    expect(
      findMissingAccounts(
        [{ number: '123456', bankNumber: 12, branchNumber: 600 }],
        [stored()],
        poalim,
      ),
    ).toEqual([
      {
        accountNumber: '123456',
        bankNumber: 12,
        branchNumber: 600,
        reason: 'BANK_BRANCH_MISMATCH',
        setUpAs: [{ bankNumber: 12, branchNumber: 532 }],
      },
    ]);
  });

  it('compares only the bank when the upload gives no branch', () => {
    const rule: AccountSetupRule = { source: 'Discount', kind: 'bank' };
    expect(findMissingAccounts([{ number: '123456', bankNumber: 12 }], [stored()], rule)).toEqual(
      [],
    );
    expect(
      findMissingAccounts([{ number: '123456', bankNumber: 11 }], [stored()], rule),
    ).toMatchObject([{ reason: 'BANK_BRANCH_MISMATCH' }]);
  });

  it('accepts when any of several same-numbered accounts matches', () => {
    expect(
      findMissingAccounts(
        [{ number: '123456', bankNumber: 12, branchNumber: 600 }],
        [stored(), stored({ branch_number: 600 })],
        poalim,
      ),
    ).toEqual([]);
  });

  it('applies the type, owner and legacy-owner conditions of the trigger', () => {
    const card = stored({ type: 'CREDIT_CARD', bank_number: null, branch_number: null });
    expect(
      findMissingAccounts([{ number: '123456' }], [card], { ...poalim, type: 'BANK_ACCOUNT' }),
    ).toMatchObject([{ reason: 'NOT_SET_UP' }]);
    expect(findMissingAccounts([{ number: '123456' }], [card], poalim)).toEqual([]);

    expect(
      findMissingAccounts([{ number: '123456' }], [stored({ owner_id: OTHER_OWNER })], {
        ...poalim,
        ownerId: OWNER,
      }),
    ).toMatchObject([{ reason: 'NOT_SET_UP' }]);

    expect(
      findMissingAccounts([{ number: '123456' }], [stored({ owner: null })], {
        ...poalim,
        legacyOwner: 'not-null',
      }),
    ).toMatchObject([{ reason: 'NOT_SET_UP' }]);

    expect(
      findMissingAccounts([{ number: '123456' }], [stored({ owner: OTHER_OWNER })], {
        ...poalim,
        legacyOwner: { equals: OWNER },
      }),
    ).toMatchObject([{ reason: 'NOT_SET_UP' }]);
  });
});

describe('accountsNotSetUpError', () => {
  it('keeps the Leumi wording for one missing account or card', () => {
    const leumi: AccountSetupRule = { source: 'Leumi', kind: 'bank' };
    expect(accountsNotSetUpError(leumi, [{ accountNumber: '111', reason: 'NOT_SET_UP' }]).message).toBe(
      'Leumi account 111 is not set up in Accounter for this business. Add it as a bank account, then run the scrape again.',
    );
    expect(
      accountsNotSetUpError({ ...leumi, kind: 'card' }, [
        { accountNumber: '3333', reason: 'NOT_SET_UP' },
      ]).message,
    ).toBe(
      'Leumi card ending 3333 is not set up in Accounter for this business. Add it as a credit card, then run the scrape again.',
    );
  });

  it('names every missing account, grouped by what is wrong', () => {
    const error = accountsNotSetUpError(poalim, [
      { accountNumber: '1', bankNumber: 12, branchNumber: 532, reason: 'NOT_SET_UP' },
      { accountNumber: '2', bankNumber: 12, branchNumber: 532, reason: 'NOT_SET_UP' },
      { accountNumber: '3', bankNumber: 12, branchNumber: 532, reason: 'NO_BANK_DETAILS' },
      {
        accountNumber: '4',
        bankNumber: 12,
        branchNumber: 600,
        reason: 'BANK_BRANCH_MISMATCH',
        setUpAs: [{ bankNumber: 12, branchNumber: 532 }],
      },
    ]);
    expect(error.message).toBe(
      'Poalim accounts 12-532-1, 12-532-2 are not set up in Accounter for this business. Add them as a bank account, then run the scrape again. ' +
        'Poalim account 12-532-3 is set up in Accounter without bank details. Add its bank and branch numbers, then run the scrape again. ' +
        'Poalim account 12-600-4 (set up as bank-branch 12-532) is set up in Accounter under a different bank or branch. Correct its bank details, then run the scrape again.',
    );
    expect(error.extensions).toMatchObject({
      code: 'ACCOUNT_NOT_SET_UP',
      accountNumbers: ['1', '2', '3', '4'],
    });
  });

  it('carries the account type to create and the business, for a client that links to the form', () => {
    const businessId = '00000000-0000-0000-0000-0000000000aa';
    const missing = [{ accountNumber: '1', reason: 'NOT_SET_UP' as const }];
    expect(accountsNotSetUpError(poalim, missing, businessId).extensions).toMatchObject({
      accountType: 'BANK_ACCOUNT',
      businessId,
    });
    expect(
      accountsNotSetUpError({ source: 'Cal', kind: 'card' }, missing, businessId).extensions,
    ).toMatchObject({ accountType: 'CREDIT_CARD' });
    expect(
      accountsNotSetUpError({ source: 'X', kind: 'bank', type: 'FOREIGN_SECURITIES' }, missing)
        .extensions,
    ).toMatchObject({ accountType: 'FOREIGN_SECURITIES' });
    // Without a business (no auth context), the extension is left out rather than null.
    expect(accountsNotSetUpError(poalim, missing).extensions).not.toHaveProperty('businessId');
  });

  it('leaves a missing number out of accountNumbers', () => {
    const error = accountsNotSetUpError(poalim, [{ accountNumber: null, reason: 'NOT_SET_UP' }]);
    expect(error.message).toContain('(no account number)');
    expect(error.extensions['accountNumbers']).toEqual([]);
  });
});

describe('leumiAccountSetup', () => {
  it('matches bank accounts on Leumi bank details, and cards on number and type only', () => {
    expect(leumiAccountSetup('BANK_ACCOUNT', OWNER, ['111'])).toEqual({
      rule: { source: 'Leumi', kind: 'bank', type: 'BANK_ACCOUNT', ownerId: OWNER },
      refs: [{ number: '111', bankNumber: 10 }],
    });
    expect(leumiAccountSetup('CREDIT_CARD', OWNER, ['1234'])).toEqual({
      rule: { source: 'Leumi', kind: 'card', type: 'CREDIT_CARD', ownerId: OWNER },
      refs: [{ number: '1234' }],
    });
  });
});

describe('isracardAmexLooksUpCard', () => {
  it('looks up an ordinary row, and one with no names', () => {
    expect(isracardAmexLooksUpCard({ supplierName: 'Coffee', paymentSum: '12.00' })).toBe(true);
    expect(isracardAmexLooksUpCard({})).toBe(true);
  });

  it('skips daily totals and cash-advance fees', () => {
    expect(isracardAmexLooksUpCard({ fullSupplierNameOutbound: 'TOTAL FOR DATE' })).toBe(false);
    expect(isracardAmexLooksUpCard({ fullSupplierNameOutbound: 'CASH ADVANCE FEE' })).toBe(false);
    expect(isracardAmexLooksUpCard({ fullSupplierNameOutbound: 'AMAZON' })).toBe(true);
  });

  it('skips the charge totals, exactly as the trigger spells them', () => {
    expect(isracardAmexLooksUpCard({ supplierName: 'סך חיוב בש"ח:' })).toBe(false);
    expect(isracardAmexLooksUpCard({ supplierName: 'סך חיוב  ב-$:' })).toBe(false);
    expect(isracardAmexLooksUpCard({ supplierName: 'סך חיוב ב-$:' })).toBe(true);
  });

  it('skips a card fee only when it is zero', () => {
    expect(isracardAmexLooksUpCard({ supplierName: 'דמי כרטיס הנחה', paymentSum: '0.00' })).toBe(
      false,
    );
    expect(isracardAmexLooksUpCard({ supplierName: 'פועלים- דמי כרט', paymentSum: '0' })).toBe(
      false,
    );
    expect(isracardAmexLooksUpCard({ supplierName: 'דמי כרטיס הנחה', paymentSum: '9.90' })).toBe(
      true,
    );
  });

  it('compares the card fee as the numeric(8,2) column stores it, rounded to two places', () => {
    const fee = (paymentSum: unknown) =>
      isracardAmexLooksUpCard({ supplierName: 'דמי כרטיס הנחה', paymentSum });
    expect(fee('0.004')).toBe(false);
    expect(fee(-0.004)).toBe(false);
    expect(fee(1e-7)).toBe(false);
    expect(fee('0.005')).toBe(true);
    expect(fee(0.01)).toBe(true);
  });

  it('skips a card fee with no amount, as SQL NULL makes the condition NULL', () => {
    expect(isracardAmexLooksUpCard({ supplierName: 'דמי כרטיס הנחה', paymentSum: null })).toBe(
      false,
    );
  });
});

describe('poalimSwiftLooksUpAccount', () => {
  const swift = (fields33B: string | null, field32A: string | null, field36: string | null = null) =>
    poalimSwiftLooksUpAccount({
      swiftCurrencyInstructedAmount33B: fields33B,
      swiftValueDateCurrencyAmount32A: field32A,
      swiftExchangeRate36: field36,
    });

  it('looks up a transfer whose fee is zero or more', () => {
    expect(swift('USD1000,00', '240115USD990,00')).toBe(true);
    expect(swift('USD1000,00', '240115USD1000,00')).toBe(true);
  });

  it('skips a transfer whose fee is negative', () => {
    expect(swift('USD1000,00', '240115USD1000,01')).toBe(false);
  });

  it('uses the value-date amount alone when there is no instructed amount', () => {
    expect(swift(' ', '240115USD990,00')).toBe(true);
    expect(swift(null, '240115USD990,00')).toBe(true);
  });

  it('skips a transfer with no value-date amount, whose fee is NULL', () => {
    expect(swift('USD1000,00', ' ')).toBe(false);
    expect(swift('USD1000,00', null)).toBe(false);
  });

  it('converts an instructed amount in another currency, rounding half away from zero', () => {
    // 100.00 × 3.65005 = 365.005 → 365.01
    expect(swift('USD100,00', '240115ILS365,01', '3,65005')).toBe(true);
    expect(swift('USD100,00', '240115ILS365,02', '3,65005')).toBe(false);
    // 100.00 × 3.65004 = 365.004 → 365.00
    expect(swift('USD100,00', '240115ILS365,01', '3,65004')).toBe(false);
  });

  it('skips rows the trigger raises on', () => {
    expect(swift('USD100,00', '240115ILS365,00')).toBe(false); // two currencies, no rate
    expect(swift('USDabc', '240115USD1,00')).toBe(false);
    expect(swift('', '240115USD1,00')).toBe(false);
    expect(swift('USD1,00', '240115USD1,00', 'x')).toBe(false);
  });
});
