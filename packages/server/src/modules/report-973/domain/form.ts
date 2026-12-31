import { applyOverrides, checkOverrides } from './cells.js';
import { buildDeclaration, type DeclarationInput } from './declaration.js';
import { eligibilityFactsFromPartA, type EligibilityResult } from './eligibility.js';
import {
  CHECKBOX_CHECKED,
  PART_A_CELLS,
  resolveFormLayout,
  type Form973LayoutVersion,
} from './form-layout.js';
import { buildPartA, type PartAInput } from './part-a.js';
import { buildPartB, type PartBInput, type PartBValues } from './part-b.js';
import { buildPartC, type BenefitedIntangibleAsset } from './part-c.js';
import { buildPartD, type PartDClassificationRow, type PartDInput } from './part-d.js';
import { buildPartE, type PartECoverage, type PartEInput, type PartERowValues } from './part-e.js';
import {
  buildPartF,
  reconcilePartFTotal,
  type PartFDefaultWithheldReason,
  type PartFInput,
  type PartFReconciliation,
} from './part-f.js';
import {
  applicableParts,
  hasTechnologyRegime,
  regimeIssues,
  type Form973Applicability,
} from './regime.js';
import { issue, type Form973Issue } from './rules.js';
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
  /**
   * Optional (stage 2). The figures of Part B: revenue, R&D, headcounts, R&D employees and the
   * first year of activity. The tax year, the regimes, the overrides and the eligibility facts
   * (fields 3 and 4, read from the final Part A cells) are not repeated here. Without it, Part B
   * is not computed and the form is as in stage 1; a company without a technological regime gets
   * no Part B either way.
   */
  partB?: Omit<PartBInput, 'taxYear' | 'regimes' | 'facts' | 'overrides'> | null;
  partE: PartEInput['rows'];
  /**
   * Optional. The months of each Part E year slot covered by the salary records (see
   * `PartECoverage`); `buildForm973` passes it to `buildPartE` as `coverage`.
   */
  partECoverage?: PartECoverage;
  /**
   * `statutoryRates` are the rates of the active PFE/SPFE regime (SPFE wins when both are active):
   * the caller calls `statutoryTaxRateOf(regime, 'AREA_A', taxYear)` and
   * `statutoryTaxRateOf(regime, 'OTHER', taxYear)` once each. With only a technological regime
   * active the rates are unused (no row 36 default is placed), so `null`s are fine.
   * `technologyRates` are the same for the active technological regime (SPTE wins over PTE), which
   * pick the column of row 35. The production and marketing attributions are the profile's inputs
   * (rows 36 and 37); the nexus ratio comes from Part D, built here.
   */
  partF: Pick<
    PartFInput,
    | 'taxableIncomeAmount'
    | 'specialTaxableIncomeAmount'
    | 'statutoryRates'
    | 'technologyRates'
    | 'productionAttribution'
    | 'marketingAttribution'
  >;
  /**
   * Part C: every benefited intangible asset of the owner, whatever its years (the part picks the
   * ones active in the tax year). Optional: a missing `partC` is no assets.
   */
  partC?: { assets: readonly BenefitedIntangibleAsset[] };
  /**
   * Part D (R&D and the nexus ratio): the R&D lines of the books, their counterparties and the
   * profile's inputs. The assets come from Part C (the ones active in the tax year). Optional: a
   * missing `partD` is "the books could not be read" for a technological enterprise.
   */
  partD?: Omit<PartDInput, 'taxYear' | 'regimes' | 'assets' | 'overrides'>;
  declaration: DeclarationInput;
  /** Cell overrides by cell ID, as stored in the profile. Checked by `checkOverrides`. */
  overrides?: Form973CellOverrides;
}

/**
 * The development area Part F works from. It is the input area, unless a person overrode a box of
 * field 2 (`A.f2.areaA`, `A.f2.other`): then the final boxes decide (both = distributed, keeping
 * the input's Area A share; one = that area; none = not stated), so the override reaches the Part F
 * area checks and the default split. Part A's own area issues (`areaUnanswered`, the share checks)
 * still judge the input area.
 */
export function effectiveArea(
  area: Form973AreaInput,
  partACells: readonly Form973Cell[],
): Form973AreaInput {
  const areaA = partACells.find(cell => cell.id === PART_A_CELLS.areaA);
  const other = partACells.find(cell => cell.id === PART_A_CELLS.otherArea);
  if (areaA?.source !== 'OVERRIDE' && other?.source !== 'OVERRIDE') {
    return area;
  }
  const inAreaA = areaA?.value === CHECKBOX_CHECKED;
  const inOther = other?.value === CHECKBOX_CHECKED;
  if (inAreaA && inOther) {
    return { area: 'DISTRIBUTED', areaAShare: area.areaAShare ?? null };
  }
  return { area: inAreaA ? 'AREA_A' : inOther ? 'OTHER' : null };
}

