import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  ROW_CELLS,
  rowCellId,
  SALE_CELL_NAMES,
  saleCellId,
  type CellOverrides,
  type RowCell,
  type SaleCell,
} from './report-1322-cells.helper.js';

/*
 * The lines of form 1325 (נספח ג(1)), the detail sheet a company attaches to form 1322: one line
 * per purchase a sale drew on, first in, first out. Pure; the sales are read by
 * `report-1322-input.helper.ts`.
 *
 * The amounts are whole shekels, each column worked out from the rounded ones before it, so what
 * is printed adds up.
 *
 * Assumptions, until the accountant confirms them:
 * TODO: the original price includes the commission of the purchase and the consideration is after
 * the commission of the sale, as notes 3 and 5 of the form say, although the books expense both.
 * `COMMISSIONS_IN_PRICES` turns it.
 * TODO: a loss is not reduced by the dividends of the 24 months before the sale (s.94ג); the
 * report says which losses may need it, and the loss can be typed.
 */

export const COMMISSIONS_IN_PRICES = true;

/** What a sale took out of one purchase, in exact shekels before commissions */
export type SoldLot = {
  /** Unique in the year, and the same every time it is computed */
  id: string;
  quantity: number;
  /** The purchase figures; null when they cannot be worked out */
  purchaseDate: TimelessDateString | null;
  cost: number | null;
  purchaseCommission: number;
  /** The known index on the day of sale over the known index on the day of purchase */
  indexRatio: number | null;
  consideration: number | null;
  saleCommission: number;
};

export type Form1325Row = {
  id: string;
  saleId: string;
  /** The security in full: name and ISIN */
  security: string;
  boughtBeforeListing: boolean;
  quantity: number;
  purchaseDate: TimelessDateString | null;
  /** Column א */
  originalPrice: number | null;
  /** Column ב: 1 + the rise of the index */
  indexRatio: number | null;
  /** Column ג = א × ב */
  adjustedPrice: number | null;
  saleDate: TimelessDateString;
  /** Column ד */
  consideration: number | null;
  /** ד − ג when positive, else 0 */
  realGain: number | null;
  /** א − ד when positive, else 0: a loss is not indexed */
  loss: number | null;
  /** The commissions counted in columns א and ד */
  purchaseCommission: number;
  saleCommission: number;
  /** The cells a person typed over */
  overridden: RowCell[];
  /** What a person typed on the sale to decide which form it goes on */
  saleOverridden: SaleCell[];
};

/** Whole shekels, never -0 */
export const shekels = (amount: number) => Math.round(amount) || 0;

export function buildForm1325Row(
  sale: { id: string; security: string; date: TimelessDateString },
  lot: SoldLot,
  overrides: CellOverrides,
): Form1325Row {
  const overridden: RowCell[] = [];
  const cellId = (field: RowCell) => rowCellId(lot.id, field);
  const typed = <T>(field: RowCell, value: T | null, computed: T): T => {
    if (value == null) {
      return computed;
    }
    overridden.push(field);
    return value;
  };
  const typedDate = (field: RowCell, computed: TimelessDateString | null) => {
    overrides.noteComputed(cellId(field), computed);
    return typed(field, overrides.date(cellId(field)), computed);
  };
  const typedNumber = (field: RowCell, computed: number | null) => {
    // an amount is for the units of the line, a ratio is not
    const quantity = ROW_CELLS[field] === 'AMOUNT' ? lot.quantity : null;
    overrides.noteComputed(cellId(field), computed, quantity);
    return typed(field, overrides.number(cellId(field)), computed);
  };

  const purchaseCommission = COMMISSIONS_IN_PRICES ? lot.purchaseCommission : 0;
  const saleCommission = COMMISSIONS_IN_PRICES ? lot.saleCommission : 0;

  const boughtBeforeListing = typed(
    'boughtBeforeListing',
    overrides.boolean(cellId('boughtBeforeListing')),
    false,
  );
  const purchaseDate = typedDate('purchaseDate', lot.purchaseDate);
  const originalPrice = typedNumber(
    'originalPrice',
    lot.cost == null ? null : shekels(lot.cost + purchaseCommission),
  );
  // the inflationary amount is never negative (s.88), so a fall of the index counts as no rise
  const indexRatio = typedNumber(
    'indexRatio',
    lot.indexRatio == null ? null : Math.max(lot.indexRatio, 1),
  );
  const consideration = typedNumber(
    'consideration',
    lot.consideration == null ? null : shekels(lot.consideration - saleCommission),
  );

  const adjustedPrice =
    originalPrice == null || indexRatio == null ? null : shekels(originalPrice * indexRatio);
  const realGain = typedNumber(
    'realGain',
    consideration == null || adjustedPrice == null
      ? null
      : Math.max(consideration - adjustedPrice, 0),
  );
  const loss = typedNumber(
    'loss',
    consideration == null || originalPrice == null
      ? null
      : Math.max(originalPrice - consideration, 0),
  );

  return {
    id: lot.id,
    saleId: sale.id,
    security: sale.security,
    boughtBeforeListing,
    quantity: lot.quantity,
    purchaseDate,
    originalPrice,
    indexRatio,
    adjustedPrice,
    saleDate: sale.date,
    consideration,
    realGain,
    loss,
    purchaseCommission,
    saleCommission,
    overridden,
    saleOverridden: SALE_CELL_NAMES.filter(
      field => overrides.boolean(saleCellId(sale.id, field)) != null,
    ),
  };
}
