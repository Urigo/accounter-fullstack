import { t } from '../../../../i18n/index.js';

/** What a cell of a computed form holds: the server's kinds (`typed-cells.helper.ts`) */
export type CellKind = 'AMOUNT' | 'RATIO' | 'DATE' | 'BOOLEAN' | 'COUNT' | 'TEXT';

/** As many characters as the server takes in a description */
const MAX_TEXT_LENGTH = 50;

export type ParsedCell = { value: string } | { error: string };

/** What a person typed in a cell, as the server takes it, or why it cannot be saved */
export function parseCellText(kind: CellKind, text: string): ParsedCell {
  if (kind === 'TEXT') {
    const line = text.trim();
    return line !== '' && line.length <= MAX_TEXT_LENGTH
      ? { value: line }
      : { error: t('Type up to {count} characters', { count: MAX_TEXT_LENGTH }) };
  }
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
