import type { Form973Part, Form973Severity } from './types.js';

/** What the registry says about one rule. The ID is the stable key the UI and the docs use. */
interface RuleMeta {
  id: string;
  severity: Form973Severity;
  /** The part of the form the rule is about; `null` for rules about the report as a whole. */
  part: Form973Part | null;
  description: string;
}

/**
 * Every stage 1 validation rule of form 973, in catalogue order.
 *
 * A rule ID lives in three places, kept equal by tests (the discipline of `opcn1214-generator`):
 *
 * 1. here (`RULES`, metadata: severity, part, description);
 * 2. a row of the "Rule IDs" table in `docs/form-973/knowledge.md` §5
 *    (`__tests__/rules-docs-sync.test.ts`);
 * 3. a pass case and a fail case in `RULE_CASES` (`__tests__/rule-cases.ts`, typed per `RuleId`,
 *    run by `__tests__/rules.test.ts`).
 *
 * Severity lives only here: `issue()` reads it from the registry, so a rule never reports with a
 * severity other than the documented one. Stage 2 rules (Parts B to D, nexus) are added with their
 * calculators.
 */
export const RULES = [
  {
    id: '973.version.unknownYear',
    severity: 'ERROR',
    part: null,
    description: 'The tax year has no supported form layout version.',
  },
  {
    id: '973.regime.noneActive',
    severity: 'INFO',
    part: null,
    description:
      'No preferred or technological enterprise regime is active in the tax year: the form is not required. It is still computed, as for a preferred enterprise.',
  },
  {
    id: '973.override.unknownCell',
    severity: 'WARNING',
    part: null,
    description: 'An override names a cell that is not in the form layout; it was ignored.',
  },
  {
    id: '973.partA.identityMissing',
    severity: 'WARNING',
    part: 'A',
    description:
      'A mandatory identity cell is blank: company name, tax file number, address, assessment office or incorporation date.',
  },
  {
    id: '973.partA.fileNumberFormat',
    severity: 'WARNING',
    part: 'A',
    description: 'The tax file number is not 9 digits.',
  },
  {
    id: '973.partA.areaUnanswered',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 2 (place of activity) is unanswered: no regime states a development area, so neither box is ticked.',
  },
  {
    id: '973.partA.distributedShareInvalid',
    severity: 'ERROR',
    part: 'A',
    description:
      'A distributed enterprise (field 2 shows both boxes) has an Area A share that is not strictly between 0 and 1.',
  },
  {
    id: '973.partA.competitiveUnanswered',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 5 (competitive enterprise) is unanswered for a preferred enterprise: the 901א competitiveness test is undetermined and no indirect-exporter answer was given.',
  },
  {
    id: '973.partA.spteGroupRevenueMissing',
    severity: 'WARNING',
    part: 'A',
    description:
      'A special preferred technological enterprise has no group revenue (NIS billions) for field 6.',
  },
  {
    id: '973.partA.spteGroupRevenueThreshold',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 6 contradicts the group revenue threshold: an SPTE needs group revenue of at least NIS 10 billion, and a group at or above it is an SPTE.',
  },
  {
    id: '973.partA.regulation10AfterTransition',
    severity: 'ERROR',
    part: 'A',
    description:
      'Field 7 (regulation 10, the transitional provision) shows "כן" for a tax year after 2021: it applied only to 2017 to 2021.',
  },
  {
    id: '973.partA.regulation10Unanswered',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 7 (regulation 10) is unanswered for a tax year up to 2021, where it is a per-year answer.',
  },
  {
    id: '973.partE.valueMissing',
    severity: 'WARNING',
    part: 'E',
    description:
      'A Part E input is missing (a baseline year or the tax year), so the cells derived from it are blank.',
  },
  {
    id: '973.partE.negativeValue',
    severity: 'ERROR',
    part: 'E',
    description: 'A Part E headcount or salary input is negative.',
  },
  {
    id: '973.partE.zeroBaseline',
    severity: 'WARNING',
    part: 'E',
    description:
      'The two-year average of a Part E row is 0: the change rate (column 30) is undefined and left blank.',
  },
  {
    id: '973.partE.groupBelowIsrael',
    severity: 'WARNING',
    part: 'E',
    description:
      'A group figure (row 32 or 34) is below the matching Israel figure (row 31 or 33): the group includes Israel.',
  },
  {
    id: '973.partF.disallowedCell',
    severity: 'ERROR',
    part: 'F',
    description:
      'A Part F cell holds a value although the form does not allow that row and rate column to be filled.',
  },
  {
    id: '973.partF.rowNotApplicable',
    severity: 'ERROR',
    part: 'F',
    description:
      'A Part F row 35 or 37 holds a value for a preferred enterprise: those rows belong to technological enterprises.',
  },
  {
    id: '973.partF.specialRateWithoutSpte',
    severity: 'ERROR',
    part: 'F',
    description:
      'The 6% cell of row 35 holds a value but no special technological regime is active.',
  },
  {
    id: '973.partF.areaMismatch',
    severity: 'ERROR',
    part: 'F',
    description:
      'A rate column contradicts the place of activity (field 2): 5% and 7.5% are Area A rates, 8%, 12% and 16% are other-area rates, and both sets only fit a distributed enterprise.',
  },
  {
    id: '973.partF.rateRegimeMismatch',
    severity: 'WARNING',
    part: 'F',
    description:
      'A rate column of row 36 does not belong to any active regime (5% and 8% to a special preferred enterprise, 7.5% and 16% to a preferred enterprise, 7.5% and 12% to a technological one).',
  },
  {
    id: '973.partF.distributedShareMissing',
    severity: 'WARNING',
    part: 'F',
    description:
      'A distributed enterprise has no Area A share, so the row 36 amount could not be split between the Area A and the other-area columns.',
  },
  {
    id: '973.partF.noRateColumn',
    severity: 'WARNING',
    part: 'F',
    description:
      'The statutory rate of the regime is unknown or has no Part F column in the form version (for example a historical rate), so the row 36 amount was not placed.',
  },
  {
    id: '973.partF.technologyRowsPending',
    severity: 'INFO',
    part: 'F',
    description:
      'A technological enterprise is active: rows 35 and 37 and the production attribution of row 36 are not computed yet, so no default split was made.',
  },
  {
    id: '973.partF.totalMismatch',
    severity: 'WARNING',
    part: 'F',
    description:
      'The Part F total differs from the books taxable income (taxableIncomeAmount plus the sort code 991 income) by more than the tolerance.',
  },
] as const satisfies readonly RuleMeta[];

