import type {
  CorporateTaxRule,
  Currency,
  TaxRulingConditionDirection,
  TaxRulingConditionKind,
} from '../../../__generated__/types.js';
import { formatFinancialAmount, hashStringToInt } from '../../../shared/helpers/index.js';
import type { PartDLine } from '../../report-973/domain/index.js';
import {
  deriveSubcontractorArea,
  type DevelopmentAreaOverride,
  type SubcontractorArea,
  type SubcontractorAreaSource,
} from '../../tax-incentives/helpers/development-area/development-area.helper.js';
import {
  DEFAULT_TAX_RULING_CONDITIONS,
  type EffectiveTaxRulingCondition,
} from '../../tax-incentives/helpers/tax-ruling-condition-input.helper.js';

/** What the check reads of a counterparty: a business's name and address. */
export interface ConditionCounterparty {
  name: string;
  /** `null` for an entity that is not a business (a tax category on the other side). */
  business: { country: string | null; city: string | null } | null;
  /**
   * A payment platform (Deel): the work is done by the worker paid through it, so the platform's
   * own country and city say nothing of where the work is done.
   */
  isPaymentPlatform?: boolean;
}

/** A counterparty behind the figure of a condition (GraphQL `CorporateTaxRulingBaseLine`). */
export interface TaxRulingBaseLineProto {
  id: string;
  counterpartyId: string | null;
  counterpartyName: string | null;
  amount: ReturnType<typeof formatFinancialAmount>;
  city: string | null;
  country: string | null;
  developmentArea: SubcontractorArea | null;
  developmentAreaSource: SubcontractorAreaSource | null;
  matchedLocality: string | null;
  developmentAreaNote: string | null;
  /** Who set the area of the business, for an area set by a person. */
  developmentAreaSetBy: string | null;
  developmentAreaSetAt: Date | null;
  /**
   * The line is on the wrong development category for where its counterparty is: an abroad
   * counterparty on the local category (`MOVE_TO_FOREIGN`), an Israeli one on the foreign category
   * (`MOVE_TO_LOCAL`).
   */
  misclassification: 'MOVE_TO_FOREIGN' | 'MOVE_TO_LOCAL' | null;
  inBase: boolean;
}

/** A condition checked for a year (GraphQL `CorporateTaxRulingConditionCheck`). */
export interface TaxRulingConditionCheckProto {
  id: string;
  conditionId: string | null;
  regimeId: string | null;
  kind: TaxRulingConditionKind;
  direction: TaxRulingConditionDirection;
  thresholdPercent: number;
  excludeAreaA: boolean;
  rule: string;
  numerator: ReturnType<typeof formatFinancialAmount>;
  denominator: ReturnType<typeof formatFinancialAmount>;
  ratio: { value: number; formatted: string } | null;
  isCompliant: boolean | null;
  /** Why `isCompliant` is null; `null` when it is not. */
  undecidedReason: string | null;
  excludedAreaAAmount: ReturnType<typeof formatFinancialAmount>;
  unknownAreaCount: number;
  unknownAreaAmount: ReturnType<typeof formatFinancialAmount>;
  misclassifiedCount: number;
  misclassifiedAmount: ReturnType<typeof formatFinancialAmount>;
  base: TaxRulingBaseLineProto[];
}

export interface TaxRulingConditionsCheckInput {
  year: number;
  /** Total income of the year (sort codes 800 to 899), positive. */
  totalIncome: number;
  /** R&D expenses of the year, positive. */
  researchAndDevelopmentExpenses: number;
  /** The year's R&D lines, with their counterparties (`extractRndLines`). */
  lines: readonly PartDLine[];
  localDevelopmentTaxCategoryId: string;
  foreignDevelopmentTaxCategoryId: string;
  conditions: readonly EffectiveTaxRulingCondition[];
  usesDefaults: boolean;
  counterparties: ReadonlyMap<string, ConditionCounterparty>;
  /** Development areas set on businesses, by business ID. */
  overrides: ReadonlyMap<string, DevelopmentAreaOverride>;
  currency: Currency;
}

