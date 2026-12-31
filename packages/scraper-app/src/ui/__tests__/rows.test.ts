import { describe, expect, it } from 'vitest';
import type { ChangedTransaction, TxnType } from '../../shared/ws-protocol.js';
import {
  countNewTransactions,
  fieldLabel,
  fieldValue,
  groupChangedRows,
  newRowsOf,
} from '../lib/rows.js';
import type { TaskState } from '../lib/ws.js';

const STATE: TaskState = {
  status: 'done',
  inserted: 6,
  skipped: 0,
  businesses: [
    { id: 'biz-1', name: 'Example Ltd', inserted: 4, skipped: 0 },
    { id: 'biz-2', name: 'Private Ltd', inserted: 2, skipped: 0 },
  ],
  insertedTransactions: [
    { id: 'no-date', businessId: 'biz-1' },
    { id: 'older', date: '01/12/2026', businessId: 'biz-1' },
    { id: 'newer', date: '20261215', businessId: 'biz-1' },
    { id: 'fund', txnType: 'securitiesInfo', businessId: 'biz-1' },
    { id: 'day-total', description: 'TOTAL  FOR DATE ', businessId: 'biz-2' },
    { id: 'bill-total', description: 'סך חיוב בש"ח:', businessId: 'biz-2' },
  ],
};

describe('newRowsOf', () => {
  it('keeps what is no transaction apart, and puts the latest transactions first', () => {
    const { transactions, securities, cardTotals } = newRowsOf(STATE);
    const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);
    expect(ids(transactions)).toEqual(['newer', 'older', 'no-date']);
    expect(ids(securities)).toEqual(['fund']);
    expect(ids(cardTotals)).toEqual(['day-total', 'bill-total']);
  });
});

describe('countNewTransactions', () => {
  it('counts the transactions only, in all businesses or in one', () => {
    expect(countNewTransactions(STATE)).toBe(3);
    expect(countNewTransactions(STATE, 'biz-1')).toBe(3);
    expect(countNewTransactions(STATE, 'biz-2')).toBe(0);
    expect(countNewTransactions(STATE, 'biz-3')).toBe(0);
  });

  it('goes by the server’s number, also for a source that lists no rows', () => {
    expect(countNewTransactions({ status: 'done', inserted: 7 })).toBe(7);
    expect(countNewTransactions({ status: 'running' })).toBe(0);
  });
});

describe('changed fields', () => {
  it('has a name a person would use', () => {
    expect(
      ['value_date', 'eng_symbol', 'isin', 'swift_status_desc', 'gross_value_nis'].map(fieldLabel),
    ).toEqual([
      'Value date',
      'English symbol',
      'ISIN',
      'SWIFT status description',
      'Gross value in shekels',
    ]);
  });

  it('shows a date as a date, and nothing for no value', () => {
    expect(fieldValue('value_date', '2026-11-10')).toBe('10 Nov 2026');
    expect(fieldValue('memo', '2026-11-10')).toBe('2026-11-10');
    expect([null, undefined, '', 'null'].map(value => fieldValue('memo', value))).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('groupChangedRows', () => {
  const row = (id: string, fields: string[], txnType?: TxnType): ChangedTransaction => ({
    id,
    txnType,
    changedFields: fields.map(field => ({ field, oldValue: '1', newValue: '2' })),
  });

  it('groups rows of one kind whose same fields changed, the largest group first', () => {
    const { attention, groups } = groupChangedRows([
      row('a', ['memo']),
      row('b', ['symbol', 'eng_symbol'], 'securitiesInfo'),
      row('c', ['eng_symbol', 'symbol'], 'securitiesInfo'),
      row('d', ['symbol'], 'securitiesTransactions'),
      row('e', ['swift_status_code', 'swift_status_desc'], 'swift'),
    ]);
    expect(attention).toEqual([]);
    expect(groups.map(({ title, rows }) => [title, rows.map(({ id }) => id)])).toEqual([
      ['Security: English symbol and symbol', ['b', 'c']],
      ['Memo', ['a']],
      ['Securities trade: symbol', ['d']],
      ['SWIFT transfer: transfer status', ['e']],
    ]);
  });

  it('takes out the rows whose ledger the change reaches', () => {
    const reached: ChangedTransaction = {
      ...row('x', ['value_date']),
      valueDateRestatement: { ledgerBuilt: true, inLockedPeriod: false },
    };
    const { attention, groups } = groupChangedRows([row('a', ['value_date']), reached]);
    expect(attention).toEqual([reached]);
    expect(groups.map(({ rows }) => rows.length)).toEqual([1]);
  });
});