/** The form: cells by part, derived figures, applicability and every issue. */
export interface Form973 {
  taxYear: number;
  /** The layout version; `null` when the tax year has none (no cells are built then). */
  version: Form973LayoutVersion | null;
  applicableParts: Form973Applicability;
  parts: Readonly<{
    A: Form973Cell[];
    /** Empty unless Part B was computed (`partB` input, technological regime). */
    B: Form973Cell[];
    /** Empty when Part C does not apply (no technological regime). */
    C: Form973Cell[];
    /** Empty when Part D does not apply (no technological regime). */
    D: Form973Cell[];
    E: Form973Cell[];
    F: Form973Cell[];
    DECLARATION: Form973Cell[];
  }>;
  /** All cells, in part order. */
  cells: Form973Cell[];
  /**
   * The Part B figures after overrides and the eligibility tests; `null` when Part B was not
   * computed (no `partB` input, no technological regime, or no layout for the year).
   */
  partB: { values: PartBValues; eligibility: EligibilityResult } | null;
  /** The assets active in the tax year that Part C describes; empty when it does not apply. */
  activeAssets: readonly BenefitedIntangibleAsset[];
  /**
   * Part D after overrides; `null` when it does not apply or the year has no layout. `nexusRatio`
   * (0 to 1) is what Part F row 35 uses (row 37 is the marketing attribution, not ratio-based);
   * `null` when it cannot be computed.
   */
  partD: {
    nexusRatio: number | null;
    qualifyingRd: number | null;
    totalRd: number | null;
    classification: readonly PartDClassificationRow[];
    startDate: string | null;
  } | null;
  /** The Part E figures after overrides, by row. */
  partE: Readonly<Record<PartERow, PartERowValues>> | null;
  /** The Part F figures after overrides. */
  partF: {
    amounts: PartFAmounts;
    totals: Partial<Record<PartFColumn, number>>;
    grandTotal: number;
  } | null;
  /**
   * Part F total against the books' taxable income. `null` when there is nothing to compare: no
   * layout for the year, or the books' income is not known (`null` in the input).
   */
  reconciliation: PartFReconciliation | null;
  issues: Form973Issue[];
}

/**
 * Builds form 973 (Parts A, C, D, E, F, the declaration, and Part B when its figures are given)
 * from one input.
 *
 * It resolves the layout of the tax year (an unknown year gives `version: null`, no cells and a
 * `973.version.unknownYear` issue), reports the regime set, checks the overrides (invalid ones are
 * reported and ignored), builds each part with the valid overrides, and reconciles Part F with the
 * books (skipped with an INFO issue when the row 35 / 36 default was withheld on purpose and no
 * override fills the gap; not done at all, with no issue, when the books' income is `null`). An
 * override of a field 2 box reaches Part F's area checks and default split, and an override of
 * Part D's ratio (`D.r27.total`) reaches row 35: Part D is built first and Part F uses its final
 * `nexusRatio`.
 * Issues come in that order. Part B (stage 2) is built from the optional `partB` input, after
 * Part A, because its eligibility tests read fields 3 and 4 of the final Part A cells; its issues
 * follow Part A's, Part C's follow Part B's and Part D's follow Part C's. Part B is listed in
 * `applicableParts` as not yet computed when no `partB` input was given.
 */
