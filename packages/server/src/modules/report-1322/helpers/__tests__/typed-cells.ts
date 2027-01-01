import { NOTHING_REPLACED, type TypedCell } from '../../../reports/helpers/typed-cells.helper.js';

/** Typed values as they are stored, for a test that does not ask what they were typed over */
export const typedCells = (values: Record<string, string>): Record<string, TypedCell> =>
  Object.fromEntries(
    Object.entries(values).map(([cellId, value]) => [
      cellId,
      { value, replaced: NOTHING_REPLACED },
    ]),
  );
