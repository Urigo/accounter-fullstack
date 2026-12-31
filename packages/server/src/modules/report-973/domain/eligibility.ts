import { finiteOrNull } from './cells.js';
import {
  CHOICE_REQUESTED,
  CHOICE_YES,
  PART_A_CELLS,
  PART_B_OVER_75,
  PART_B_OVER_200,
  partBCellId,
} from './form-layout.js';
import { APPROVAL_AUTHORITY_LABELS, type Form973ApprovalAuthority } from './part-a.js';
import { issue, type Form973Issue } from './rules.js';
import type { Form973Cell } from './types.js';

/*
 * The thresholds are those of the definition "מפעל טכנולוגי מועדף" in section 51כד of the Law for
 * the Encouragement of Capital Investments (docs/form-973/knowledge.md §3, "Part B"), and every one
 * is checked as the statute words it:
 *
 * - R&D rate: "בשיעור של 7% לפחות" (at least, `>=`);
 * - R&D employees: "20% או יותר" and "200 עובדים ... או יותר" (`>=`, both);
 * - growth: "25% או יותר", with turnover "10 מיליון ש״ח או יותר" and "50 עובדים לפחות" (`>=`);
 * - the R&D alternative of NIS 75 million: "עלו על 75 מיליון" (more than, so `>`, in Part B).
 */

/** The R&D test: average R&D expenses over average revenue, in percent (row 12). */
export const RD_RATIO_MINIMUM_PERCENT = 7;

/** The R&D employees alternative: R&D employees over all employees, in percent (row 15). */
export const RD_EMPLOYEE_RATIO_MINIMUM_PERCENT = 20;

/** The growth alternatives: the average growth rate of rows 16 and 17, in percent. */
export const GROWTH_MINIMUM_PERCENT = 25;

/** The headcount growth alternative needs at least this many employees in each of Y-3 to Y. */
export const GROWTH_MINIMUM_HEADCOUNT = 50;

/** The revenue growth alternative needs at least this revenue (NIS) in each of Y-3 to Y. */
export const GROWTH_MINIMUM_REVENUE = 10_000_000;

/** Floating-point slack for a threshold met exactly (25% computed as 24.999999999999996). */
const EPSILON = 1e-9;

/**
 * The tests of the technological enterprise definition (docs/form-973/knowledge.md §3, "Part B"):
 *
 * - `RD_RATIO`: row 12 is at least 7%, or "מעל 75";
 * - one of the alternatives `RD_EMPLOYEES` (row 15 at least 20%, or "מעל 200"), `VENTURE_CAPITAL`
 *   (field 4 is "כן"), `REVENUE_GROWTH` (average growth of at least 25% with revenue of at least
 *   NIS 10M in each of Y-3 to Y) or `HEADCOUNT_GROWTH` (the same with at least 50 employees);
 * - or, instead of all of them, `INNOVATION_AUTHORITY_APPROVAL` (field 3: received, from the
 *   Innovation Authority).
 */
export type EligibilityTestId =
  | 'RD_RATIO'
  | 'RD_EMPLOYEES'
  | 'VENTURE_CAPITAL'
  | 'REVENUE_GROWTH'
  | 'HEADCOUNT_GROWTH'
  | 'INNOVATION_AUTHORITY_APPROVAL';

/** Every test, in the order of {@link EligibilityTestId}. */
export const ELIGIBILITY_TEST_IDS: readonly EligibilityTestId[] = [
  'RD_RATIO',
  'RD_EMPLOYEES',
  'VENTURE_CAPITAL',
  'REVENUE_GROWTH',
  'HEADCOUNT_GROWTH',
  'INNOVATION_AUTHORITY_APPROVAL',
];

/** The four alternatives, which, with the R&D test, make one way to be eligible. */
export const ELIGIBILITY_ALTERNATIVES: readonly EligibilityTestId[] = [
  'RD_EMPLOYEES',
  'VENTURE_CAPITAL',
  'REVENUE_GROWTH',
  'HEADCOUNT_GROWTH',
];

/** What one test came to: it holds, it fails, or a figure it needs is blank. */
export type EligibilityTestStatus = 'HOLDS' | 'FAILS' | 'UNKNOWN';

export interface EligibilityTest {
  id: EligibilityTestId;
  status: EligibilityTestStatus;
  /** A sentence with the figures behind the status. */
  detail: string;
}

/**
 * - `ELIGIBLE`: the R&D test and an alternative hold, or the Innovation Authority approval is held;
 * - `NOT_ELIGIBLE`: neither way can hold with the figures given;
 * - `UNDETERMINED`: no way holds yet and a blank figure, or a pending approval, could still change
 *   that (reported by `973.partB.eligibilityUndetermined`, and the blank figures by
 *   `973.partB.missingYear` and `973.partB.zeroBase`).
 */
