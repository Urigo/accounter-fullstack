import { useCallback, type ReactElement } from 'react';
import { Currency } from '../../gql/graphql.js';
import {
  currencyCodeToSymbol,
  formatTimelessDate,
  type TimelessDateString,
} from '../../helpers/index.js';
import { DownloadCSVButton } from '../common/index.js';
import type { ExtendedLedger } from './business-extended-info.js';

interface Props {
  ledgerRecords: Array<ExtendedLedger>;
  /** the balance the card opens with, in the local currency; unset when it has none */
  openingBalance?: number | null;
  businessName: string;
  fromDate?: TimelessDateString;
  toDate?: TimelessDateString;
}

export const DownloadCSV = ({
  ledgerRecords,
  openingBalance,
  businessName,
  fromDate,
  toDate,
}: Props): ReactElement => {
  const createFileVariables = useCallback(async () => {
    const csvData = convertToCSV(ledgerRecords, openingBalance);
    const fileName = `business_${businessName}_ledger_records${fromDate ? `_${fromDate}` : ''}${toDate ? `_${toDate}` : ''}`;
    return {
      fileName,
      fileContent: csvData,
    };
  }, [ledgerRecords, openingBalance, businessName, fromDate, toDate]);

  return <DownloadCSVButton createFileVariables={createFileVariables} />;
};

export const convertToCSV = (
  ledgerRecords: Array<ExtendedLedger>,
  openingBalance?: number | null,
): string => {
  let csvString = '';

  const currencies = Array.from(
    new Set(
      ledgerRecords.filter(t => t.foreignAmount?.currency).map(t => t.foreignAmount!.currency),
    ),
  );

  csvString += `Sorting Date,Date,Amount,Amount Balance,${getHeadersFromForeignCurrencies(currencies)}Reference,Details,Counter Account\r\n`;

  // the opening balance has a row of its own, before the movements its running balance starts from
  if (openingBalance != null) {
    csvString += `,Opening Balance,,${openingBalance.toFixed(2)},${',,'.repeat(currencies.length)},,,\r\n`;
  }

  for (const record of ledgerRecords) {
    const stringifiedRecord = handleLedgerRecord(record, currencies);
    csvString += stringifiedRecord;
  }

  return csvString;
};

function getHeadersFromForeignCurrencies(currencies: Array<Currency>): string {
  let headers = '';
  currencies.map(currency => {
    const currencySymbol = currencyCodeToSymbol(currency);
    headers += `${currency}(${currencySymbol}) Amount,${currency}(${currencySymbol}) Balance,`;
  });
  return headers;
}

function getAmountsFromForeignCurrencies(
  ledgerRecord: ExtendedLedger,
  currencies: Array<Currency>,
): string {
  let amounts = '';
  currencies.map(currency => {
    if (ledgerRecord.foreignAmount && ledgerRecord.foreignAmount.currency === currency) {
      amounts += `${ledgerRecord.foreignAmount.raw},${ledgerRecord[`${currency.toLowerCase()}Balance` as keyof ExtendedLedger] ?? 0},`;
    } else {
      amounts += ',,';
    }
  });
  return amounts;
}

function handleLedgerRecord(ledgerRecord: ExtendedLedger, currencies: Array<Currency>): string {
  let ledgerRecordString = '';

  const sortingDate = ledgerRecord.invoiceDate ?? null;
  const date = ledgerRecord.invoiceDate ? formatTimelessDate(ledgerRecord.invoiceDate) : null;
  const ilsAmount = ledgerRecord.amount.raw;
  const { ilsBalance, reference, details } = ledgerRecord;
  const counterAccount = ledgerRecord.counterAccount?.name ?? '';

  ledgerRecordString += `${sortingDate},${date},${ilsAmount},${ilsBalance},${getAmountsFromForeignCurrencies(ledgerRecord, currencies)}${sanitizeString(reference ?? '')},${sanitizeString(details ?? '')},${sanitizeString(counterAccount)},\r\n`;
  return ledgerRecordString;
}

function sanitizeString(content: string | number): string {
  if (content === '') {
    return '';
  }
  if (!Number.isNaN(Number(content))) {
    return Number(content).toFixed(2).toString();
  }
  const cleanContent = String(content).replace(/"/g, '""').replace(/,/g, '.');
  return cleanContent;
}
