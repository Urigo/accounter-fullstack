import { t } from '../../../../i18n/index.js';

/** What a cell of forms 1322 and 1325 holds: the server's kinds (`report-1322-cells.helper.ts`) */
export type CellKind = 'AMOUNT' | 'RATIO' | 'DATE' | 'BOOLEAN' | 'COUNT';

/** Form 1325 has room for ten lines; more of them take further sheets */
export const LINES_PER_SHEET = 10;

/** The lines of each printed sheet: always at least one sheet */
export function sheetsOf<T>(rows: readonly T[]): T[][] {
  const sheets: T[][] = [];
  for (let start = 0; start === 0 || start < rows.length; start += LINES_PER_SHEET) {
    sheets.push(rows.slice(start, start + LINES_PER_SHEET));
  }
  return sheets;
}

export type ParsedCell = { value: string } | { error: string };

/** What a person typed in a cell, as the server takes it, or why it cannot be saved */
export function parseCellText(kind: CellKind, text: string): ParsedCell {
  const typed = text.trim().replaceAll(',', '');
  switch (kind) {
    case 'AMOUNT':
      return /^\d{1,12}$/.test(typed)
        ? { value: typed }
        : { error: t('Type a whole number of shekels, 0 or more') };
    case 'COUNT':
      return /^\d{1,3}$/.test(typed)
        ? { value: typed }
        : { error: t('Type a whole number, 0 or more') };
    case 'RATIO':
      return /^\d{1,4}(\.\d+)?$/.test(typed) && Number(typed) >= 1
        ? { value: typed }
        : { error: t('Type a number that is 1 or more, such as 1.05') };
    case 'DATE':
      return /^\d{4}-\d{2}-\d{2}$/.test(typed) ? { value: typed } : { error: t('Choose a date') };
    case 'BOOLEAN':
      return typed === 'true' || typed === 'false'
        ? { value: typed }
        : { error: t('Choose yes or no') };
  }
}

const quantityFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const ratioFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 6,
});

export const formatQuantity = (quantity: number) => quantityFormat.format(quantity);
export const formatRatio = (ratio: number) => ratioFormat.format(ratio);

/** The withholding agents the trades are read from, by bank number; another prints its number */
export function bankName(bankNumber: number): string {
  return bankNumber === 12 ? 'בנק הפועלים' : `בנק ${bankNumber}`;
}

/** The default name of the PDF: the browser names a printed page after its title */
export const formsFileName = (year: number) => `forms-1322-1325-${year}`;
