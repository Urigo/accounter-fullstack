import { GraphQLError } from 'graphql';
import type { TimelessDateString } from '../../../shared/types/index.js';

/*
 * Values a person types over the cells of a computed tax form (forms 1322 and 1325, form 1323).
 * A year stores them by cell id, each with what the cell came to when it was typed, so that a
 * later change of that figure is noticed. Each form says which cells it has (`CellKindOf`).
 */

export type CellKind = 'AMOUNT' | 'RATIO' | 'DATE' | 'BOOLEAN' | 'COUNT' | 'TEXT';

/** The kind of a cell by its id; null when the form has no such cell */
export type CellKindOf = (cellId: string) => CellKind | null;

/** The largest amount a cell takes: more digits than a form has room for are a typing mistake */
const MAX_AMOUNT = 999_999_999_999;
/** As many characters as the Tax Authority's file takes in a description */
const MAX_TEXT_LENGTH = 50;

export type CellValue = number | boolean | string;

/**
 * A typed value as its cell stores it, or null when the cell cannot hold it. No cell of these
 * forms is negative: losses are stated as positive amounts, in cells of their own.
 */
export function parseCellValue(kind: CellKind, text: string): CellValue | null {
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
    case 'TEXT':
      return value !== '' && value.length <= MAX_TEXT_LENGTH ? value : null;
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
export class TypedCells {
  private readonly used = new Set<string>();
  private readonly computed = new Map<string, ReplacedValue>();

  constructor(
    private readonly kindOf: CellKindOf,
    private readonly values: Readonly<Record<string, TypedCell>> = {},
  ) {}

  private read(cellId: string): CellValue | null {
    const text = Object.hasOwn(this.values, cellId) ? this.values[cellId]!.value : undefined;
    const kind = this.kindOf(cellId);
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

  text(cellId: string): string | null {
    return this.read(cellId) as string | null;
  }

  /** The ids of all the typed values */
  cellIds(): string[] {
    return Object.keys(this.values);
  }

  /**
   * Tells what a cell comes to without its typed value. Only for a cell that is worked out from
   * the books: one that is empty or 0 until it is typed has nothing that can change under it.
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

/** A cell to change: a text to type over it, null to go back to its computed value */
export type CellChange = { cellId: string; value?: string | null };

const badInput = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

function refusedValue(kind: CellKind, value: string): GraphQLError {
  switch (kind) {
    case 'AMOUNT':
      return badInput(`"${value}" is not an amount: type whole shekels, with no minus sign`);
    case 'COUNT':
      return badInput(`"${value}" is not a count: type a whole number up to 999`);
    case 'RATIO':
      return badInput(`"${value}" is not an index ratio: type a number of 1 or more, such as 1.05`);
    case 'DATE':
      return badInput(`"${value}" is not a date: type it as YYYY-MM-DD`);
    case 'BOOLEAN':
      return badInput(`"${value}" is not an answer: send true or false`);
    case 'TEXT':
      return badInput('A description must have between 1 and 50 characters');
  }
}

/**
 * The stored values of a year with a change made to them; refuses a cell or a value the form does
 * not have. Each value typed now is stored with what its cell comes to without it. Typing a value
 * again confirms it.
 */
export function changeTypedCells(params: {
  stored: Readonly<Record<string, TypedCell>>;
  cells: readonly CellChange[];
  kindOf: CellKindOf;
  /** The message for a cell id the form does not have */
  describeUnknownCell: (cellId: string) => string;
  /** More typed values than this in a year are a mistake of the client, not of a person typing */
  limit: { count: number; message: string };
  /** Computes the form with these values, which tells them what each cell comes to */
  compute: (values: Readonly<Record<string, TypedCell>>) => TypedCells;
}): Record<string, TypedCell> {
  const { stored, cells, kindOf, describeUnknownCell, limit, compute } = params;
  const values = { ...stored };
  const typedNow = new Set<string>();
  for (const { cellId, value } of cells) {
    const kind = kindOf(cellId);
    if (!kind) {
      throw badInput(describeUnknownCell(cellId));
    }
    if (value == null) {
      delete values[cellId];
      typedNow.delete(cellId);
      continue;
    }
    const parsed = parseCellValue(kind, value);
    if (parsed == null) {
      throw refusedValue(kind, value);
    }
    values[cellId] = { value: String(parsed), replaced: NOTHING_REPLACED };
    typedNow.add(cellId);
  }
  if (Object.keys(values).length > limit.count) {
    throw badInput(limit.message);
  }
  if (typedNow.size > 0) {
    // what a cell comes to can depend on the other cells, those typed now included
    const computed = compute(values);
    for (const cellId of typedNow) {
      values[cellId] = { value: values[cellId]!.value, replaced: computed.computedOf(cellId) };
    }
  }
  return values;
}

/** A stored value of a cell, as it stands in a sentence */
function describeValue(value: string | null): string {
  switch (value) {
    case null:
      return 'an unknown value';
    case 'true':
      return 'yes';
    case 'false':
      return 'no';
    default:
      return value;
  }
}

/**
 * A typed value whose cell comes to something else than when it was typed, in words. `place` is
 * the line or the form the cell is of, and `cell` its name as it stands in a sentence.
 */
export function describeTypedChange(
  place: string,
  cell: string,
  { typed, now }: { typed: TypedCell; now: ReplacedValue },
): string {
  const value = describeValue(typed.value);
  const was = describeValue(typed.replaced.computed);
  const is = describeValue(now.computed);
  const [unitsThen, unitsNow] = [typed.replaced.quantity, now.quantity];
  return unitsThen != null && unitsNow != null && unitsThen !== unitsNow
    ? `${place}: ${cell} was typed as ${value} over ${was} for ${unitsThen} units, and now comes to ${is} for ${unitsNow} units`
    : `${place}: ${cell} was typed as ${value} over ${was}, and now comes to ${is}`;
}
