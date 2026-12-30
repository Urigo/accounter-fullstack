import { read1214Records, type FieldKind } from '@accounter/opcn1214-generator';
import type {
  Report1214FileFieldKind,
  Report1214FileRecord,
} from '../../../__generated__/types.js';

const NUMBER_KINDS: ReadonlySet<FieldKind> = new Set([
  'amount',
  'amountX',
  'amountX100',
  'rateX100',
  'percentX100',
  'percentLiteral',
  'num',
  'count',
]);

/** How a reader shows a field: text covers the ids, codes and serial numbers, which are not sums */
function fieldKind(kind: FieldKind): Report1214FileFieldKind {
  if (NUMBER_KINDS.has(kind)) {
    return 'NUMBER';
  }
  switch (kind) {
    case 'date':
      return 'DATE';
    case 'flag':
      return 'MARK';
    case 'yesNo':
      return 'YES_NO';
    default:
      return 'TEXT';
  }
}

/** What a generated form 1214 file holds, read back from its bytes */
export function report1214FileRecords(bytes: Uint8Array): Report1214FileRecord[] {
  return read1214Records(bytes).map(({ recordType, recordIndex, fields, codes, countries }) => ({
    recordType,
    recordIndex,
    fields: fields.map(({ key, position, kind, nameHe, value }) => ({
      key,
      position,
      kind: fieldKind(kind),
      label: nameHe,
      value,
    })),
    codes: codes.map(({ code, value }) => ({ code, value })),
    countries: countries.map(({ country, nameHe, income }) => ({ country, name: nameHe, income })),
  }));
}
