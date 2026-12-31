import { issue, type Form973Issue } from './rules.js';
import type {
  Form973Part,
  Form973RegimeCode,
  Form973RegimeFamily,
  Form973RegimeType,
  PartFRow,
} from './types.js';

const FAMILIES: Readonly<Record<Form973RegimeType, Form973RegimeFamily>> = {
  PREFERRED_ENTERPRISE: {
    type: 'PREFERRED_ENTERPRISE',
    code: 'PFE',
    technology: false,
    special: false,
  },
  SPECIAL_PREFERRED_ENTERPRISE: {
    type: 'SPECIAL_PREFERRED_ENTERPRISE',
    code: 'SPFE',
    technology: false,
    special: true,
  },
  PREFERRED_TECHNOLOGY_ENTERPRISE: {
    type: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
    code: 'PTE',
    technology: true,
    special: false,
  },
  SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE: {
    type: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
    code: 'SPTE',
    technology: true,
    special: true,
  },
};

/**
 * The form 973 family of a tax-incentive regime name, or `null` for a regime the form is not about
 * (the legacy approved and benefited enterprises). Takes a plain string so the caller can pass the
 * database enum without this module importing it.
 */
export function regimeFamilyOf(regime: string): Form973RegimeFamily | null {
  return Object.hasOwn(FAMILIES, regime) ? FAMILIES[regime as Form973RegimeType] : null;
}

/**
 * The families of the regimes active in a year. Regimes the form is not about are dropped and the
 * result lists each family once, in the order of `Form973RegimeCode`.
 */
export function regimeFamilies(regimes: readonly string[]): Form973RegimeFamily[] {
  const order: Form973RegimeCode[] = ['PFE', 'SPFE', 'PTE', 'SPTE'];
  const found = new Set<Form973RegimeCode>();
  for (const regime of regimes) {
    const family = regimeFamilyOf(regime);
    if (family) {
      found.add(family.code);
    }
  }
  return order.filter(code => found.has(code)).map(code => regimeFamilyByCode(code));
}

function regimeFamilyByCode(code: Form973RegimeCode): Form973RegimeFamily {
  return Object.values(FAMILIES).find(family => family.code === code)!;
}

/** A technological regime (PTE or SPTE) is active. */
export function hasTechnologyRegime(families: readonly Form973RegimeFamily[]): boolean {
  return families.some(family => family.technology);
}

/** A preferred regime (PFE or SPFE) is active. */
export function hasPreferredRegime(families: readonly Form973RegimeFamily[]): boolean {
  return families.some(family => !family.technology);
}

/** A special technological regime (SPTE) is active: field 6 shows "כן". */
export function hasSpteRegime(families: readonly Form973RegimeFamily[]): boolean {
  return families.some(family => family.technology && family.special);
}

// ---------------------------------------------------------------------------------------------
// Which parts apply
// ---------------------------------------------------------------------------------------------

/**
 * - `AVAILABLE`: the part applies and stage 1 computes it;
 * - `NOT_YET_COMPUTED`: the part applies but its calculator is not built yet (stage 2). It is
 *   present, so the form model has its place and stage 2 only fills it;
 * - `NOT_APPLICABLE`: the regime family does not file it.
 */
export type PartStatus = 'AVAILABLE' | 'NOT_YET_COMPUTED' | 'NOT_APPLICABLE';

export interface Form973Applicability {
  parts: Readonly<Record<Form973Part, PartStatus>>;
  /**
   * Part F rows 35 to 38 separately: every row a regime files is computed (rows 35 and 37 for a
   * technological enterprise, from stage 2). Part B (`parts.B`) is
   * `AVAILABLE` once the form is built with Part B's figures (`buildForm973`'s `partB` input);
   * `applicableParts` itself reports it as `NOT_YET_COMPUTED`.
   */
  partFRows: Readonly<Record<PartFRow, PartStatus>>;
  /**
   * `true` when no 973 regime is active: the form is not required. The applicability then falls back
   * to the stage 1 parts so the form can still be previewed (the report is computed anyway, with an
   * INFO issue).
   */
  noRegime: boolean;
}

/**
 * Which parts of the form the active regimes file (docs/form-973/knowledge.md "Which parts apply
 * to which regime"):
 *
 * - PFE / SPFE: A, E, F rows 36 and 38, the declaration (footnote (8) limits Part B to a
 *   technological enterprise, and Parts C and D are about the benefited intangible asset);
 * - PTE / SPTE: A to F, every Part F row.
 *
 * A company holding both kinds files the union. A, E, F and the declaration are computed (rows 35
 * and 37 for a technological enterprise); B is `NOT_YET_COMPUTED` here for a technological
 * enterprise until `buildForm973` builds it. Parts C (the benefited intangible asset) and D (R&D
 * and the nexus ratio) are `AVAILABLE` for one.
 */
export function applicableParts(families: readonly Form973RegimeFamily[]): Form973Applicability {
  const technology = hasTechnologyRegime(families);
  const noRegime = families.length === 0;
  const stage2: PartStatus = technology ? 'NOT_YET_COMPUTED' : 'NOT_APPLICABLE';
  return {
    parts: {
      A: 'AVAILABLE',
      B: stage2,
      C: technology ? 'AVAILABLE' : 'NOT_APPLICABLE',
      D: technology ? 'AVAILABLE' : 'NOT_APPLICABLE',
      E: 'AVAILABLE',
      F: 'AVAILABLE',
      DECLARATION: 'AVAILABLE',
    },
    partFRows: {
      35: technology ? 'AVAILABLE' : 'NOT_APPLICABLE',
      36: 'AVAILABLE',
      37: technology ? 'AVAILABLE' : 'NOT_APPLICABLE',
      38: 'AVAILABLE',
    },
    noRegime,
  };
}

/**
 * The report-level issues of the regime set: `973.regime.noneActive` (INFO) when no preferred or
 * technological regime is active. The form is then not required, but is still computed.
 */
export function regimeIssues(families: readonly Form973RegimeFamily[]): Form973Issue[] {
  return families.length === 0
    ? [
        issue(
          '973.regime.noneActive',
          'No preferred or technological enterprise regime is active in the tax year, so form 973 is not required.',
        ),
      ]
    : [];
}