export type EligibilityStatus = 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'UNDETERMINED';

/** The answers of Part A the tests use: field 4 and field 3. */
export interface EligibilityFacts {
  /** Field 4 shows "כן": a venture capital investment of at least NIS 8M. */
  ventureCapital: boolean;
  /** Field 3 shows an approval received, from the Innovation Authority. */
  innovationAuthorityApproval: boolean;
  /**
   * Field 3 shows "הוגשה בקשה": an approval was requested and is pending. The statute counts an
   * approval only once the authority "אישרה"; until then the approval test is `UNKNOWN`, not failed.
   * Absent means false.
   */
  innovationAuthorityApprovalPending?: boolean;
  /**
   * With `innovationAuthorityApprovalPending`: the request's authority is not recorded, so it may
   * be the Innovation Authority. Only changes the message. Absent means false.
   */
  pendingAuthorityUnknown?: boolean;
}

/**
 * The figures the tests read, as Part B prints them after overrides. Rates are percent and
 * unrounded (the form prints one decimal, the thresholds are met by the real ratio); `null` is a
 * blank cell.
 */
export interface EligibilityMeasures {
  taxYear: number;
  /**
   * The first year of activity (the year the enterprise was established), or absent / `null` when
   * not known. The growth alternatives need the minimum revenue or headcount in Y and in each of
   * Y-3 to Y-1, so an enterprise that was not active in Y-3 fails them (section 51כד(2)(ג), (ד)).
   */
  firstActivityYear?: number | null;
  /** Row 12, average: the rate, or the text "מעל 75". */
  rdRate: number | string | null;
  /** Row 15, tax year: the rate, or the text "מעל 200". */
  rdEmployeeRate: number | string | null;
  /** Row 10, Y-3 to Y (four figures, oldest first). */
  revenue: readonly (number | null)[];
  /** Row 17, average. */
  revenueGrowthAverage: number | null;
  /** Row 13, Y-3 to Y (four figures, oldest first). */
  headcount: readonly (number | null)[];
  /** Row 16, average. */
  headcountGrowthAverage: number | null;
}

export interface EligibilityInput {
  measures: EligibilityMeasures;
  facts: EligibilityFacts;
}

export interface EligibilityResult {
  status: EligibilityStatus;
  /** Every test, with its status and the figures behind it. */
  tests: Readonly<Record<EligibilityTestId, EligibilityTest>>;
  /**
   * The tests that make the enterprise eligible: the Innovation Authority approval when held, and
   * the R&D test with each alternative that holds when both hold. Empty unless `ELIGIBLE`.
   */
  eligibleBy: EligibilityTestId[];
  /** `973.partB.eligibleBy` (INFO) when eligible, `973.partB.notEligible` (WARNING) when not. */
  issues: Form973Issue[];
}

/** The tests' short names, for messages. */
export const ELIGIBILITY_TEST_LABELS: Readonly<Record<EligibilityTestId, string>> = {
  RD_RATIO: 'R&D rate (row 12)',
  RD_EMPLOYEES: 'R&D employees (row 15)',
  VENTURE_CAPITAL: 'venture capital investment (field 4)',
  REVENUE_GROWTH: 'revenue growth (rows 10 and 17)',
  HEADCOUNT_GROWTH: 'headcount growth (rows 13 and 16)',
  INNOVATION_AUTHORITY_APPROVAL: 'Innovation Authority approval (field 3)',
};

/** What would settle a test that is `UNKNOWN`, for the undetermined warning. */
function resolutionHint(id: EligibilityTestId, measures: EligibilityMeasures): string {
  switch (id) {
    case 'RD_RATIO': {
      const first = finiteOrNull(measures.firstActivityYear);
      return first !== null && first >= measures.taxYear
        ? 'to resolve: the enterprise has no year before the tax year to average, so override row 12 with the rate'
        : 'to resolve: give the blank revenue or R&D figures of the years of row 12, or override row 12';
    }
    case 'RD_EMPLOYEES':
      return 'to resolve: give the number of R&D employees, or override row 15';
    case 'VENTURE_CAPITAL':
      return 'to resolve: answer field 4';
    case 'REVENUE_GROWTH':
      return 'to resolve: give the blank revenue figures, or override rows 10 and 17';
    case 'HEADCOUNT_GROWTH':
      return 'to resolve: give the blank headcounts, or override rows 13 and 16';
    case 'INNOVATION_AUTHORITY_APPROVAL':
      return 'to resolve: once the authority approves, set field 3 to received from the Innovation Authority';
  }
}

