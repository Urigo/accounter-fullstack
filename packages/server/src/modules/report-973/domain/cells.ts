import {
  CHECKBOX_CHECKED,
  CHECKBOX_UNCHECKED,
  PART_A_CELLS,
  PART_D_RATIO_CELL,
  partDCellId,
  partFTotalCellId,
  type CellDefinition,
} from './form-layout.js';
import { issue, type Form973Issue } from './rules.js';
import {
  Form973CellOverrides,
  Form973CellSource,
  Form973CellValue,
  PART_F_COLUMNS,
  type Form973Cell,
} from './types.js';

/**
 * A cell the domain computed (or that the caller supplied from system data). `computedValue`
 * equals `value`: it is what an override would replace.
 */
export function computedCell(id: string, value: Form973CellValue | null): Form973Cell {
  return { id, value, source: 'COMPUTED', computedValue: value };
}

/** A cell holding an answer a person gave in the profile; there is no computed value behind it. */
export function inputCell(id: string, value: Form973CellValue | null): Form973Cell {
  return { id, value, source: 'INPUT', computedValue: null };
}

/**
 * The override of a cell, if the caller has one. A cell with an override keeps what the domain
 * computed in `computedValue`, so a screen can show both and offer to revert.
 */
export function applyOverride(cell: Form973Cell, overrides: Form973CellOverrides): Form973Cell {
  if (!Object.hasOwn(overrides, cell.id)) {
    return cell;
  }
  const source: Form973CellSource = 'OVERRIDE';
  return { id: cell.id, value: overrides[cell.id]!, source, computedValue: cell.computedValue };
}

/** `applyOverride` over a list of cells. */
export function applyOverrides(
  cells: readonly Form973Cell[],
  overrides: Form973CellOverrides,
): Form973Cell[] {
  return cells.map(cell => applyOverride(cell, overrides));
}

/** A checkbox override may be the printed box or boolean-ish text, as the profile stores it. */
function checkboxOverride(value: Form973CellValue): string | null {
  if (value === CHECKBOX_CHECKED || value === CHECKBOX_UNCHECKED) {
    return value;
  }
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (text === 'true') {
      return CHECKBOX_CHECKED;
    }
    if (text === 'false') {
      return CHECKBOX_UNCHECKED;
    }
  }
  return null;
}

/** The total columns of Part D's grid (rows 20 to 26): each is Israel plus abroad. */
const PART_D_TOTAL_CELLS: readonly string[] = ([20, 21, 22, 23, 24, 25, 26] as const).flatMap(row =>
  (row === 25
    ? (['totalQualifying'] as const)
    : (['totalQualifying', 'totalNonQualifying'] as const)
  ).map(column => partDCellId(row, column)),
);

/**
 * Cells whose value is not a decision of the profile, with why: the title follows the tax year, the
 * Part F column totals are the sum of the cells above them (override a row instead), and so are the
 * total columns of Part D (override the Israel or abroad cell).
 */
const NON_OVERRIDABLE_CELLS: ReadonlyMap<string, string> = new Map([
  [PART_A_CELLS.taxYear, 'this cell is the form title and follows the tax year'],
  ...PART_F_COLUMNS.map((column): [string, string] => [
    partFTotalCellId(column),
    'a Part F total is computed from the cells above it; override a cell of a row instead',
  ]),
  ...PART_D_TOTAL_CELLS.map((id): [string, string] => [
    id,
    'a Part D total is the sum of the Israel and abroad cells next to it; override one of those instead',
  ]),
]);

/** A date override is ISO text `yyyy-mm-dd` naming a real day; it is returned as the form prints it. */
function isoDateOverride(value: Form973CellValue): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? formatFormDate(value) : null;
}