export interface TaxRulingConditionsCheckResult {
  checks: TaxRulingConditionCheckProto[];
  /** The legacy single-rule fields of the report: the first condition of each kind. */
  rndRelativeToIncome: CorporateTaxRule;
  localDevelopmentRelativeToRnd: CorporateTaxRule;
  foreignDevelopmentRelativeToRnd: CorporateTaxRule;
}

const formatPercent = (value: number) => `${(value * 100).toFixed(2)}%`;

function formatThreshold(percent: number): string {
  return `${Number(percent.toFixed(4))}%`;
}

/** The condition in English, such as "R&D expenses should be at least 7% of total income". */
export function describeTaxRulingCondition(
  condition: Pick<
    EffectiveTaxRulingCondition,
    'kind' | 'direction' | 'thresholdPercent' | 'excludeAreaA'
  >,
  isDefault: boolean,
): string {
  const comparison =
    condition.direction === 'AT_LEAST'
      ? `at least ${formatThreshold(condition.thresholdPercent)}`
      : `less than ${formatThreshold(condition.thresholdPercent)}`;
  let text: string;
  switch (condition.kind) {
    case 'RND_SHARE_OF_INCOME':
      text = `R&D expenses should be ${comparison} of total incomes`;
      break;
    case 'LOCAL_SUBCONTRACTING_SHARE_OF_RND':
      text = condition.excludeAreaA
        ? `Local development expenses (in Israel, outside development area A) should be ${comparison} of R&D expenses`
        : `Local development expenses should be ${comparison} of R&D expenses`;
      break;
    case 'FOREIGN_SUBCONTRACTING_SHARE_OF_RND':
      text = `Foreign development expenses should be ${comparison} of R&D expenses`;
      break;
  }
  return isDefault ? `${text} (default)` : text;
}

function meets(direction: TaxRulingConditionDirection, ratio: number, thresholdPercent: number) {
  // compare in percent, as the conditions were compared before they became setup data
  const percent = ratio * 100;
  return direction === 'AT_LEAST' ? percent >= thresholdPercent : percent < thresholdPercent;
}

interface Grouped {
  counterpartyId: string | null;
  amount: number;
}

function groupByCounterparty(lines: readonly PartDLine[]): Grouped[] {
  const byCounterparty = new Map<string | null, number>();
  for (const line of lines) {
    byCounterparty.set(
      line.counterpartyId,
      (byCounterparty.get(line.counterpartyId) ?? 0) + line.amount,
    );
  }
  return [...byCounterparty.entries()]
    .map(([counterpartyId, amount]) => ({ counterpartyId, amount }))
    .toSorted(
      (a, b) =>
        b.amount - a.amount || (a.counterpartyId ?? '').localeCompare(b.counterpartyId ?? ''),
    );
}

/**
 * Checks the year's conditions of the tax ruling, each with the counterparties behind its figure.
 *
 * - R&D share of income: R&D expenses over total income; the base is every R&D line.
 * - Local subcontracting share of R&D: the lines of the local development tax category over R&D
 *   expenses. With `excludeAreaA`, a counterparty in development area A is left out of the
 *   numerator; one whose area is unknown stays in it and is counted in `unknownAreaCount`, so the
 *   check never passes on a guess.
 * - Foreign subcontracting share of R&D: the lines of the foreign development tax category over
 *   R&D expenses.
 *
 * A line on the local category whose counterparty is abroad, or on the foreign category whose
 * counterparty is in Israel, is booked to the wrong category: it is flagged, and the condition has
 * no result (`isCompliant` null, with the reason) until it moves.
 *
 * Pure: the same input always gives the same checks.
 */
