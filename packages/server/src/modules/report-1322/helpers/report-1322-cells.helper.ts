import type { TimelessDateString } from '../../../shared/types/index.js';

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

export type Report1322CellKind = 'AMOUNT' | 'RATIO' | 'DATE' | 'BOOLEAN' | 'COUNT';

export const ROW_CELLS = {
  boughtBeforeListing: 'BOOLEAN',
  purchaseDate: 'DATE',
  originalPrice: 'AMOUNT',
  indexRatio: 'RATIO',
  consideration: 'AMOUNT',
  realGain: 'AMOUNT',
  loss: 'AMOUNT',
} as const satisfies Record<string, Report1322CellKind>;

export const SALE_CELLS = {
  withheld: 'BOOLEAN',
  foreignAsset: 'BOOLEAN',
} as const satisfies Record<string, Report1322CellKind>;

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
} as const satisfies Record<string, Report1322CellKind>;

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
export function cellKind(cellId: string): Report1322CellKind | null {
  const { scope, item, field } = partsOfCellId(cellId);
  if (!scope || !field || (scope === 'form' && !FORM_1322_KEYS.some(key => key === item))) {
    return null;
  }
  const fields: Record<string, Report1322CellKind> = CELLS[scope as keyof typeof CELLS];
  return Object.hasOwn(fields, field) ? fields[field]! : null;
}

/** The largest amount a cell takes: more digits than a form has room for are a typing mistake */
const MAX_AMOUNT = 999_999_999_999;

export type CellValue = number | boolean | TimelessDateString;

/**
 * A typed value as its cell stores it, or null when the cell cannot hold it. No cell of these
 * forms is negative: losses are stated as positive amounts, in columns of their own.
 */
export function parseCellValue(kind: Report1322CellKind, text: string): CellValue | null {
  const value = text.trim();
  switch (kind) {
    case 'BOOLEAN':
      return value === 'true' ? true : value === 'false' ? false : null;
    case 'DATE': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
      }
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
        ? (value as TimelessDateString)
        : null;
    }
    case 'RATIO': {
      // 1 + the rise of the index: a fall counts as no rise
      const ratio = /^\d{1,4}(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
      return ratio >= 1 ? ratio : null;
    }
    case 'COUNT':
      return /^\d{1,3}$/.test(value) ? Number(value) : null;
    case 'AMOUNT':
      return /^\d+$/.test(value) && Number(value) <= MAX_AMOUNT ? Number(value) : null;
  }
}

/** What Accounter had for a cell when a person typed over it */
export type ReplacedValue = {
  /** Null when it had no value */
  computed: string | null;
  /** The units of the line, for an amount of form 1325: a typed amount is for that many */
  quantity: number | null;
};

/** A typed value, as text, with what it was typed over */
export type TypedCell = { value: string; replaced: ReplacedValue };

export const NOTHING_REPLACED: ReplacedValue = { computed: null, quantity: null };

/** Beyond the digits the forms print, a difference is only of floating-point arithmetic */
const rounded = (value: number) => Math.round(value * 1e6) / 1e6;

/** The typed values of a year, by cell id, and how a computation of the forms meets them */
export class CellOverrides {
  private readonly used = new Set<string>();
  private readonly computed = new Map<string, ReplacedValue>();

  constructor(private readonly values: Readonly<Record<string, TypedCell>> = {}) {}

  private read(cellId: string): CellValue | null {
    const text = Object.hasOwn(this.values, cellId) ? this.values[cellId]!.value : undefined;
    const kind = cellKind(cellId);
    const value = text == null || !kind ? null : parseCellValue(kind, text);
    if (value != null) {
      this.used.add(cellId);
    }
    return value;
  }

  number(cellId: string): number | null {
    return this.read(cellId) as number | null;
  }

  boolean(cellId: string): boolean | null {
    return this.read(cellId) as boolean | null;
  }

  date(cellId: string): TimelessDateString | null {
    return this.read(cellId) as TimelessDateString | null;
  }

  /**
   * Tells what a cell comes to without its typed value. Only for a cell that is worked out from
   * the trades: one that is empty or 0 until it is typed has nothing that can change under it.
   */
  noteComputed(cellId: string, value: CellValue | null, quantity: number | null = null): void {
    this.computed.set(cellId, {
      computed: value == null ? null : String(typeof value === 'number' ? rounded(value) : value),
      quantity: quantity == null ? null : rounded(quantity),
    });
  }

  /** What a value typed in the cell now stands over */
  computedOf(cellId: string): ReplacedValue {
    return this.computed.get(cellId) ?? NOTHING_REPLACED;
  }

  /** The typed values in use whose cell now comes to something else than when they were typed */
  changedCells(): { cellId: string; typed: TypedCell; now: ReplacedValue }[] {
    return Object.entries(this.values).flatMap(([cellId, typed]) => {
      const now = this.computed.get(cellId);
      return now &&
        this.used.has(cellId) &&
        (now.computed !== typed.replaced.computed || now.quantity !== typed.replaced.quantity)
        ? [{ cellId, typed, now }]
        : [];
    });
  }

  /** The typed values that no cell of the computed forms took */
  unusedCellIds(): string[] {
    return Object.keys(this.values).filter(cellId => !this.used.has(cellId));
  }
}
