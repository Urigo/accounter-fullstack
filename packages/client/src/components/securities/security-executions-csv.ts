type Amount = { raw: number; currency: string } | null | undefined;

/** One execution as the export reads it: raw numbers, not the formatted strings of the table. */
export type SecurityExecutionCsvRow = {
  chargeId?: string | null;
  execution: {
    tradeDate: string;
    valueDate?: string | null;
    settlementDate?: string | null;
    tradeType: string;
    transactionType: string;
    paymentType?: string | null;
    quantity?: number | null;
    tradePrice?: number | null;
    tradeGrossValue?: Amount;
    netValue?: Amount;
    netValueIls?: Amount;
    tradeCommission?: Amount;
    managementFees?: Amount;
    israelTaxValue?: Amount;
    foreignTaxValue?: Amount;
    israelTaxValueByPayments?: Amount;
    capitalTaxValue?: Amount;
  };
};

type Cell = string | number | null | undefined;

const COLUMNS: ReadonlyArray<[header: string, value: (row: SecurityExecutionCsvRow) => Cell]> = [
  ['Trade Date', row => row.execution.tradeDate],
  ['Value Date', row => row.execution.valueDate],
  ['Settlement Date', row => row.execution.settlementDate],
  ['Trade Type', row => row.execution.tradeType],
  ['Transaction Type', row => row.execution.transactionType],
  ['Payment Type', row => row.execution.paymentType],
  ['Quantity', row => row.execution.quantity],
  ['Price', row => row.execution.tradePrice],
  // The amounts in the trade currency share one column for it; the first one present names it.
  [
    'Currency',
    ({ execution }) =>
      (
        execution.tradeGrossValue ??
        execution.netValue ??
        execution.tradeCommission ??
        execution.managementFees ??
        execution.israelTaxValue
      )?.currency,
  ],
  ['Gross Value', row => row.execution.tradeGrossValue?.raw],
  ['Net Value', row => row.execution.netValue?.raw],
  ['Net Value (ILS)', row => row.execution.netValueIls?.raw],
  ['Commission', row => row.execution.tradeCommission?.raw],
  ['Management Fees', row => row.execution.managementFees?.raw],
  ['Israel Tax', row => row.execution.israelTaxValue?.raw],
  // The tax withheld from the cash leg is reported in the settlement currency.
  [
    'Settlement Currency',
    ({ execution }) =>
      (execution.foreignTaxValue ?? execution.israelTaxValueByPayments ?? execution.capitalTaxValue)
        ?.currency,
  ],
  ['Foreign Tax Withheld', row => row.execution.foreignTaxValue?.raw],
  ['Israel Tax Withheld', row => row.execution.israelTaxValueByPayments?.raw],
  ['Capital Tax Withheld', row => row.execution.capitalTaxValue?.raw],
  ['Charge ID', row => row.chargeId],
];

/** Quotes a cell only when a comma, a quote or a line break would otherwise split it. */
function csvCell(value: Cell): string {
  if (value == null) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The execution history as CSV: one line per execution, in the order given. */
export function securityExecutionsCsv(rows: readonly SecurityExecutionCsvRow[]): string {
  const lines = [
    COLUMNS.map(([header]) => header),
    ...rows.map(row => COLUMNS.map(([, value]) => csvCell(value(row)))),
  ];
  return lines.map(line => `${line.join(',')}\r\n`).join('');
}

/** A file name with nothing a file system or a download header would trip on. */
export function securityExecutionsFileName(security: string, accountName?: string): string {
  return ['security', security, accountName, 'executions']
    .filter(part => !!part)
    .map(part => part!.trim().replace(/[^\p{L}\p{N}.-]+/gu, '_'))
    .join('_');
}