/**
 * Checks overrides against the layout and returns the usable ones.
 *
 * - `973.override.unknownCell`: the cell ID is not in the layout (the part builders ignore
 *   overrides that are not theirs, so a typo would vanish without this check);
 * - `973.override.invalidValue`: text on a number or percent cell (except a text the cell lists in
 *   its `options`, such as "מעל 75" in Part B row 12), a choice that is not one of the
 *   cell's options, a checkbox that is not ☑, ☐, `true` or `false`, a date that is not ISO
 *   `yyyy-mm-dd` text, a nexus ratio (`D.r27.total`) outside 0 to 100, or any override of
 *   `A.taxYear` (the title follows the tax year), of a Part F total `F.total.<column>` or of a
 *   Part D total column (totals are computed).
 *
 * `valid` holds only the overrides that passed, with a boolean-ish checkbox value normalised to
 * ☑ / ☐ and a date formatted as `dd/mm/yyyy` (`formatFormDate`). Callers pass `valid` to the part
 * builders, so a bad override is ignored, as the rule says.
 */
export function checkOverrides(
  cells: readonly CellDefinition[],
  overrides: Form973CellOverrides,
): { valid: Form973CellOverrides; issues: Form973Issue[] } {
  const byId = new Map(cells.map(cell => [cell.id, cell]));
  const valid: Record<string, Form973CellValue> = {};
  const issues: Form973Issue[] = [];
  for (const [id, value] of Object.entries(overrides)) {
    const definition = byId.get(id);
    if (!definition) {
      issues.push(
        issue('973.override.unknownCell', `The override of "${id}" matches no cell.`, id),
      );
      continue;
    }
    let accepted: Form973CellValue | null = value;
    let problem: string | null = null;
    const notOverridable = NON_OVERRIDABLE_CELLS.get(id);
    if (notOverridable !== undefined) {
      problem = notOverridable;
      issues.push(
        issue(
          '973.override.invalidValue',
          `The override ${JSON.stringify(value)} of "${id}" was ignored: ${problem}.`,
          id,
        ),
      );
      continue;
    }
    switch (definition.kind) {
      case 'date': {
        accepted = isoDateOverride(value);
        if (accepted === null) {
          problem = 'a date must be ISO text, yyyy-mm-dd';
        }
        break;
      }
      case 'number':
      case 'percent': {
        // A number cell may list texts it can print instead of a number (Part B rows 12 and 15).
        const printsText = typeof value === 'string' && definition.options?.includes(value);
        if (!printsText && (typeof value !== 'number' || !Number.isFinite(value))) {
          problem = definition.options
            ? `a number, or one of ${definition.options.join(' / ')}, is needed`
            : 'a number is needed';
        } else if (
          id === PART_D_RATIO_CELL &&
          typeof value === 'number' &&
          (value < 0 || value > 100)
        ) {
          problem = 'the nexus ratio is a percentage from 0 to 100';
        }
        break;
      }
      case 'choice': {
        if (typeof value !== 'string' || !definition.options?.includes(value)) {
          problem = `it must be one of ${definition.options?.join(' / ') ?? 'the options'}`;
        }
        break;
      }
      case 'checkbox': {
        accepted = checkboxOverride(value);
        if (accepted === null) {
          problem = `it must be ${CHECKBOX_CHECKED}, ${CHECKBOX_UNCHECKED}, true or false`;
        }
        break;
      }
      default: {
        break;
      }
    }
    if (problem === null && accepted !== null) {
      valid[id] = accepted;
    } else {
      issues.push(
        issue(
          '973.override.invalidValue',
          `The override ${JSON.stringify(value)} of "${id}" was ignored: ${problem}.`,
          id,
        ),
      );
    }
  }
  return { valid, issues };
}

/** `2024-03-31` as the form prints a date, `31/03/2024`; anything else is returned unchanged. */
export function formatFormDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

/** Rounds half away from zero, so −2.5 becomes −3 like 2.5 becomes 3. */
export function roundHalfAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/** Rounds half away from zero to a number of decimals: `roundToDecimals(12.25, 1)` is 12.3. */
export function roundToDecimals(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return roundHalfAwayFromZero(value * factor) / factor;
}

/** The number, or `null` when it is not a finite number. */
export function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