/** A number for a message: at most two decimals, thousands separated. */
function formatNumber(value: number): string {
  return Number(value.toFixed(2)).toLocaleString('en-US');
}

function test(
  id: EligibilityTestId,
  status: EligibilityTestStatus,
  detail: string,
): EligibilityTest {
  return { id, status, detail };
}

/** A percentage rate against its minimum; the text variant ("מעל 75", "מעל 200") always passes. */
function rateTest(
  id: 'RD_RATIO' | 'RD_EMPLOYEES',
  rate: number | string | null,
  minimum: number,
  overText: string,
  name: string,
): EligibilityTest {
  if (rate === null) {
    return test(id, 'UNKNOWN', `the ${name} is blank`);
  }
  if (typeof rate === 'string') {
    return rate === overText
      ? test(id, 'HOLDS', `the ${name} shows "${overText}"`)
      : test(id, 'FAILS', `the ${name} shows "${rate}", which is not a rate`);
  }
  return rate >= minimum - EPSILON
    ? test(id, 'HOLDS', `the ${name} is ${formatNumber(rate)}%, at least ${minimum}%`)
    : test(id, 'FAILS', `the ${name} is ${formatNumber(rate)}%, below the ${minimum}% minimum`);
}

/**
 * A growth alternative: every one of the four years Y-3 to Y reaches a minimum level and the
 * average growth reaches the minimum rate. It fails as soon as a known figure falls short; it is
 * unknown while only blank figures stand in the way.
 */
function growthTest(
  id: 'REVENUE_GROWTH' | 'HEADCOUNT_GROWTH',
  taxYear: number,
  levels: readonly (number | null)[],
  average: number | null,
  level: { name: string; minimum: number; format: (value: number) => string },
  growthName: string,
  firstActivityYear: number | null,
): EligibilityTest {
  const failures: string[] = [];
  const blanks: string[] = [];
  for (const [index, value] of levels.entries()) {
    const year = taxYear - 3 + index;
    if (firstActivityYear !== null && year < firstActivityYear) {
      // The minimum applies to Y and to each of the three years before it: a younger enterprise
      // cannot meet it, whatever it earned since.
      failures.push(
        `the enterprise was not active in ${year} (it started in ${firstActivityYear}), and the minimum ${level.name} applies to each of ${taxYear - 3} to ${taxYear}`,
      );
    } else if (value === null) {
      blanks.push(`the ${level.name} of ${year} is blank`);
    } else if (value < level.minimum - EPSILON) {
      failures.push(
        `the ${level.name} of ${year} (${level.format(value)}) is below the ${level.format(level.minimum)} minimum`,
      );
    }
  }
  if (average === null) {
    blanks.push(`the average ${growthName} is blank`);
  } else if (average < GROWTH_MINIMUM_PERCENT - EPSILON) {
    failures.push(
      `the average ${growthName} is ${formatNumber(average)}%, below the ${GROWTH_MINIMUM_PERCENT}% minimum`,
    );
  }
  if (failures.length > 0) {
    return test(id, 'FAILS', failures.join('; '));
  }
  if (blanks.length > 0) {
    return test(id, 'UNKNOWN', blanks.join('; '));
  }
  return test(
    id,
    'HOLDS',
    `the average ${growthName} is ${formatNumber(average!)}% (at least ${GROWTH_MINIMUM_PERCENT}%) with ${level.name} of at least ${level.format(level.minimum)} in each of ${taxYear - 3} to ${taxYear}`,
  );
}

/**
 * The tests of the technological enterprise definition, from the figures of Part B and the answers
 * of fields 3 and 4:
 *
 * - **R&D test**: row 12 of at least 7%, or "מעל 75". Row 12 is the average R&D expense over the
 *   average revenue of the three years before the tax year.
 * - **Alternatives**: R&D employees of at least 20% (or "מעל 200"); a venture capital investment
 *   (field 4); average revenue growth of at least 25% with revenue of at least NIS 10M in each of
 *   Y-3 to Y; average headcount growth of at least 25% with at least 50 employees in each of Y-3
 *   to Y. The thresholds are met at exactly the limit.
 * - **Approval**: an approval from the Innovation Authority (field 3) makes the enterprise eligible
 *   without the tests. A request still pending makes this test `UNKNOWN`.
 * - **Young enterprise**: the growth alternatives need the minimum revenue or headcount in Y and in
 *   each of Y-3 to Y-1, so an enterprise not active in Y-3 (`firstActivityYear`) fails them.
 *
 * The result lists every test with its status. A blank figure makes a test `UNKNOWN`, never
 * failed: the enterprise is `NOT_ELIGIBLE` only when no way to qualify can hold with what is
 * known. The issues are `973.partB.eligibleBy` (INFO, the ways that hold), `973.partB.notEligible`
 * (WARNING, what failed) or `973.partB.eligibilityUndetermined` (WARNING, the tests that are
 * unknown and what would settle them).
 */
