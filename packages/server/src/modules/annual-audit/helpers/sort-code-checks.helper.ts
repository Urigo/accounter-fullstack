export type SortCodeEntityKind = 'BUSINESS' | 'TAX_CATEGORY';

export interface SortCodeGapRow {
  id: string | null;
  name: string | null;
  type: string | null;
  sort_code: number | null;
  /** the IRS code the reports use: the entity's own, else its sort code's default */
  irs_code: number | null;
}

export interface SortCodeCheckEntity {
  id: string;
  name: string;
  kind: SortCodeEntityKind;
  sortCode: number | null;
}

export interface SortCodeChecks {
  /** blocks the step: the reports cannot place these accounts at all */
  missingSortCode: SortCodeCheckEntity[];
  /** informational: the account has a sort code, but the reports find no IRS code for it */
  missingIrsCode: SortCodeCheckEntity[];
}

/**
 * Splits the accounts of the audited year's ledger that lack a code into those with no sort code
 * and those with a sort code but no IRS code. The rows keep their order (by name).
 */
export function splitSortCodeGaps(rows: readonly SortCodeGapRow[]): SortCodeChecks {
  const checks: SortCodeChecks = { missingSortCode: [], missingIrsCode: [] };
  for (const row of rows) {
    if (!row.id) continue;
    const entity: SortCodeCheckEntity = {
      id: row.id,
      name: row.name ?? row.id,
      kind: row.type === 'tax_category' ? 'TAX_CATEGORY' : 'BUSINESS',
      sortCode: row.sort_code,
    };
    if (row.sort_code == null) {
      checks.missingSortCode.push(entity);
    } else if (row.irs_code == null) {
      checks.missingIrsCode.push(entity);
    }
  }
  return checks;
}
