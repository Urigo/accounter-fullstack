import type { TaxFormCell } from '../../../__generated__/types.js';

/** A cell of a form as it comes out now */
export type TaxFormCellState = {
  cellId: string;
  /** What the form shows, as text; null for an empty cell */
  value: string | null;
  /** What Accounter fills the cell with when nobody types in it; null when it has nothing */
  computed: string | null;
  /** Whether the value is one a person stored, equal to the computed one or not */
  typed: boolean;
};

export type StoredTaxFormCells = Record<string, Omit<TaxFormCellState, 'cellId'>>;

/** The cells as a draft stores them */
export function cellsToStore(cells: readonly TaxFormCellState[]): StoredTaxFormCells {
  return Object.fromEntries(
    cells.map(({ cellId, value, computed, typed }) => [cellId, { value, computed, typed }]),
  );
}

/**
 * The cells with their two marks, which do not depend on each other: a person typed over what
 * Accounter fills in (`overridden`), and Accounter now computes something else than when the draft
 * was saved (`changedSinceDraft`). A computed cell that the draft had and the form no longer has is
 * listed too, empty. Without a draft nothing is changed.
 */
export function markCells(
  cells: readonly TaxFormCellState[],
  draft: StoredTaxFormCells | null,
): TaxFormCell[] {
  const present = new Set(cells.map(({ cellId }) => cellId));
  const gone = Object.entries(draft ?? {})
    .filter(([cellId, { computed }]) => computed !== null && !present.has(cellId))
    .map(([cellId]): TaxFormCellState => ({ cellId, value: null, computed: null, typed: false }));
  return [...cells, ...gone].map(({ cellId, value, computed, typed }) => {
    const before = draft && Object.hasOwn(draft, cellId) ? draft[cellId]!.computed : null;
    return {
      cellId,
      value,
      computedValue: computed,
      typed,
      overridden: typed && computed !== null,
      draftComputedValue: before,
      changedSinceDraft: draft !== null && before !== computed,
    };
  });
}
