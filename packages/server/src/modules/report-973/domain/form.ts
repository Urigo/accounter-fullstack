import { applyOverrides, checkOverrides } from './cells.js';
import { buildDeclaration, type DeclarationInput } from './declaration.js';
import { resolveFormLayout, type Form973LayoutVersion } from './form-layout.js';
import { buildPartA, type PartAInput } from './part-a.js';
import { buildPartE, type PartEInput, type PartERowValues } from './part-e.js';
import {
  buildPartF,
  reconcilePartFTotal,
  type PartFInput,
  type PartFReconciliation,
} from './part-f.js';
import { applicableParts, regimeIssues, type Form973Applicability } from './regime.js';
import type { Form973Issue } from './rules.js';
import type {
  Form973AreaInput,
  Form973Cell,
  Form973CellOverrides,
  Form973RegimeFamily,
  PartERow,
  PartFAmounts,
  PartFColumn,
} from './types.js';

/**
 * Everything the stage 1 form is built from, in one plain object: the server module loads its data
 * (regimes, company identity, salaries, tax amounts, the 973 profile) and maps it onto this, then
 * calls `buildForm973`. The tax year comes in once and the development area once; Parts A and F
 * both use them.
 */
export interface Form973Input {
  taxYear: number;
  /** The families of the regimes active in the year (see `regimeFamilies`). */
  regimes: readonly Form973RegimeFamily[];
  /** Field 2 and the Area A share (percent) that Part F splits by. */
  area: Form973AreaInput;
  partA: Omit<PartAInput, 'taxYear' | 'regimes' | 'area' | 'overrides'>;
  partE: PartEInput['rows'];
  partF: Pick<PartFInput, 'taxableIncomeAmount' | 'specialTaxableIncomeAmount' | 'statutoryRates'>;
  declaration: DeclarationInput;
  /** Cell overrides by cell ID, as stored in the profile. Checked by `checkOverrides`. */
  overrides?: Form973CellOverrides;
}

/** The form: cells by part, derived figures, applicability and every issue. */
export interface Form973 {
  taxYear: number;
  /** The layout version; `null` when the tax year has none (no cells are built then). */
  version: Form973LayoutVersion | null;
  applicableParts: Form973Applicability;
  parts: Readonly<{
    A: Form973Cell[];
    E: Form973Cell[];
    F: Form973Cell[];
    DECLARATION: Form973Cell[];
  }>;
  /** All cells, in part order. */
  cells: Form973Cell[];
  /** The Part E figures after overrides, by row. */
  partE: Readonly<Record<PartERow, PartERowValues>> | null;
  /** The Part F figures after overrides. */
  partF: {
    amounts: PartFAmounts;
    totals: Partial<Record<PartFColumn, number>>;
    grandTotal: number;
  } | null;
  /** Part F total against the books' taxable income. */
  reconciliation: PartFReconciliation | null;
  issues: Form973Issue[];
}

/**
 * Builds the stage 1 form 973 (Parts A, E, F rows 36 and 38, the declaration) from one input.
 *
 * It resolves the layout of the tax year (an unknown year gives `version: null`, no cells and a
 * `973.version.unknownYear` issue), reports the regime set, checks the overrides (invalid ones are
 * reported and ignored), builds each part with the valid overrides, and reconciles Part F with the
 * books. Issues come in that order. Parts B to D and rows 35 and 37 are listed in
 * `applicableParts` as not yet computed for a technological enterprise.
 */
export function buildForm973(input: Form973Input): Form973 {
  const applicability = applicableParts(input.regimes);
  const issues: Form973Issue[] = [];
  const resolved = resolveFormLayout(input.taxYear);
  issues.push(...resolved.issues, ...regimeIssues(input.regimes));
  const layout = resolved.layout;
  if (layout === null) {
    return {
      taxYear: input.taxYear,
      version: null,
      applicableParts: applicability,
      parts: { A: [], E: [], F: [], DECLARATION: [] },
      cells: [],
      partE: null,
      partF: null,
      reconciliation: null,
      issues,
    };
  }

  const { valid: overrides, issues: overrideProblems } = checkOverrides(
    layout.cells,
    input.overrides ?? {},
  );
  issues.push(...overrideProblems);

  const partA = buildPartA({
    ...input.partA,
    taxYear: input.taxYear,
    regimes: input.regimes,
    area: input.area,
    overrides,
  });
  const partE = buildPartE({ rows: input.partE, overrides });
  const partF = buildPartF({
    ...input.partF,
    regimes: input.regimes,
    area: input.area,
    overrides,
  });
  const reconciliation = reconcilePartFTotal({
    partFTotal: partF.grandTotal,
    taxableIncomeAmount: input.partF.taxableIncomeAmount,
    specialTaxableIncomeAmount: input.partF.specialTaxableIncomeAmount,
  });
  // The declaration cells are the profile's own answers: an override replaces them like any other.
  const declaration = applyOverrides(buildDeclaration(input.declaration), overrides);
  issues.push(...partA.issues, ...partE.issues, ...partF.issues, ...reconciliation.issues);

  return {
    taxYear: input.taxYear,
    version: layout.version,
    applicableParts: applicability,
    parts: { A: partA.cells, E: partE.cells, F: partF.cells, DECLARATION: declaration },
    cells: [...partA.cells, ...partE.cells, ...partF.cells, ...declaration],
    partE: partE.values,
    partF: { amounts: partF.amounts, totals: partF.totals, grandTotal: partF.grandTotal },
    reconciliation,
    issues,
  };
}
