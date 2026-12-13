import { createContext, useContext } from 'react';
import type { CellOverrideValue } from './helpers.js';

/**
 * What the sheet needs to let a person override a cell: the overrides saved in the year's profile
 * and a way to save the whole list (a block of the profile is replaced as a whole). Provided by the
 * page once the profile loads; a sheet rendered without it, in a test or a preview, is read-only.
 */
export type Form973Editing = {
  /** The overrides saved in the profile of the year */
  overrides: readonly CellOverrideValue[];
  saving: boolean;
  /** Saves the full list of overrides, then refreshes the report. Resolves to whether it saved */
  saveOverrides: (overrides: CellOverrideValue[], what: string) => Promise<boolean>;
};

export const Form973EditingContext = createContext<Form973Editing | null>(null);

/** The editing the page offers, or null when the sheet is read-only */
export function useForm973Editing(): Form973Editing | null {
  return useContext(Form973EditingContext);
}
