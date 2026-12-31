import {
  TypedCells,
  type CellKind,
  type TypedCell,
} from '../../reports/helpers/typed-cells.helper.js';

/*
 * The cells of forms 1322 and 1325 a person may type over, by id:
 * - `row:<row id>:<field>`: a cell of a line of form 1325;
 * - `sale:<execution id>:<field>`: which form 1322 a sale belongs on;
 * - `form:<form key>:<field>`: a cell of a form 1322, by its field number where it has one.
 */

export type Form1322Period = 'WITHHELD' | 'H1' | 'H2';
export type Form1322Key = `${'LOCAL' | 'FOREIGN'}-${Form1322Period}`;

export const FORM_1322_KEYS: readonly Form1322Key[] = [
  'LOCAL-WITHHELD',
  'LOCAL-H1',
  'LOCAL-H2',
  'FOREIGN-WITHHELD',
  'FOREIGN-H1',
  'FOREIGN-H2',
];

export const ROW_CELLS = {
  boughtBeforeListing: 'BOOLEAN',
  purchaseDate: 'DATE',
  originalPrice: 'AMOUNT',
  indexRatio: 'RATIO',
  consideration: 'AMOUNT',
  realGain: 'AMOUNT',
  loss: 'AMOUNT',
} as const satisfies Record<string, CellKind>;

export const SALE_CELLS = {
  withheld: 'BOOLEAN',
  foreignAsset: 'BOOLEAN',
} as const satisfies Record<string, CellKind>;

export const FORM_CELLS = {
  /** Taxable gain before losses are offset */
  '13': 'AMOUNT',
  /** Offset of the year's securities losses */
  '33': 'AMOUNT',
  /** Offset of securities losses brought forward */
  '63': 'AMOUNT',
  /** Offset of capital losses that are not from securities */
  '85': 'AMOUNT',
  /** Offset of the year's business losses */
  '87': 'AMOUNT',
  /** Sales turnover */
  '56': 'AMOUNT',
  lossesCarriedForward: 'AMOUNT',
  forms867Count: 'COUNT',
  soldToRelatedParty: 'BOOLEAN',
  boughtFromRelatedParty: 'BOOLEAN',
  reit: 'BOOLEAN',
} as const satisfies Record<string, CellKind>;

const CELLS = { row: ROW_CELLS, sale: SALE_CELLS, form: FORM_CELLS } as const;

export type RowCell = keyof typeof ROW_CELLS;
export type SaleCell = keyof typeof SALE_CELLS;
export type FormCell = keyof typeof FORM_CELLS;

export const SALE_CELL_NAMES = Object.keys(SALE_CELLS) as [SaleCell, ...SaleCell[]];

export const rowCellId = (rowId: string, field: RowCell) => `row:${rowId}:${field}`;
export const saleCellId = (saleId: string, field: SaleCell) => `sale:${saleId}:${field}`;
export const formCellId = (formKey: string, field: FormCell) => `form:${formKey}:${field}`;

/** What a cell id names: a line, a sale or a form, by its own id, and the cell in it */
export function partsOfCellId(cellId: string): { scope: string; item: string; field: string } {
  const [, scope = '', item = '', field = ''] = /^(row|sale|form):(.+):(\w+)$/.exec(cellId) ?? [];
  return { scope, item, field };
}

/**
 * The kind of a cell by its id; null when no cell has such an id. The lines and the sales are not
 * looked up: a value typed on one that is gone is reported by the unused-values check.
 */
export function cellKind(cellId: string): CellKind | null {
  const { scope, item, field } = partsOfCellId(cellId);
  if (
    !scope ||
    !field ||
    (scope === 'form' && !(FORM_1322_KEYS as readonly string[]).includes(item))
  ) {
    return null;
  }
  const fields: Record<string, CellKind> = CELLS[scope as keyof typeof CELLS];
  return Object.hasOwn(fields, field) ? fields[field]! : null;
}

/** The typed values of a year's forms 1322 and 1325 */
export class CellOverrides extends TypedCells {
  constructor(values: Readonly<Record<string, TypedCell>> = {}) {
    super(cellKind, values);
  }
}
