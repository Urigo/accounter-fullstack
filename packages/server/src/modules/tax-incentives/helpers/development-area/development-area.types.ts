/** What a row of the development area A list covers; see `area-a-localities.data.ts`. */
export type AreaAEntryScope = 'LOCALITY' | 'INDUSTRIAL_ZONE' | 'HIGH_TECH_ONLY';

/** A row of a published development area A list. */
export interface AreaAEntry {
  /** CBS locality code; `null` where the publication gives none. */
  code: number | null;
  /** The name as published (Hebrew). */
  name: string;
  scope: AreaAEntryScope;
}

/** A published development area A list and the tax years it covers (both inclusive). */
export interface AreaAList {
  fromYear: number;
  toYear: number;
  /** Where the list comes from, for the explanation shown with a result. */
  source: string;
  entries: readonly AreaAEntry[];
}
