import { NOTHING_REPLACED, type TypedCell } from '../../../reports/helpers/typed-cells.helper.js';
import type { Form1323Books } from '../form-1323.helper.js';
import type { Report1323Input } from '../report-1323-input.helper.js';

/** Typed values as they are stored, for a test that does not ask what they were typed over */
export const typedCells = (values: Record<string, string>): Record<string, TypedCell> =>
  Object.fromEntries(
    Object.entries(values).map(([cellId, value]) => [
      cellId,
      { value, replaced: NOTHING_REPLACED },
    ]),
  );

/** Books with nothing from abroad, but for what a test gives */
export const booksOf = (books: Partial<Form1323Books> = {}): Form1323Books => ({
  dividends: { gross: new Map(), foreignTax: new Map() },
  interest: { gross: new Map(), foreignTax: 0 },
  sales: { total: 0, turnover: new Map(), foreignTax: 0 },
  capitalLoss: 0,
  ...books,
});

export const inputOf = (input: Partial<Report1323Input> = {}): Report1323Input => ({
  books: booksOf(),
  israeliTax: { DIVIDEND: 0, INTEREST: 0 },
  incomeIssues: [],
  failedChecks1322: [],
  unconvertedTaxSales: [],
  taxedSalesElsewhere: [],
  ...input,
});
