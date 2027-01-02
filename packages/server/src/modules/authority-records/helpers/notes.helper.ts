/**
 * Why the books have no figure to put next to what an authority holds, in the words a person reads
 * on the Authorities page and an agent reads in the comparison. Each sentence is the whole return
 * of a function named `…Note`, which is how the client finds it to translate.
 */

export const noBooksBalanceNote = (): string =>
  'The business has no account for this authority in its ledger settings, so the books have no balance to compare.';

export const bankNotSearchedNote = (): string =>
  'The business has no account for this authority in its ledger settings, so the bank was not searched for its payments.';

export const unreadableReportNote = (month: string, cause: string): string =>
  `The books could not say what the report of ${month} should hold: ${cause}`;

export const incompleteDocumentsNote = (count: number, month: string): string =>
  `${count} documents of ${month} lack an amount, a currency or a date, so the books' figure leaves them out.`;

export const noPayrollRunNote = (month: string): string =>
  `No payroll run of ${month} was finalized in Accounter, so the books have no figure for its report.`;

export const noBooksFigureYetNote = (): string =>
  'Accounter does not work out what this report should hold yet, so only the authority has a figure.';

export const taxDocumentNotFinalizedNote = (year: number): string =>
  `The tax adjustment document of ${year} was not finalized in Accounter, so the books have no taxable income to compare.`;

export const noTaxableIncomeRowNote = (year: number): string =>
  `The finalized tax adjustment document of ${year} has no taxable income row.`;

export const nothingToCompareNote = (): string =>
  'Accounter holds no figure of its own to compare this report with.';
