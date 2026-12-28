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
 * Every validation rule of form 973, in catalogue order.
 *
 * A rule ID lives in three places, kept equal by tests (the discipline of `opcn1214-generator`):
 *
 * 1. here (`RULES`, metadata: severity, part, description);
 * 2. a row of the "Rule IDs" table in `docs/form-973/knowledge.md` §5
 *    (checked by `__tests__/rules.test.ts`);
 * 3. a pass case and a fail case in `RULE_CASES` (`__tests__/rule-cases.ts`, typed per `RuleId`,
 *    run by `__tests__/rules.test.ts`).
 *
 * Severity lives only here: `issue()` reads it from the registry, so a rule never reports with a
 * severity other than the documented one. Stage 2 rules (Part B so far; Parts C and D and the nexus
 * ratio to come) are added with their calculators.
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
    id: '973.override.invalidValue',
    severity: 'WARNING',
    part: null,
    description:
      'An override value does not fit its cell: text on a numeric cell, a choice that is not one of the cell options, a checkbox that is not ☑, ☐, true or false, a date that is not ISO yyyy-mm-dd text, or any override of the A.taxYear title cell. It was ignored.',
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
      'A distributed enterprise (field 2 shows both boxes) has an Area A share that is not a finite percent from 0 to 100.',
  },
  {
    id: '973.partA.distributedShareDegenerate',
    severity: 'WARNING',
    part: 'A',
    description:
      'A distributed enterprise has an Area A share of exactly 0 or 100 percent: it is not really distributed, so tick one box of field 2 instead. The split puts everything in one column.',
  },
  {
    id: '973.partA.competitiveUnanswered',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 5 (competitive enterprise) is unanswered for a preferred enterprise: the 901א competitiveness test is undetermined and no indirect-exporter answer was given.',
  },
  {
    id: '973.partA.competitiveBothTicked',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 5 has both "ישיר" and "עקיף" true: the field is a choice of one (a direct exporter and an indirect exporter are different enterprises).',
  },
  {
    id: '973.partA.competitiveNotMet',
    severity: 'WARNING',
    part: 'A',
    description:
      'A preferred enterprise (PFE or SPFE) whose direct answer for field 5 is "no" and that is not an indirect exporter: a preferred enterprise must be a competitive enterprise.',
  },
  {
    id: '973.partA.approvalUnanswered',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 3 (approval) is unanswered: no regime records an approval status, so the cell is left blank instead of stating that no approval was received.',
  },
  {
    id: '973.partA.approvalAuthorityMissing',
    severity: 'WARNING',
    part: 'A',
    description:
      'Field 3 shows an approval received, but the approving authority is missing or is not one the form lists.',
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
    id: '973.partB.missingYear',
    severity: 'WARNING',
    part: 'B',
    description:
      'The books or the payroll give no figure for a year of Part B (revenue, R&D expenses, employees, or the R&D employees of the tax year): the cells are blank, never 0, and the rates that need them stay blank. Override the cells if the figures are known.',
  },
  {
    id: '973.partB.zeroBase',
    severity: 'WARNING',
    part: 'B',
    description:
      'A Part B rate has a zero or negative denominator: row 12 with an average revenue of 0 or less, row 15 with no employees in the tax year, or rows 16 and 17 with a base year (Y-4, or the first year of activity) of 0 or less. The rate is undefined and left blank.',
  },
  {
    id: '973.partB.impossibleValue',
    severity: 'ERROR',
    part: 'B',
    description:
      'A Part B headcount is negative, there are more R&D employees than employees in the tax year, or the first year of activity is after the tax year.',
  },
  {
    id: '973.partB.notEligible',
    severity: 'WARNING',
    part: 'B',
    description:
      'The enterprise does not meet the technological enterprise definition: the R&D test (row 12 of at least 7%, or "מעל 75") fails, or no alternative holds (R&D employees, venture capital, revenue growth, headcount growth), and there is no Innovation Authority approval in field 3. The message lists what failed.',
  },
  {
    id: '973.partB.eligibleBy',
    severity: 'INFO',
    part: 'B',
    description:
      'The enterprise meets the technological enterprise definition: by the Innovation Authority approval (field 3), or by the R&D test with the alternatives that hold.',
  },
  // Part B data (stage 2, PR 12): where row 14 comes from, and whether it fits the salary books.
  {
    id: '973.partB.rdEmployeesDerived',
    severity: 'INFO',
    part: 'B',
    description:
      "No worker states whether they are an R&D employee, and the whole gross salary of the year's salary charges is booked under R&D sort codes (920 to 925, 930, 931), so every employee is counted as an R&D employee in row 14. Reclassification charges outside the salary charges are not seen.",
  },
  {
    id: '973.partB.rdEmployeesPartlyStated',
    severity: 'WARNING',
    part: 'B',
    description:
      'The R&D flag is stated for some workers of the tax year but not for others. The workers with no stated flag are counted as not R&D employees in row 14.',
  },
  {
    id: '973.partB.rdEmployeesUnstated',
    severity: 'WARNING',
    part: 'B',
    description:
      "The R&D employees of row 14 cannot be told: no worker states whether they are an R&D employee, and the gross salary of the year's salary charges is not wholly under R&D sort codes (none of it, split, or the books could not say). The cell is blank until the workers are flagged or it is overridden.",
  },
  {
    id: '973.partB.rdSalaryMismatch',
    severity: 'WARNING',
    part: 'B',
    description:
      'The R&D employees and the salary expense cannot both be right: there are R&D employees but the salary expense is not booked under R&D sort codes, or the whole salary expense is under R&D but fewer employees are R&D employees than the headcount. A split salary expense is not judged.',
  },
  {
    id: '973.partB.partialYear',
    severity: 'INFO',
    part: 'B',
    description:
      'A year of Part B may cover only part of a calendar year: the company was incorporated during it (not on 1 January), or the salary records cover fewer than 12 months of it. Nothing is scaled up to a full year; when the year is the base of the growth rates of rows 16 and 17, those may be overstated.',
  },
  {
    id: '973.partB.shortAveragePeriod',
    severity: 'INFO',
    part: 'B',
    description:
      'The enterprise started within the three years before the tax year, so the averages of rows 10 and 11 and the R&D rate of row 12 cover only the years from its establishment (section 51כד(1)). The years before it are not missing years.',
  },
  {
    id: '973.partB.eligibilityUndetermined',
    severity: 'WARNING',
    part: 'B',
    description:
      'Eligibility as a technological enterprise cannot be decided: no way to qualify holds, and some test is unknown because a figure is blank or the Innovation Authority approval is still pending (field 3 "הוגשה בקשה"). The message lists the unknown tests and what would settle them.',
  },
  {
    id: '973.partB.overrideNotApplied',
    severity: 'INFO',
    part: 'B',
    description:
      'The profile overrides cells of Part B, but Part B was not computed (no Part B figures were given, or the enterprise has no technological regime), so the overrides have no effect.',
  },
  {
    id: '973.partE.valueMissing',
    severity: 'WARNING',
    part: 'E',
    description:
      'A Part E input is missing (a baseline year or the tax year), so the cells derived from it are blank.',
  },
  {
    id: '973.partE.partialYear',
    severity: 'WARNING',
    part: 'E',
    description:
      'The salary records behind a Part E year (a baseline year or the tax year) cover only 1 to 11 of its 12 months, and a figure computed from them is used (not a profile input, not superseded by the profile baseline or an override): the figure may be understated.',
  },
  {
    id: '973.partE.workersExcluded',
    severity: 'WARNING',
    part: 'E',
    description:
      'Salary rows of workers whose kind is not Israeli employee (a consultant, a foreign contractor) were left out of rows 31 and 33 of a year whose books figure is used; or workers with no worker record were counted as Israeli employees.',
  },
  {
    id: '973.partE.controllingShareholdersIncluded',
    severity: 'INFO',
    part: 'E',
    description:
      "Controlling shareholders are counted in rows 31 and 33 of a year whose books figure is used, pending the accountant's decision on whether they count.",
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
    id: '973.partF.areaUnknown',
    severity: 'WARNING',
    part: 'F',
    description:
      'An area-dependent rate column (5%, 7.5%, 8%, 12% or 16%) holds a value but the place of activity (field 2) is unanswered, so the column cannot be checked against it.',
  },
  {
    id: '973.partF.rateRegimeMismatch',
    severity: 'WARNING',
    part: 'F',
    description:
      'A rate column does not belong to any active regime for its row: row 35 takes the technological rates (7.5% and 12% PTE, 6% SPTE), row 36 the preferred rates (5% and 8% SPFE, 7.5% and 16% PFE) or מס חברות.',
  },
  {
    id: '973.partF.distributedShareMissing',
    severity: 'WARNING',
    part: 'F',
    description:
      'A distributed enterprise has no Area A share, so the row 36 or row 35 amount could not be split between the Area A and the other-area columns. An invalid share is reported by `973.partA.distributedShareInvalid`.',
  },
  {
    id: '973.partF.noRateColumn',
    severity: 'WARNING',
    part: 'F',
    description:
      'The statutory rate of the regime is unknown or has no Part F column in its row in the form version (for example a historical rate), so the row 36 or row 35 amount was not placed.',
  },
  {
    id: '973.partF.noNexusRatio',
    severity: 'WARNING',
    part: 'F',
    description:
      'A technological enterprise has no nexus ratio (Part D could not be computed), so row 35 and the non-nexus part of row 38 were not placed; the production and marketing attributions are still placed. Fill Part D, override its row 27, or override rows 35 and 38.',
  },
  {
    id: '973.partF.technologyDefaultPlaced',
    severity: 'INFO',
    part: 'F',
    description:
      'The technological default: row 35 is (taxable income outside sort code 991 less the production and marketing attributions) times the nexus ratio of Part D, the rest goes to row 38 at the regular rate. All the income is assumed technological (finance income, rent and capital gains belong in row 38). The attributions are profile inputs, never the cost of sales.',
  },
  {
    id: '973.partF.attributionExceedsIncome',
    severity: 'WARNING',
    part: 'F',
    description:
      'The production and marketing attributions of the profile add up to more than the taxable income outside sort code 991, so no default was placed in rows 35 to 37.',
  },
  {
    id: '973.partF.attributionIgnored',
    severity: 'WARNING',
    part: 'F',
    description:
      'The profile has a production or marketing attribution, but the enterprise is without a technological regime: rows 36 and 37 take no attribution, so it was ignored.',
  },
  {
    id: '973.partF.mixedPreferredAndTechnology',
    severity: 'WARNING',
    part: 'F',
    description:
      'A preferred and a technological regime are both active: the technological default applies, so row 36 holds only the production attribution. Move the preferred non-technological income from rows 35 and 38 into row 36 with overrides.',
  },
  {
    id: '973.partF.attributionOverridden',
    severity: 'INFO',
    part: 'F',
    description:
      'A technological enterprise overrides a cell of row 36 or 37, but the base of row 35 is computed from the production and marketing attributions of the profile, not from those cells: edit the attributions in the profile to change the base.',
  },
  {
    id: '973.partF.lossYear',
    severity: 'WARNING',
    part: 'F',
    description:
      'The books taxable income (outside sort code 991) is negative: a loss. No default was placed in row 36 (rows 35 to 37 for a technological enterprise); the loss is carried forward (1214 code 164) and the accountant decides the Part F figures.',
  },
  {
    id: '973.partF.defaultAssumesAllPreferred',
    severity: 'INFO',
    part: 'F',
    description:
      'The default split puts all taxable income outside sort code 991 in row 36 as preferred income; finance income, rent and capital gains belong in row 38 (footnote 38) and need an override.',
  },
  {
    id: '973.partF.reconciliationSkipped',
    severity: 'INFO',
    part: 'F',
    description:
      'The Part F total was not compared with the books taxable income because the default was withheld on purpose (a loss year, no nexus ratio, attributions above the income, or a missing or invalid Area A share) and no override fills the gap.',
  },
  {
    id: '973.partF.totalMismatch',
    severity: 'WARNING',
    part: 'F',
    description:
      'The Part F total differs from the books taxable income (taxableIncomeAmount plus the sort code 991 income) by more than the tolerance.',
  },
  {
    id: '973.partC.noAsset',
    severity: 'WARNING',
    part: 'C',
    description:
      'A technological enterprise (PTE or SPTE) has no benefited intangible asset active in the tax year: no box of Part C is ticked and Part D has no asset to measure.',
  },
  {
    id: '973.partC.multipleAssets',
    severity: 'WARNING',
    part: 'C',
    description:
      'More than one benefited intangible asset is active in the tax year and they are not all under one product group (regulation 5 election): the form needs a per-asset annex, which is not produced yet.',
  },
  {
    id: '973.partC.developmentNotStarted',
    severity: 'WARNING',
    part: 'C',
    description:
      'A benefited intangible asset active in the tax year has a development start date after that year: its dates are likely wrong.',
  },
  {
    id: '973.partD.notComputed',
    severity: 'WARNING',
    part: 'D',
    description:
      'Part D could not be computed for a technological enterprise: no benefited intangible asset is active in the tax year, its development start date is not a date, the books were not read, or the R&D counted totals 0 or less so the nexus ratio is undefined. The cells are blank; fill them with overrides.',
  },
  {
    id: '973.partD.booksMismatch',
    severity: 'WARNING',
    part: 'D',
    description:
      'The R&D lines of the ledger that Part D counts (from the pool start through the tax year) differ from the GAAP R&D of the same years (the R&D line of the profit and loss report, sort codes 920 to 925, 930 and 931) by more than the tolerance, so a record was missed or counted twice, or part of the first year lies before the development start date.',
  },
  {
    id: '973.partD.qualifyingAboveTotal',
    severity: 'ERROR',
    part: 'D',
    description:
      'Total qualifying R&D (row 25) is above total R&D (row 26): impossible data, usually a wrong override or a wrong opening balance.',
  },
  {
    id: '973.partD.ratioBelowOne',
    severity: 'INFO',
    part: 'D',
    description:
      'The nexus ratio (row 27) is below 100%, so part of the technological income is not preferred.',
  },
  {
    id: '973.partD.unrelatedAbroadAssumed',
    severity: 'INFO',
    part: 'D',
    description:
      'R&D by unrelated parties abroad is in Part D and the profile setting unrelatedAbroadQualifying (default: qualifying) decided whether it is qualifying; the regulation does not exclude it and the accountant should confirm the treatment.',
  },
  {
    id: '973.partD.foreignCategoryAbroad',
    severity: 'INFO',
    part: 'D',
    description:
      'R&D booked on the foreign development tax category is taken as performed abroad although the country of its counterparty is Israel or not set. Set the counterparty role, or override the place of the charge, to change it.',
  },
  {
    id: '973.partD.toolsInIsrael',
    severity: 'INFO',
    part: 'D',
    description:
      'R&D booked on a tax category the profile lists as R&D tools used in Israel (toolsInIsraelTaxCategoryIds) is taken as the own R&D of the enterprise in Israel (row 20), although its vendor is abroad or its sort code is that of subcontractors: the place of a tool is where it is used. The list in force for the report year applies to all the R&D the report counts, the purchases of earlier years included. Override the place of a charge whose tools were used abroad.',
  },
  {
    id: '973.partD.toolsSubcontractorCategory',
    severity: 'WARNING',
    part: 'D',
    description:
      'The profile lists as R&D tools used in Israel a tax category whose lines the books mark as subcontractor work (sort code 924 or the foreign development tax category), so that work was moved to the own R&D of the enterprise in Israel (row 20). Check that the category holds tools and not subcontractors; if it holds both, take it off the list and override the charges of the tools.',
  },
  {
    id: '973.partD.unmatchedToolsCategory',
    severity: 'INFO',
    part: 'D',
    description:
      'A tax category the profile lists as R&D tools used in Israel has no R&D line other than salaries in the period Part D counts (a mistyped or deleted category, one that is not an R&D category of this business, or one that holds salaries only, which are never tools). It has no effect.',
  },
  {
    id: '973.partD.loanedEmployer',
    severity: 'INFO',
    part: 'D',
    description:
      'Row 24 (loaned employer) holds R&D of a counterparty with the role LOANED_EMPLOYER at its full amount: the cost is the higher of 65% of the amount paid to the lending employer and the worker salary cost, which needs checking.',
  },
  {
    id: '973.partD.openingYearsDiffer',
    severity: 'WARNING',
    part: 'D',
    description:
      'The pooled assets have opening balances as of different years: R&D between the earlier and the later opening year may be missing from Part D. Set the same opening_as_of_year on every pooled asset (moving the earlier balance forward with the R&D of the years between).',
  },
  {
    id: '973.partD.openingAssumedIsrael',
    severity: 'INFO',
    part: 'D',
    description:
      'The opening balance of the assets has no place of activity: its qualifying and non-qualifying R&D were put in the Israel columns.',
  },
  {
    id: '973.partD.directRelated',
    severity: 'WARNING',
    part: 'D',
    description:
      'Row 20 (direct R&D) holds R&D paid to a business that has a relation to the owner and no explicit R&D role. Direct R&D is done by the company itself: if the business is a subcontractor, set its R&D role to SUBCONTRACTOR (a related one is row 22); if the relation is wrong, clear it.',
  },
  {
    id: '973.partD.qualifyingRowsDiffer',
    severity: 'WARNING',
    part: 'D',
    description:
      'The total qualifying R&D of row 25 differs from the qualifying total of row 26, after overrides. Both are the qualifying columns of rows 20 to 24 plus the opening balance, so an override of a cell of one row was not made in the other; the ratio uses row 25 over row 26.',
  },
  {
    id: '973.partD.poolGap',
    severity: 'WARNING',
    part: 'D',
    description:
      'A pooled asset was developed before the date the books are read from, and no opening balance covers the years in between, because another pooled asset has an opening balance as of a later year: the R&D of the gap is missing from Part D. Give the asset an opening balance as of the same year.',
  },
  {
    id: '973.partD.openingYearTooLate',
    severity: 'WARNING',
    part: 'D',
    description:
      'An asset has an opening balance as of the tax year or later: the books of the tax year are not counted, since the opening balance covers up to and including its year. Check the opening_as_of_year of the asset.',
  },
  {
    id: '973.partD.negativeCell',
    severity: 'WARNING',
    part: 'D',
    description:
      'A cell of rows 20 to 24 is negative: refunds or credits to an R&D category outweigh the expenses in it. Check the classification of the lines (a refund should be classified like the expense it reverses) or override the cell.',
  },
  {
    id: '973.partD.unmatchedOverride',
    severity: 'INFO',
    part: 'D',
    description:
      'A classification override of the profile matches no R&D line counted by Part D (the charge is outside the counted period, has no line under that tax category, or was merged or deleted). It has no effect.',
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
