import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  bankFeedAccountMappingKey,
  bankFileRangeProblem,
  bankName,
  lastUpdatedFor,
  looksLikeCardNumber,
  passesLuhn,
  toBankFeedAccounts,
  toBankFeedTransaction,
  type BankFeedAccountRow,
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
    expect(looksLikeCardNumber('123456-ILS')).toBe(false);
    expect(looksLikeCardNumber('0'.repeat(21))).toBe(false);
  });
});

describe('bankFeedAccountMappingKey', () => {
  it('joins the account number and currency', () => {
    expect(bankFeedAccountMappingKey('123456', 'ILS')).toBe('123456-ILS');
  });

  it('pads a key NetSuite would take for a card number past the 20 digits it checks', () => {
    const key = bankFeedAccountMappingKey('4111111111111111', 'USD');
    expect(key).toBe('000004111111111111111-USD');
    expect(looksLikeCardNumber(key)).toBe(false);
  });
});

describe('bankName', () => {
  it('names Israeli banks by their code and falls back to the code', () => {
    expect(bankName(12)).toBe('Bank Hapoalim');
    expect(bankName(99)).toBe('Bank 99');
    expect(bankName(null)).toBe('Bank');
  });
});

describe('toBankFeedAccounts', () => {
  const bank: BankFeedAccountRow = {
    financial_account_id: 'fa-1',
    account_type: 'BANK_ACCOUNT',
    account_number: '123456',
    account_name: 'Main',
    bank_number: 12,
    branch_number: 100,
    currency: 'USD',
    source_origin: 'POALIM',
    first_imported_at: new Date('2026-01-01T05:00:00Z'),
    // after midnight in Israel, so NetSuite has to ask for the 17th
    last_imported_at: new Date('2026-12-16T22:30:00Z'),
  };
  const card: BankFeedAccountRow = {
    ...bank,
    financial_account_id: '019b0000-0000-7000-8000-00000000aa01',
    account_type: 'CREDIT_CARD',
    account_number: '4111111111111111',
    account_name: null,
    bank_number: null,
    branch_number: null,
    currency: 'ILS',
    source_origin: 'ISRACARD',
  };

  it('builds the account NetSuite lists for linking', () => {
    expect(toBankFeedAccounts([bank])[0]).toEqual({
      id: '123456-USD',
      accountMappingKey: '123456-USD',
      displayName: 'Main 100-123456 USD',
      accountType: 'BANK',
      currency: 'USD',
      groupName: 'Bank Hapoalim',
      lastUpdated: '2026-12-17T00:30:00',
      lastImportedAt: bank.last_imported_at,
      financialAccountId: 'fa-1',
    });
  });

  it('falls back to the bank name when the account has none', () => {
    const [account] = toBankFeedAccounts([
      { ...bank, account_name: ' ', bank_number: 10, branch_number: null, currency: 'ILS' },
    ]);
    expect(account!.displayName).toBe('Bank Leumi 123456 ILS');
  });

  it('offers a card under its issuer, by its last four digits only', () => {
    expect(toBankFeedAccounts([card])[0]).toMatchObject({
      accountMappingKey: 'card-1111-ILS',
      displayName: 'Isracard 1111 ILS',
      accountType: 'CREDIT_CARD',
      groupName: 'Isracard',
    });
  });

  it('tells two cards with the same last digits apart, and leaves the older key as it was', () => {
    const newer = {
      ...card,
      financial_account_id: '019b0000-0000-7000-8000-00000000bb02',
      account_number: '5555555555551111',
      first_imported_at: new Date('2026-06-01T05:00:00Z'),
    };
    // whichever comes first, and only in the currency they share
    const [second, first, inDollars] = toBankFeedAccounts([
      newer,
      card,
      { ...newer, currency: 'USD' },
    ]);
    expect(first).toMatchObject({
      accountMappingKey: 'card-1111-ILS',
      displayName: 'Isracard 1111 ILS',
    });
    expect(second).toMatchObject({
      accountMappingKey: 'card-1111-ILS-00bb02',
      displayName: 'Isracard 1111 ILS (00bb02)',
      financialAccountId: newer.financial_account_id,
    });
    expect(inDollars!.accountMappingKey).toBe('card-1111-USD');
  });

  it('never makes a key that NetSuite takes for a card number', () => {
    const atAnotherBank = {
      ...bank,
      // with the account number, 16 digits that pass the check of a card number
      financial_account_id: 'fa-000000000009',
      account_number: '4111111111',
    };
    const [, second] = toBankFeedAccounts([
      { ...atAnotherBank, financial_account_id: 'fa-0' },
      atAnotherBank,
    ]);
    expect(looksLikeCardNumber('4111111111-USD-000009')).toBe(true);
    expect(second!.accountMappingKey).toBe('000004111111111-USD-000009');
    expect(looksLikeCardNumber(second!.accountMappingKey)).toBe(false);
  });
});