export function evaluateEligibility(input: EligibilityInput): EligibilityResult {
  const { measures, facts } = input;
  const money = (value: number) => `NIS ${formatNumber(value)}`;
  const firstActivityYear = finiteOrNull(measures.firstActivityYear);

  const tests: Record<EligibilityTestId, EligibilityTest> = {
    RD_RATIO: rateTest(
      'RD_RATIO',
      measures.rdRate,
      RD_RATIO_MINIMUM_PERCENT,
      PART_B_OVER_75,
      'R&D rate',
    ),
    RD_EMPLOYEES: rateTest(
      'RD_EMPLOYEES',
      measures.rdEmployeeRate,
      RD_EMPLOYEE_RATIO_MINIMUM_PERCENT,
      PART_B_OVER_200,
      'R&D employee rate',
    ),
    VENTURE_CAPITAL: facts.ventureCapital
      ? test('VENTURE_CAPITAL', 'HOLDS', 'field 4 shows a venture capital investment')
      : test('VENTURE_CAPITAL', 'FAILS', 'field 4 shows no venture capital investment'),
    REVENUE_GROWTH: growthTest(
      'REVENUE_GROWTH',
      measures.taxYear,
      measures.revenue,
      measures.revenueGrowthAverage,
      { name: 'revenue', minimum: GROWTH_MINIMUM_REVENUE, format: money },
      'revenue growth',
      firstActivityYear,
    ),
    HEADCOUNT_GROWTH: growthTest(
      'HEADCOUNT_GROWTH',
      measures.taxYear,
      measures.headcount,
      measures.headcountGrowthAverage,
      {
        name: 'headcount',
        minimum: GROWTH_MINIMUM_HEADCOUNT,
        format: value => `${formatNumber(value)} employees`,
      },
      'headcount growth',
      firstActivityYear,
    ),
    INNOVATION_AUTHORITY_APPROVAL: facts.innovationAuthorityApproval
      ? test(
          'INNOVATION_AUTHORITY_APPROVAL',
          'HOLDS',
          'field 3 shows an approval from the Innovation Authority',
        )
      : facts.innovationAuthorityApprovalPending === true
        ? test(
            'INNOVATION_AUTHORITY_APPROVAL',
            'UNKNOWN',
            facts.pendingAuthorityUnknown
              ? 'field 3 shows an approval request that is still pending, and the authority it was submitted to is not recorded (it may be the Innovation Authority)'
              : 'field 3 shows an approval request that is still pending',
          )
        : test(
            'INNOVATION_AUTHORITY_APPROVAL',
            'FAILS',
            'field 3 shows no approval from the Innovation Authority',
          ),
  };

  const rdHolds = tests.RD_RATIO.status === 'HOLDS';
  const holdingAlternatives = ELIGIBILITY_ALTERNATIVES.filter(id => tests[id].status === 'HOLDS');
  const approved = tests.INNOVATION_AUTHORITY_APPROVAL.status === 'HOLDS';
  const byTests = rdHolds && holdingAlternatives.length > 0;

  const eligibleBy: EligibilityTestId[] = [];
  if (approved) {
    eligibleBy.push('INNOVATION_AUTHORITY_APPROVAL');
  }
  if (byTests) {
    eligibleBy.push('RD_RATIO', ...holdingAlternatives);
  }

  let status: EligibilityStatus;
  if (approved || byTests) {
    status = 'ELIGIBLE';
  } else if (
    tests.INNOVATION_AUTHORITY_APPROVAL.status === 'FAILS' &&
    (tests.RD_RATIO.status === 'FAILS' ||
      ELIGIBILITY_ALTERNATIVES.every(id => tests[id].status === 'FAILS'))
  ) {
    status = 'NOT_ELIGIBLE';
  } else {
    status = 'UNDETERMINED';
  }

  const path = partBCellId(12, 'avg');
  const issues: Form973Issue[] = [];
  if (status === 'ELIGIBLE') {
    const ways = [
      ...(approved ? [`the ${ELIGIBILITY_TEST_LABELS.INNOVATION_AUTHORITY_APPROVAL}`] : []),
      ...(byTests
        ? [
            `the R&D test with ${holdingAlternatives.map(id => ELIGIBILITY_TEST_LABELS[id]).join(' and ')}`,
          ]
        : []),
    ];
    issues.push(
      issue(
        '973.partB.eligibleBy',
        `The enterprise meets the technological enterprise definition by ${ways.join(' and by ')}.`,
        path,
      ),
    );
  } else if (status === 'UNDETERMINED') {
    const order = [
      'RD_RATIO',
      ...ELIGIBILITY_ALTERNATIVES,
      'INNOVATION_AUTHORITY_APPROVAL',
    ] as const;
    const unknownIds = order.filter(id => tests[id].status === 'UNKNOWN');
    const unknown = unknownIds.map(
      id => `${ELIGIBILITY_TEST_LABELS[id]}: ${tests[id].detail} (${resolutionHint(id, measures)})`,
    );
    const failed = order
      .filter(id => tests[id].status === 'FAILS')
      .map(id => `${ELIGIBILITY_TEST_LABELS[id]}: ${tests[id].detail}`);
    const figureUnknown = unknownIds.some(id => id !== 'INNOVATION_AUTHORITY_APPROVAL');
    const approvalPending = unknownIds.includes('INNOVATION_AUTHORITY_APPROVAL');
    const because = [
      ...(figureUnknown ? ['a figure is missing'] : []),
      ...(approvalPending ? ['the Innovation Authority approval is still pending'] : []),
    ].join(' and ');
    issues.push(
      issue(
        '973.partB.eligibilityUndetermined',
        `Eligibility as a technological enterprise cannot be decided yet: no way to qualify holds, and ${because}. Undetermined: ${unknown.join('; ')}.${
          failed.length === 0 ? '' : ` Failed: ${failed.join('; ')}.`
        }`,
        path,
      ),
    );
  } else if (status === 'NOT_ELIGIBLE') {
    const describe = (id: EligibilityTestId) =>
      `${ELIGIBILITY_TEST_LABELS[id]}: ${tests[id].detail}`;
    const failed = (
      ['RD_RATIO', ...ELIGIBILITY_ALTERNATIVES, 'INNOVATION_AUTHORITY_APPROVAL'] as const
    )
      .filter(id => tests[id].status === 'FAILS')
      .map(id => describe(id));
    const undetermined = (['RD_RATIO', ...ELIGIBILITY_ALTERNATIVES] as const)
      .filter(id => tests[id].status === 'UNKNOWN')
      .map(id => describe(id));
    issues.push(
      issue(
        '973.partB.notEligible',
        `The enterprise does not meet the technological enterprise definition. It needs the R&D test and one alternative, or an Innovation Authority approval. Failed: ${failed.join('; ')}.${
          undetermined.length === 0
            ? ''
            : ` Undetermined (blank figures): ${undetermined.join('; ')}.`
        }`,
        path,
      ),
    );
  }

  return { status, tests, eligibleBy, issues };
}

