import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { NetSuitePostedLine } from '../posted-lines.helper.js';

/** A line of a made-up vendor bill, with what a test changes in it */
export function postedLine(over: Partial<NetSuitePostedLine> = {}): NetSuitePostedLine {
  const line: NetSuitePostedLine = {
    id: '',
    transactionId: '700',
    line: 0,
    transactionType: 'VendBill',
    transactionTypeName: 'Bill',
    transactionNumber: 'BILL700',
    externalId: null,
    date: '2026-06-10' as TimelessDateString,
    status: 'Open',
    isPosted: true,
    entityId: '40',
    entityName: 'Example Supplies',
    accountId: '620',
    accountNumber: '7010',
    accountName: 'Travel: Hotels',
    accountType: 'Expense',
    memo: 'A line',
    transactionMemo: null,
    travelRecordId: null,
    debit: 0,
    credit: 0,
    foreignAmount: 100,
    taxAmount: 0,
    currency: 'ILS',
    exchangeRate: 1,
    isTaxLine: false,
    subsidiaryId: '3',
    subsidiaryName: 'Example Ltd',
    ...over,
  };
  return { ...line, id: `${line.transactionId}:${line.line}` };
}