describe('lastUpdatedFor', () => {
  // six in the evening of the 16th in Israel, and it is half past nine now
  const account = { lastImportedAt: new Date('2026-12-16T16:00:00Z') };
  const now = new Date('2026-12-16T19:30:00Z');
  const aDayLater = new Date('2026-12-17T19:30:00Z');
  const read = (to_date: string, last_read_at: string) => ({
    to_date: to_date as TimelessDateString,
    last_read_at: new Date(last_read_at),
  });
  const before = '2026-12-16T09:00:00Z';
  const after = '2026-12-16T17:00:00Z';

  it('is now, so that NetSuite asks again after an import that failed', () => {
    expect(lastUpdatedFor(account, undefined, now)).toBe('2026-12-16T21:30:00');
    expect(lastUpdatedFor(account, read('2026-12-15', before), now)).toBe('2026-12-16T21:30:00');
    expect(lastUpdatedFor(account, read('2026-12-16', after), now)).toBe('2026-12-16T21:30:00');
    const later = new Date('2026-12-20T04:00:00Z');
    expect(lastUpdatedFor(account, read('2026-12-17', after), later)).toBe('2026-12-20T06:00:00');
  });

  it('goes by the day in Israel, where the banks are', () => {
    const midnight = new Date('2026-12-16T22:30:00Z');
    expect(lastUpdatedFor(account, undefined, midnight)).toBe('2026-12-17T00:30:00');
    expect(lastUpdatedFor(account, read('2026-12-17', before), midnight)).toBe(
      '2026-12-18T00:00:00',
    );
  });

  it('is the next day when lines came later on the day NetSuite last asked for', () => {
    expect(lastUpdatedFor(account, read('2026-12-16', before), now)).toBe('2026-12-17T00:00:00');
  });

  it('is never later than tomorrow, which NetSuite may have asked for already', () => {
    expect(lastUpdatedFor(account, read('2026-12-17', before), now)).toBe('2026-12-17T00:00:00');
    expect(lastUpdatedFor(account, read('2026-12-17', before), aDayLater)).toBe(
      '2026-12-18T00:00:00',
    );
  });

  it('is never earlier than what NetSuite was told last', () => {
    expect(lastUpdatedFor(account, read('2026-12-17', after), now)).toBe('2026-12-17T00:00:00');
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
    invoice_numbers: [],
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
      customerName: null,
      customerId: null,
      invoiceNumbers: [],
    });
  });

  it('says who paid, and which invoices', () => {
    const receipt = { ...row, amount: '300' };
    const hint = {
      entity: { id: '55', name: 'Acme (US)', isCustomer: true },
      invoiceNumber: 'INV7',
      document: null,
    };
    expect(toBankFeedTransaction(receipt)).toMatchObject({
      customerName: 'Acme Ltd',
      customerId: null,
      invoiceNumbers: [],
    });
    expect(toBankFeedTransaction(receipt, { hint })).toMatchObject({
      memo: 'Transfer',
      customerName: 'Acme (US)',
      customerId: '55',
      invoiceNumbers: ['INV7'],
    });
    expect(
      toBankFeedTransaction({ ...receipt, invoice_numbers: ['20', '21'] }, { hint }).invoiceNumbers,
    ).toEqual(['20', '21']);
  });

  it('names the order or the bill after the words of the bank', () => {
    const order = {
      entity: { id: '55', name: 'Acme (US)', isCustomer: true },
      invoiceNumber: null,
      document: 'Sales order SO7',
    };
    expect(toBankFeedTransaction({ ...row, amount: '300' }, { hint: order })).toMatchObject({
      payee: 'Acme Ltd',
      memo: 'Transfer - Sales order SO7',
      customerId: '55',
      invoiceNumbers: [],
    });
    const bill = {
      entity: { id: '70', name: 'Example Rentals', isCustomer: false },
      invoiceNumber: null,
      document: 'Bill 88 of Example Rentals',
    };
    expect(
      toBankFeedTransaction(
        { ...row, source_description: null, counterparty_name: null },
        { hint: bill },
      ),
    ).toMatchObject({
      payee: 'Example Rentals',
      memo: 'Bill 88 of Example Rentals',
      customerName: null,
      customerId: null,
    });
  });

  it('calls money in a credit and a fee a fee', () => {
    expect(toBankFeedTransaction({ ...row, amount: '300' }).transactionTypeCode).toBe('CREDIT');
    expect(toBankFeedTransaction({ ...row, is_fee: true }).transactionTypeCode).toBe('FEE');
  });

  it('takes the merchant of a card line from its words until the business is known', () => {
    const purchase = { ...row, source_description: ' Example Cafe ', counterparty_name: null };
    expect(toBankFeedTransaction(purchase, { isCard: true })).toMatchObject({
      payee: 'Example Cafe',
      memo: 'Example Cafe',
    });
    expect(toBankFeedTransaction(purchase).payee).toBeNull();
    expect(toBankFeedTransaction(row, { isCard: true }).payee).toBe('Acme Ltd');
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

describe('bankFileRangeProblem', () => {
  it('accepts a range of up to 366 days', () => {
    expect(bankFileRangeProblem('2026-01-01', '2026-12-31')).toBeNull();
    expect(bankFileRangeProblem('2024-01-01', '2024-12-31')).toBeNull();
  });

  it('refuses a reversed or longer range', () => {
    expect(bankFileRangeProblem('2026-02-01', '2026-01-01')).toBe(
      'The start date is after the end date',
    );
    expect(bankFileRangeProblem('2025-01-01', '2026-01-02')).toBe(
      'The date range is longer than 366 days',
    );
  });
});
