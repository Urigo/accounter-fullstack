import { createContext, useContext } from 'react';

/** What the sheets of a computed tax form need to let a person type over a cell */
export type FormEditing = {
  saving: boolean;
  /**
   * Saves values typed over cells; a null value puts the cell back to what is computed. Resolves
   * to whether it saved.
   */
  saveCells: (cells: { cellId: string; value: string | null }[]) => Promise<boolean>;
};

/** Null when the form is read-only: the final copy, a locked year, or a failed read */
export const FormEditingContext = createContext<FormEditing | null>(null);

export function useFormEditing(): FormEditing | null {
  return useContext(FormEditingContext);
}
