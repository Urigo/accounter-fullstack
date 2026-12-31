import type { FieldKind } from '../layout/types.js';

const NUMBERS: ReadonlySet<FieldKind> = new Set<FieldKind>([
  'amount',
  'amountX',
  'amountX100',
  'rateX100',
  'percentX100',
  'percentLiteral',
  'num',
  'count',
]);

const IDS: ReadonlySet<FieldKind> = new Set<FieldKind>(['id9', 'shareholderId', 'digits']);

export const isKind = {
  /** A sum, a rate or a count */
  number: (kind: FieldKind): boolean => NUMBERS.has(kind),
  /** Digits that name something, written as they are */
  id: (kind: FieldKind): boolean => IDS.has(kind),
};