export function buildForm973(input: Form973Input): Form973 {
  let applicability = applicableParts(input.regimes);
  const issues: Form973Issue[] = [];
  const resolved = resolveFormLayout(input.taxYear);
  issues.push(...resolved.issues, ...regimeIssues(input.regimes));
  const layout = resolved.layout;
  if (layout === null) {
    return {
      taxYear: input.taxYear,
      version: null,
      applicableParts: applicability,
      parts: { A: [], B: [], C: [], D: [], E: [], F: [], DECLARATION: [] },
      cells: [],
      partB: null,
      activeAssets: [],
      partD: null,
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
  // Part B reads fields 3 and 4 as they print, so it comes after Part A.
  const partB =
    input.partB === undefined || input.partB === null
      ? null
      : buildPartB({
          ...input.partB,
          taxYear: input.taxYear,
          regimes: input.regimes,
          facts: eligibilityFactsFromPartA(partA.cells, input.partA.approval.authority),
          overrides,
        });
  if (partB?.applicable) {
    applicability = { ...applicability, parts: { ...applicability.parts, B: 'AVAILABLE' } };
  }
  // An override of a Part B cell has nothing to act on when Part B was not built: say so.
  const partBIssues: Form973Issue[] = [...(partB?.issues ?? [])];
  const unusedPartBOverrides = partB?.applicable
    ? []
    : Object.keys(overrides).filter(id => id.startsWith('B.'));
  if (unusedPartBOverrides.length > 0) {
    const reason =
      input.partB === undefined || input.partB === null
        ? 'no Part B figures were given'
        : 'the enterprise has no technological regime';
    partBIssues.push(
      issue(
        '973.partB.overrideNotApplied',
        `${unusedPartBOverrides.length} override${unusedPartBOverrides.length === 1 ? '' : 's'} of Part B cells (${unusedPartBOverrides.join(', ')}) had no effect: Part B was not computed, because ${reason}.`,
        unusedPartBOverrides[0],
      ),
    );
  }
  const partC = buildPartC({
    taxYear: input.taxYear,
    regimes: input.regimes,
    assets: input.partC?.assets ?? [],
    overrides,
  });
  const partD = buildPartD({
    taxYear: input.taxYear,
    regimes: input.regimes,
    assets: partC.activeAssets,
    lines: input.partD?.lines ?? null,
    ...input.partD,
    overrides,
  });
  const partE = buildPartE({
    rows: input.partE,
    ...(input.partECoverage === undefined ? {} : { coverage: input.partECoverage }),
    overrides,
  });
  const partF = buildPartF({
    ...input.partF,
    nexusRatio: partD.applicable ? partD.nexusRatio : null,
    regimes: input.regimes,
    area: effectiveArea(input.area, partA.cells),
    overrides,
  });
  // Without books (a null taxable income or 991 income) there is nothing to reconcile with: no
  // reconciliation and no issue, even when row 36 is overridden. Otherwise a default withheld on
  // purpose makes the total differ from the books by design, and an override that fills the gap
  // re-enables the check.
  const { taxableIncomeAmount, specialTaxableIncomeAmount } = input.partF;
  // Which overrides fill the gap a withheld default leaves, per reason: without a nexus ratio both
  // row 35 and row 38 must be overridden (the message says so); in a loss year or with attributions
  // above the income any cell of rows 35 to 38 counts; the other reasons concern rows 35 to 37.
  // With several reasons every one must be covered.
  const overriddenRows = new Set(
    partF.cells
      .filter(cell => cell.source === 'OVERRIDE')
      .map(cell => /^F\.r(\d\d)\./.exec(cell.id)?.[1])
      .filter((row): row is string => row !== undefined),
  );
  const anyOf = (rows: readonly string[]) => rows.some(row => overriddenRows.has(row));
  const reasonFilled = (reason: PartFDefaultWithheldReason): boolean => {
    switch (reason) {
      case 'NO_NEXUS_RATIO': {
        return overriddenRows.has('35') && overriddenRows.has('38');
      }
      case 'LOSS_YEAR':
      case 'ATTRIBUTION_EXCEEDS_INCOME': {
        return anyOf(['35', '36', '37', '38']);
      }
      case 'NO_BOOKS': {
        return false;
      }
      default: {
        return anyOf(['35', '36', '37']);
      }
    }
  };
  const unfilledReasons = partF.defaultWithheldReasons.filter(reason => !reasonFilled(reason));
  // Production and marketing attributions come from the profile; an override of their cells does
  // not change the base of row 35, which the accountant may not expect.
  const overriddenAttributionCell = partF.cells.find(
    cell => /^F\.r3[67]\./.test(cell.id) && cell.source === 'OVERRIDE',
  );
  const attributionOverriddenIssues =
    hasTechnologyRegime(input.regimes) && overriddenAttributionCell !== undefined
      ? [
          issue(
            '973.partF.attributionOverridden',
            `Row 36 or 37 is overridden (${overriddenAttributionCell.id}), but the base of row 35 is computed from the production and marketing attributions of the profile, not from these cells. To change the base, edit the attributions in the profile.`,
            overriddenAttributionCell.id,
          ),
        ]
      : [];
  const reconciliation =
    taxableIncomeAmount === null || specialTaxableIncomeAmount === null
      ? null
      : reconcilePartFTotal({
          partFTotal: partF.grandTotal,
          taxableIncomeAmount,
          specialTaxableIncomeAmount,
          ...(unfilledReasons.length === 0 ? {} : { skipReasons: unfilledReasons }),
        });
  // The declaration cells are the profile's own answers: an override replaces them like any other.
  const declaration = applyOverrides(buildDeclaration(input.declaration), overrides);
  issues.push(
    ...partA.issues,
    ...partBIssues,
    ...partC.issues,
    ...partD.issues,
    ...partE.issues,
    ...partF.issues,
    ...attributionOverriddenIssues,
    ...(reconciliation?.issues ?? []),
  );

  return {
    taxYear: input.taxYear,
    version: layout.version,
    applicableParts: applicability,
    parts: {
      A: partA.cells,
      B: partB?.cells ?? [],
      C: partC.cells,
      D: partD.cells,
      E: partE.cells,
      F: partF.cells,
      DECLARATION: declaration,
    },
    cells: [
      ...partA.cells,
      ...(partB?.cells ?? []),
      ...partC.cells,
      ...partD.cells,
      ...partE.cells,
      ...partF.cells,
      ...declaration,
    ],
    partB:
      partB?.applicable && partB.values && partB.eligibility
        ? { values: partB.values, eligibility: partB.eligibility }
        : null,
    activeAssets: partC.activeAssets,
    partD: partD.applicable
      ? {
          nexusRatio: partD.nexusRatio,
          qualifyingRd: partD.qualifyingRd,
          totalRd: partD.totalRd,
          classification: partD.classification,
          startDate: partD.startDate,
        }
      : null,
    partE: partE.values,
    partF: { amounts: partF.amounts, totals: partF.totals, grandTotal: partF.grandTotal },
    reconciliation,
    issues,
  };
}