/**
 * The two Part A answers the eligibility tests use, read from the final Part A cells (after
 * overrides): field 4 is "כן", and field 3 shows an approval received from the Innovation Authority
 * (field 3 "הוגשה בקשה" to the Innovation Authority, or to an authority not recorded, is a pending approval,
 * `innovationAuthorityApprovalPending`; `requestedAuthority` is the authority of Part A's approval
 * input, as the form does not print it for a request).
 */
export function eligibilityFactsFromPartA(
  partACells: readonly Form973Cell[],
  requestedAuthority: Form973ApprovalAuthority | null = null,
): EligibilityFacts {
  const value = (id: string) => partACells.find(cell => cell.id === id)?.value ?? null;
  return {
    ventureCapital: value(PART_A_CELLS.vcStatus) === CHOICE_YES,
    // The form prints the authority only next to "כן", so the authority of a pending request comes
    // from the Part A input. A request to the Innovation Authority, or to an authority that is not
    // recorded (it may be the Innovation Authority), keeps the verdict open; a request recorded to
    // another authority cannot grant the approval of paragraph (3).
    innovationAuthorityApprovalPending:
      value(PART_A_CELLS.approvalStatus) === CHOICE_REQUESTED &&
      (requestedAuthority === null || requestedAuthority === 'INNOVATION_AUTHORITY'),
    pendingAuthorityUnknown:
      value(PART_A_CELLS.approvalStatus) === CHOICE_REQUESTED && requestedAuthority === null,
    innovationAuthorityApproval:
      value(PART_A_CELLS.approvalStatus) === CHOICE_YES &&
      value(PART_A_CELLS.approvalAuthority) === APPROVAL_AUTHORITY_LABELS.INNOVATION_AUTHORITY,
  };
}
