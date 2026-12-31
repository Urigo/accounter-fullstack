import type { BankFeedTransaction } from './bank-feed.helper.js';

/**
 * A statement in the CSV template of NetSuite's own import (Transactions > Bank > Banking Import
 * History > Upload File), for accounts that do not have the bank feed plug-in. The headings and
 * their order are fixed, and one field that breaks a rule of the template fails the whole import.
 *
 * NetSuite sets a line of a file aside as a duplicate only when all of its fields are those of a
 * line it has. A line whose payee Accounter has learned since comes in again, and so does one that
 * the plug-in brought.
 */

const HEADINGS = [
  'Date (MM/DD/YYYY)',
  'Payer/Payee Name',
  'Transaction Id',
  'Transaction Type',
  'Amount',
  'Memo',
  'NS Internal Customer Id',
  'NS Customer Name',
  'Invoice Number(s)',
];

/** Excel reads the file as UTF-8 only with it, and NetSuite asks for Excel's own UTF-8 files */
const BYTE_ORDER_MARK = '\uFEFF';

/**
 * Text without what the template forbids or would need quotes for, and without a start that Excel
 * would take for a formula. Its limits are counted in bytes: a Hebrew letter takes two.
 */
function plain(value: string | null, maxBytes: number): string {
  const clean = (value ?? '')
    .replaceAll(/[,;_"\s]+/g, ' ')
    .replace(/^[=+\-@ ]+/, '')
    .trim();
  let bytes = 0;
  let text = '';
  for (const character of clean) {
    bytes += Buffer.byteLength(character);
    if (bytes > maxBytes) {
      break;
    }
    text += character;
  }
  return text.trim();
}

function csvDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${month}/${day}/${year}`;
}

function invoiceList(numbers: readonly string[]): string {
  const list = numbers.map(number => plain(number, 128).replaceAll(' ', '')).filter(Boolean);
  return list.length > 1 ? `"${list.join(',')}"` : (list[0] ?? '');
}

export function bankStatementCsv(transactions: readonly BankFeedTransaction[]): string {
  const rows = transactions.map(transaction =>
    [
      csvDate(transaction.date),
      plain(transaction.payee, 70) || plain(transaction.memo, 70) || 'Unknown',
      // NetSuite shows it as the number of the line, and takes several lines with the same one
      plain(transaction.reference, 90) || transaction.id,
      transaction.transactionTypeCode,
      transaction.amount.toFixed(2),
      plain(transaction.memo, 4000),
      transaction.customerId ?? '',
      plain(transaction.customerName, 512),
      invoiceList(transaction.invoiceNumbers),
    ].join(','),
  );
  return `${BYTE_ORDER_MARK}${[HEADINGS.join(','), ...rows].join('\r\n')}\r\n`;
}
