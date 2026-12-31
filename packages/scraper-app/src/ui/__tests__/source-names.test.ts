import { describe, expect, it } from 'vitest';
import type { VaultAccount } from '../lib/api.js';
import {
  accountName,
  findAccount,
  sortSources,
  sourceDetail,
  sourceName,
} from '../lib/sources.js';
import type { SourceConfig } from '../lib/source-types.js';

const MAX: SourceConfig = { id: 'b', type: 'max', username: 'someone', password: 'p' };
const LEUMI: SourceConfig = { id: 'c', type: 'leumi', username: 'someone', password: 'p' };
// An invented identity number.
const ISRACARD: SourceConfig = {
  id: 'a',
  type: 'isracard',
  nickname: 'Office cards',
  ownerId: '000001234',
  password: 'p',
  last6Digits: '000000',
};

const account = (sourceType: VaultAccount['sourceType'], accountNumber: string): VaultAccount => ({
  id: `${sourceType}-${accountNumber}`,
  sourceId: 'another-login',
  sourceType,
  accountNumber,
  status: 'pending',
});

describe('names of sources and accounts', () => {
  it('calls a source by its nickname, or by its bank', () => {
    expect([ISRACARD, MAX].map(sourceName)).toEqual(['Office cards', 'Max']);
  });

  it('tells which login it is, without showing a whole identity number', () => {
    expect([ISRACARD, MAX].map(sourceDetail)).toEqual([
      'Isracard · ID ending 1234',
      'someone',
    ]);
  });

  it('keeps the sources in one order', () => {
    const second = { ...MAX, id: 'z' };
    expect(sortSources([second, MAX, ISRACARD]).map(({ id }) => id)).toEqual(['a', 'b', 'z']);
  });

  it('calls a card by its last digits, and a bank account by its branch and number', () => {
    expect(accountName(account('leumi-credit-card', '1111'))).toBe('Card 1111');
    expect(accountName({ ...account('poalim', '600-100001'), branchNumber: '600' })).toBe(
      '600-100001',
    );
    expect(accountName({ ...account('poalim', '100001'), branchNumber: '600' })).toBe('600-100001');
    expect(accountName(account('payoneer', '100001'))).toBe('100001');
  });
});

describe('findAccount', () => {
  const accounts = [account('max', '1111'), account('leumi-credit-card', '1111')];

  it('finds the account of the bank a source reads, whichever login added it', () => {
    expect(findAccount(accounts, MAX, '1111')?.sourceType).toBe('max');
    // The cards of a Leumi login are kept apart from its bank accounts.
    expect(findAccount(accounts, LEUMI, '1111')?.sourceType).toBe('leumi-credit-card');
    expect(findAccount(accounts, MAX, '2222')).toBeUndefined();
    expect(findAccount(null, MAX, '1111')).toBeUndefined();
  });
});
