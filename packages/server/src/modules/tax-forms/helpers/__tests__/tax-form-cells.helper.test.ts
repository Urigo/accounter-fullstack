import { describe, expect, it } from 'vitest';
import { cellsToStore, markCells, type TaxFormCellState } from '../tax-form-cells.helper.js';

const cell = (
  cellId: string,
  value: string | null,
  computed: string | null,
  typed = false,
): TaxFormCellState => ({ cellId, value, computed, typed });

const marksOf = (cells: TaxFormCellState[], draft: TaxFormCellState[] | null) =>
  Object.fromEntries(
    markCells(cells, draft && cellsToStore(draft)).map(
      ({ cellId, overridden, changedSinceDraft }) => [cellId, [overridden, changedSinceDraft]],
    ),
  );

describe('markCells', () => {
  it('marks a typed value over a computed one, also when the two are equal or it is 0', () => {
    const cells = [
      cell('equal', '5', '5', true),
      cell('zero', '0', '5', true),
      cell('onlyTyped', '5', null, true),
      cell('computed', '5', '5'),
    ];
    expect(marksOf(cells, null)).toEqual({
      equal: [true, false],
      zero: [true, false],
      onlyTyped: [false, false],
      computed: [false, false],
    });
  });

  it('marks what is computed differently since the draft, typed over or not', () => {
    const draft = [
      cell('both', '1', '5', true),
      cell('changed', '5', '5'),
      cell('typedSince', '5', '5'),
      cell('same', '5', '5'),
    ];
    const now = [
      cell('both', '1', '6', true),
      cell('changed', '6', '6'),
      cell('typedSince', '9', '5', true),
      cell('same', '5', '5'),
      cell('new', '7', '7'),
    ];
    expect(marksOf(now, draft)).toEqual({
      both: [true, true],
      changed: [false, true],
      typedSince: [true, false],
      same: [false, false],
      new: [false, true],
    });
  });

  it('lists a computed cell that is gone, and not a typed one that was cleared', () => {
    const draft = [cell('gone', '5', '5'), cell('cleared', '5', null, true)];
    expect(markCells([], cellsToStore(draft))).toEqual([
      {
        cellId: 'gone',
        value: null,
        computedValue: null,
        typed: false,
        overridden: false,
        draftComputedValue: '5',
        changedSinceDraft: true,
      },
    ]);
  });
});
