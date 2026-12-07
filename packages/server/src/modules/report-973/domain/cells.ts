import type { CellDefinition } from './form-layout.js';
import { issue, type Form973Issue } from './rules.js';
import type {
  Form973Cell,
  Form973CellOverrides,
  Form973CellSource,
  Form973CellValue,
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

/**
 * One `973.override.unknownCell` warning per override whose cell ID is not in the layout. The part
 * builders ignore overrides that are not theirs, so a typo would vanish without this check.
 */
export function unknownOverrideIssues(
  cells: readonly CellDefinition[],
  overrides: Form973CellOverrides,
): Form973Issue[] {
  const known = new Set(cells.map(cell => cell.id));
  return Object.keys(overrides)
    .filter(id => !known.has(id))
    .map(id => issue('973.override.unknownCell', `The override of "${id}" matches no cell.`, id));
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

/** The number, or `null` when it is not a finite number. */
export function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
