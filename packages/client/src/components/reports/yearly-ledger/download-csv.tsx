import { useCallback, type ReactElement } from 'react';
import { graphql, readInlineData } from 'relay-runtime';
import type {
  DownloadCsv_report$data,
  DownloadCsv_report$key,
} from '../../../relay/__generated__/DownloadCsv_report.graphql.js';
import { DownloadCSVButton } from '../../common/index.js';

const reportFragment = graphql`
  fragment DownloadCsv_report on YearlyLedgerReport @inline {
    id
    year
    priorYearsResult {
      raw
    }
    retainedEarningsAccount {
      id
    }
    financialEntitiesInfo {
      entity {
        id
        name
        sortCode {
          id
          key
        }
      }
      openingBalance {
        raw
      }
      totalCredit {
        raw
      }
      totalDebit {
        raw
      }
      closingBalance {
        raw
      }
      records {
        id
        amount {
          raw
          formatted
        }
        invoiceDate
        valueDate
        description
        reference
        counterParty {
          id
          name
        }
        balance
      }
    }
  }
`;

interface Props {
  data?: DownloadCsv_report$key;
  year: number;
}

export const DownloadCSV = ({ data, year }: Props): ReactElement => {
  const createFileVariables = useCallback(async () => {
    if (!data) {
      return { fileContent: '', fileName: '' };
    }
    const report = readInlineData(reportFragment, data);
    const csvData = convertToCSV(report);
    const fileName = `${year}_ledger`;
    return { fileContent: csvData, fileName };
  }, [data, year]);

  if (!data) {
    return <div />;
  }

  return <DownloadCSVButton createFileVariables={createFileVariables} />;
};

type DataStructure<T> = { key: string; valueFn: (record: T) => string | number }[];
const dataRow: DataStructure<
  DownloadCsv_report$data['financialEntitiesInfo'][number]['records'][number]
> = [
  { key: '', valueFn: () => '' },
  { key: '', valueFn: () => '' },
  {
    key: 'Counterparty',
    valueFn: record => sanitizeString(record.counterParty?.name ?? ''),
  },
  { key: 'Invoice Date', valueFn: record => record.invoiceDate },
  { key: 'Value Date', valueFn: record => record.valueDate },
  {
    key: 'Reference',
    valueFn: record => (record.reference ? `"${sanitizeString(record.reference)}"` : ''),
  },
  {
    key: 'Description',
    valueFn: record => (record.description ? `"${sanitizeString(record.description)}"` : ''),
  },
  {
    key: 'Debit Amount',
    valueFn: record => (record.amount.raw < 0 ? Math.abs(record.amount.raw).toFixed(2) : ''),
  },
  {
    key: 'Credit Amount',
    valueFn: record => (record.amount.raw >= 0 ? record.amount.raw.toFixed(2) : ''),
  },
  {
    key: 'Balance',
    valueFn: record => record.balance.toFixed(2),
  },
];

/**
 * The accounts with no sort code that open the year with a balance. The server tells profit and
 * loss from balance sheet by sort code, so it carries such an account forward as a balance-sheet
 * account; if it is a profit and loss account, its history should be in the prior-years result
 * instead. The same flag as on the trial balance.
 */
export function unclassifiedAccountsWithOpening<
  T extends {
    entity: { sortCode?: unknown };
    openingBalance: { raw: number };
  },
>(cards: readonly T[]): T[] {
  return cards.filter(card => !card.entity.sortCode && Math.abs(card.openingBalance.raw) >= 0.001);
}

export const convertToCSV = (ledgerRecords: DownloadCsv_report$data): string => {
  const rows = [dataRow.map(({ key }) => key).join(',')];
  ledgerRecords.financialEntitiesInfo.map(financialEntityInfo => {
    const openingRow1 = `${sanitizeString(financialEntityInfo.entity.name)},${financialEntityInfo.entity.sortCode?.key}`;
    const openingRow2 = `,Opening Balance,,,,,,,,${financialEntityInfo.openingBalance.raw.toFixed(2)}`;
    const closingRow1 = `Total,${sanitizeString(financialEntityInfo.entity.name)},,,,,,,${Math.abs(financialEntityInfo.totalDebit.raw).toFixed(2)} Debit,`;
    const closingRow2 = `,,,,,,,,${financialEntityInfo.totalCredit.raw.toFixed(2)} Credit,${financialEntityInfo.closingBalance.raw.toFixed(2)}`;
    const closingRow3 = `,,,,,,,,${(financialEntityInfo.totalCredit.raw - financialEntityInfo.totalDebit.raw).toFixed(2)} Diff,`;

    rows.push(
      openingRow1,
      openingRow2,
      ...financialEntityInfo.records.map(record =>
        dataRow.map(({ valueFn }) => valueFn(record)).join(','),
      ),
      closingRow1,
      closingRow2,
      closingRow3,
    );
  });
  // The profit and loss cards open at zero. Their result from the earlier years opens the card of
  // the retained earnings account when the business has one set.
  if (ledgerRecords.retainedEarningsAccount) {
    return rows.join('\r\n');
  }
  // Otherwise it is this one line, named and placed after the accounts as on the trial balance. It
  // opens and closes the same.
  const priorYearsResult = ledgerRecords.priorYearsResult.raw.toFixed(2);
  rows.push(
    'Retained earnings (prior years),',
    `,Opening Balance,,,,,,,,${priorYearsResult}`,
    `Total,Retained earnings (prior years),,,,,,,,${priorYearsResult}`,
  );
  return rows.join('\r\n');
};

function sanitizeString(desc: string): string {
  const itemDesc = desc.replace(/"/g, '""').replace(/,/g, '.');
  return itemDesc;
}