/** A stable rule ID, e.g. `973.partF.disallowedCell`. */
export type RuleId = (typeof RULES)[number]['id'];

const RULES_BY_ID: ReadonlyMap<string, (typeof RULES)[number]> = new Map(
  RULES.map(rule => [rule.id, rule]),
);

/** The registry entry of a rule. */
export function ruleMeta(id: RuleId): (typeof RULES)[number] {
  const meta = RULES_BY_ID.get(id);
  if (!meta) {
    throw new Error(`Unknown form 973 rule ${id}`);
  }
  return meta;
}

/**
 * A validation finding. `severity` always equals the registry severity of `ruleId`; `path` is the
 * ID of the cell (or the input name) the finding is about, as 1214 issues carry a path.
 */
export interface Form973Issue {
  ruleId: RuleId;
  severity: Form973Severity;
  message: string;
  path?: string;
  part?: Form973Part;
}

/** Builds an issue; severity and part come from the registry. */
export function issue(ruleId: RuleId, message: string, path?: string): Form973Issue {
  const meta = ruleMeta(ruleId);
  const result: Form973Issue = { ruleId, severity: meta.severity, message };
  if (path !== undefined) {
    result.path = path;
  }
  if (meta.part !== null) {
    result.part = meta.part;
  }
  return result;
}
