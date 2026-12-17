import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  bankFeedAccountMappingKey,
  bankFeedRangeError,
  bankName,
  looksLikeCardNumber,
  passesLuhn,
  toBankFeedAccount,
  toBankFeedTransaction,
  toNetSuiteDateTime,
} from '../bank-feed.helper.js';

describe('passesLuhn', () => {
  it('accepts a valid card number and rejects a changed digit', () => {
    expect(passesLuhn('4111111111111111')).toBe(true);
    expect(passesLuhn('4111111111111112')).toBe(false);
  });
});

describe('looksLikeCardNumber', () => {
  it('reads only the digits, as NetSuite does', () => {
    expect(looksLikeCardNumber('4111-1111-1111-1111')).toBe(true);
  });

  it('ignores digit strings shorter than 13 or longer than 20', () => {
    expect(looksLikeCardNumber('410915-ILS')).toBe(false);
    expect(looksLikeCardNumber('0'.repeat(21))).toBe(false);
  });
});

describe('bankFeedAccountMappingKey', () => {
  it('joins the account number and currency', () => {
    expect(bankFeedAccountMappingKey('410915', 'ILS')).toBe('410915-ILS');
  });

  it('pads a key NetSuite would take for a card number past the 20 digits it checks', () => {
    const key = bankFeedAccountMappingKey('4111111111111111', 'USD');
    expect(key).toBe('000004111111111111111-USD');
    expect(looksLikeCardNumber(key)).toBe(false);
  });
});

describe('toNetSuiteDateTime', () => {
  it('drops the zone and the fractions', () => {
    expect(toNetSuiteDateTime(new Date('2026-12-17T08:30:12.345Z'))).toBe('2026-12-17T08:30:12');
  });
});

describe('bankName', () => {
  it('names Israeli banks by their code and falls back to the code', () => {
    expect(bankName(12)).toBe('Bank Hapoalim');
    expect(bankName(99)).toBe('Bank 99');
    expect(bankName(null)).toBe('Bank');
  });
});

describe('toBankFeedAccount', () => {
  it('builds the account NetSuite lists for linking', () => {
    expect(
      toBankFeedAccount({
        financial_account_id: 'fa-1',
        account_number: '410915',
        account_name: 'Main',
        bank_number: 12,
        branch_number: 608,
        currency: 'USD',
        last_imported_at: new Date('2026-12-16T05:00:00Z'),
      }),
    ).toEqual({
      id: '410915-USD',
      accountMappingKey: '410915-USD',
      displayName: 'Main 608-410915 USD',
      accountType: 'BANK',
      currency: 'USD',
      groupName: 'Bank Hapoalim',
      lastUpdated: '2026-12-16T05:00:00',
      financialAccountId: 'fa-1',
    });
  });

  it('falls back to the bank name when the account has none', () => {
    const account = toBankFeedAccount({
      financial_account_id: 'fa-1',
      account_number: '410915',
      account_name: ' ',
      bank_number: 10,
      branch_number: null,
      currency: 'ILS',
      last_imported_at: new Date('2026-12-16T05:00:00Z'),
    });
    expect(account.displayName).toBe('Bank Leumi 410915 ILS');
  });
});

describe('toBankFeedTransaction', () => {
  const row = {
    id: 't-1',
    event_date: '2026-12-01' as TimelessDateString,
    amount: '-120.50',
    is_fee: false,
    source_description: ' Transfer ',
    source_reference: '12345',
    counterparty_name: 'Acme Ltd',
  };

  it('keeps the sign and calls money out a debit', () => {
    expect(toBankFeedTransaction(row)).toEqual({
      id: 't-1',
      date: '2026-12-01',
      amount: -120.5,
      transactionTypeCode: 'DEBIT',
      payee: 'Acme Ltd',
      memo: 'Transfer',
      reference: '12345',
    });
  });

  it('calls money in a credit and a fee a fee', () => {
    expect(toBankFeedTransaction({ ...row, amount: '300' }).transactionTypeCode).toBe('CREDIT');
    expect(toBankFeedTransaction({ ...row, is_fee: true }).transactionTypeCode).toBe('FEE');
  });

  it('sends empty texts as null', () => {
    const transaction = toBankFeedTransaction({
      ...row,
      source_description: '',
      source_reference: null,
      counterparty_name: null,
    });
    expect(transaction).toMatchObject({ payee: null, memo: null, reference: null });
  });
});

describe('bankFeedRangeError', () => {
  it('accepts a range of up to 366 days', () => {
    expect(bankFeedRangeError('2026-01-01', '2026-12-31')).toBeNull();
    expect(bankFeedRangeError('2024-01-01', '2024-12-31')).toBeNull();
  });

  it('refuses a reversed or longer range', () => {
    expect(bankFeedRangeError('2026-02-01', '2026-01-01')).toBe(
      'The start date is after the end date',
    );
    expect(bankFeedRangeError('2025-01-01', '2026-01-02')).toBe(
      'The date range is longer than 366 days',
    );
  });
});
