import { createContext, useContext } from 'react';

/** What the sheets need to let a person type over a cell */
export type Report1322Editing = {
  saving: boolean;
  /**
   * Saves values typed over cells; a null value puts the cell back to what is computed. Resolves
   * to whether it saved.
   */
  saveCells: (cells: { cellId: string; value: string | null }[]) => Promise<boolean>;
};

/** Null when the forms are read-only: the final copy, a locked year, or a failed read */
export const Report1322EditingContext = createContext<Report1322Editing | null>(null);

export function useReport1322Editing(): Report1322Editing | null {
  return useContext(Report1322EditingContext);
}