export function checkTaxRulingConditions(
  input: TaxRulingConditionsCheckInput,
): TaxRulingConditionsCheckResult {
  const { currency, year } = input;
  const amount = (value: number) => formatFinancialAmount(value, currency);

  const check = (
    condition: EffectiveTaxRulingCondition,
    isDefault: boolean,
    index: number,
  ): TaxRulingConditionCheckProto => {
    let lines: readonly PartDLine[];
    let denominator: number;
    const withArea = condition.kind !== 'RND_SHARE_OF_INCOME';
    switch (condition.kind) {
      case 'RND_SHARE_OF_INCOME':
        lines = input.lines;
        denominator = input.totalIncome;
        break;
      case 'LOCAL_SUBCONTRACTING_SHARE_OF_RND':
        lines = input.lines.filter(
          line => line.taxCategoryId === input.localDevelopmentTaxCategoryId,
        );
        denominator = input.researchAndDevelopmentExpenses;
        break;
      case 'FOREIGN_SUBCONTRACTING_SHARE_OF_RND':
        lines = input.lines.filter(
          line => line.taxCategoryId === input.foreignDevelopmentTaxCategoryId,
        );
        denominator = input.researchAndDevelopmentExpenses;
        break;
    }
    const excludesAreaA =
      condition.kind === 'LOCAL_SUBCONTRACTING_SHARE_OF_RND' && condition.excludeAreaA;

    let numerator = 0;
    let excluded = 0;
    let unknownAreaCount = 0;
    let unknownAmount = 0;
    let misclassifiedCount = 0;
    let misclassifiedAmount = 0;
    const base = groupByCounterparty(lines).map((group): TaxRulingBaseLineProto => {
      const counterparty =
        group.counterpartyId === null ? undefined : input.counterparties.get(group.counterpartyId);
      const business = counterparty?.business ?? null;
      let area: ReturnType<typeof deriveSubcontractorArea> | null = null;
      const override = group.counterpartyId
        ? (input.overrides.get(group.counterpartyId) ?? null)
        : null;
      if (withArea) {
        area = counterparty?.isPaymentPlatform
          ? {
              area: 'UNKNOWN',
              source: 'NONE',
              matchedLocality: null,
              explanation:
                'Paid through a payment platform: link the worker (its platform contract) so the amount is attributed to them.',
            }
          : business === null
            ? {
                area: 'UNKNOWN',
                source: 'NONE',
                matchedLocality: null,
                explanation:
                  group.counterpartyId === null
                    ? 'The ledger records have no counterparty.'
                    : 'The counterparty is not a business, so it has no address.',
              }
            : deriveSubcontractorArea(business, year, override);
        if (area.area === 'UNKNOWN') {
          unknownAreaCount += 1;
          unknownAmount += group.amount;
        }
      }
      let misclassification: TaxRulingBaseLineProto['misclassification'] = null;
      if (condition.kind === 'LOCAL_SUBCONTRACTING_SHARE_OF_RND' && area?.area === 'ABROAD') {
        misclassification = 'MOVE_TO_FOREIGN';
      } else if (
        condition.kind === 'FOREIGN_SUBCONTRACTING_SHARE_OF_RND' &&
        area !== null &&
        area.area !== 'ABROAD' &&
        (business?.country === 'ISR' || area.source === 'OVERRIDE')
      ) {
        misclassification = 'MOVE_TO_LOCAL';
      }
      if (misclassification) {
        misclassifiedCount += 1;
        misclassifiedAmount += group.amount;
      }
      const inBase = !(excludesAreaA && area?.area === 'AREA_A');
      if (inBase) {
        numerator += group.amount;
      } else {
        excluded += group.amount;
      }
      return {
        id: `${condition.kind}:${year}:${index}:${group.counterpartyId ?? 'none'}`,
        counterpartyId: group.counterpartyId,
        counterpartyName: counterparty?.name ?? null,
        amount: amount(group.amount),
        city: business?.city ?? null,
        country: business?.country ?? null,
        developmentArea: area?.area ?? null,
        developmentAreaSource: area?.source ?? null,
        matchedLocality: area?.matchedLocality ?? null,
        developmentAreaNote: area?.explanation ?? null,
        developmentAreaSetBy: area?.source === 'OVERRIDE' ? (override?.setBy ?? null) : null,
        developmentAreaSetAt: area?.source === 'OVERRIDE' ? (override?.setAt ?? null) : null,
        misclassification,
        inBase,
      };
    });
    if (condition.kind === 'RND_SHARE_OF_INCOME') {
      // the figure is the report's own R&D total, the lines only show where it comes from
      numerator = input.researchAndDevelopmentExpenses;
    }

    const ratioValue = denominator === 0 ? null : numerator / denominator;
    let undecidedReason: string | null = null;
    if (ratioValue === null) {
      undecidedReason = 'The denominator is zero, so the ratio is undefined.';
    } else if (misclassifiedCount > 0) {
      // the figure is built on lines booked to the wrong category: it is no result until they move
      undecidedReason =
        condition.kind === 'LOCAL_SUBCONTRACTING_SHARE_OF_RND'
          ? `${misclassifiedCount} counterpart${misclassifiedCount === 1 ? 'y is' : 'ies are'} abroad but booked to the local development category: move ${misclassifiedCount === 1 ? 'it' : 'them'} to the foreign development category.`
          : `${misclassifiedCount} counterpart${misclassifiedCount === 1 ? 'y is' : 'ies are'} in Israel but booked to the foreign development category: move ${misclassifiedCount === 1 ? 'it' : 'them'} to the local development category.`;
    }
    return {
      id: `corporate-tax-ruling-condition-${year}-${condition.id ?? `default-${condition.kind}`}`,
      conditionId: condition.id,
      regimeId: condition.regimeId,
      kind: condition.kind,
      direction: condition.direction,
      thresholdPercent: condition.thresholdPercent,
      excludeAreaA: condition.excludeAreaA,
      rule: describeTaxRulingCondition(condition, isDefault),
      numerator: amount(numerator),
      denominator: amount(denominator),
      ratio:
        ratioValue === null ? null : { value: ratioValue, formatted: formatPercent(ratioValue) },
      isCompliant:
        undecidedReason === null
          ? meets(condition.direction, ratioValue!, condition.thresholdPercent)
          : null,
      undecidedReason,
      excludedAreaAAmount: amount(excluded),
      unknownAreaCount,
      unknownAreaAmount: amount(unknownAmount),
      misclassifiedCount,
      misclassifiedAmount: amount(misclassifiedAmount),
      base,
    };
  };

  const checks = input.conditions.map((condition, index) =>
    check(condition, input.usesDefaults, index),
  );

  // the legacy single-rule fields: the first condition of the kind, else the default of the kind
  const legacy = (kind: TaxRulingConditionKind): CorporateTaxRule => {
    const existing = checks.find(entry => entry.kind === kind);
    const entry =
      existing ??
      check(
        {
          ...DEFAULT_TAX_RULING_CONDITIONS.find(condition => condition.kind === kind)!,
          id: null,
          regimeId: null,
        },
        true,
        -1,
      );
    const numerator = entry.numerator.raw;
    const denominator = entry.denominator.raw;
    // as before: a zero denominator gives a non-finite ratio, which is not compliant
    const value = numerator / denominator;
    return {
      id: `corporate-tax-rule-${hashStringToInt(entry.rule)}`,
      rule: entry.rule,
      isCompliant: entry.isCompliant ?? false,
      percentage: { value, formatted: formatPercent(value) },
    };
  };

  return {
    checks,
    rndRelativeToIncome: legacy('RND_SHARE_OF_INCOME'),
    localDevelopmentRelativeToRnd: legacy('LOCAL_SUBCONTRACTING_SHARE_OF_RND'),
    foreignDevelopmentRelativeToRnd: legacy('FOREIGN_SUBCONTRACTING_SHARE_OF_RND'),
  };
}
