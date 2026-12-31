import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { BankFeedTransaction } from '../bank-feed.helper.js';
import { bankStatementCsv } from '../bank-statement-csv.helper.js';

const transaction: BankFeedTransaction = {
  id: 't-1',
  date: '2026-12-01' as TimelessDateString,
  amount: -120.5,
  transactionTypeCode: 'DEBIT',
  payee: 'Acme Ltd',
  memo: 'Transfer',
  reference: '12345',
  customerName: null,
  customerId: null,
  invoiceNumbers: [],
};

const rowsOf = (...transactions: BankFeedTransaction[]) =>
  bankStatementCsv(transactions).split('\r\n').slice(1, -1);

describe('bankStatementCsv', () => {
  it('has the headings of the template, after the mark that says it is UTF-8', () => {
    expect(bankStatementCsv([])).toBe(
      '\uFEFFDate (MM/DD/YYYY),Payer/Payee Name,Transaction Id,Transaction Type,Amount,Memo,NS Internal Customer Id,NS Customer Name,Invoice Number(s)\r\n',
    );
  });

  it('writes a payment and a receipt', () => {
    expect(
      rowsOf(transaction, {
        ...transaction,
        amount: 1170,
        transactionTypeCode: 'CREDIT',
        customerName: 'Example Shoes',
        customerId: '55',
        invoiceNumbers: ['INV7', 'INV8'],
      }),
    ).toEqual([
      '12/01/2026,Acme Ltd,12345,DEBIT,-120.50,Transfer,,,',
      '12/01/2026,Acme Ltd,12345,CREDIT,1170.00,Transfer,55,Example Shoes,"INV7,INV8"',
    ]);
  });

  it('leaves out what the template refuses, and starts no field like a formula', () => {
    expect(
      rowsOf({ ...transaction, payee: '=Acme, "Tel_Aviv"; Ltd', memo: 'line\none' })[0],
    ).toBe('12/01/2026,Acme Tel Aviv Ltd,12345,DEBIT,-120.50,line one,,,');
  });

  it('fills the fields the template requires', () => {
    const bare = { ...transaction, payee: null, reference: null };
    expect(rowsOf(bare, { ...bare, memo: null })).toEqual([
      '12/01/2026,Transfer,t-1,DEBIT,-120.50,Transfer,,,',
      '12/01/2026,Unknown,t-1,DEBIT,-120.50,,,,',
    ]);
  });

  it('cuts a name by its bytes, since a Hebrew letter counts as two', () => {
    const [row] = rowsOf({ ...transaction, payee: 'א'.repeat(60) });
    expect(row!.split(',')[1]).toBe('א'.repeat(35));
  });
});
