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
