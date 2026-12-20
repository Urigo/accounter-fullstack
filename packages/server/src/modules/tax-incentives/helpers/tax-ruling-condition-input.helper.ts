import { GraphQLError } from 'graphql';
import type {
  IGetTaxRulingConditionsByOwnerIdsResult,
  TaxIncentiveRegimeProto,
  TaxRulingConditionDirection,
  TaxRulingConditionKind,
} from '../types.js';
import {
  MAX_TAX_INCENTIVE_YEAR,
  MIN_TAX_INCENTIVE_YEAR,
} from './tax-incentive-regime-input.helper.js';

/** GraphQL `TaxRulingCondition` parent: a `tax_ruling_conditions` row in camelCase. */
export interface TaxRulingConditionProto {
  id: string;
  ownerId: string;
  regimeId: string;
  kind: TaxRulingConditionKind;
  direction: TaxRulingConditionDirection;
  /** Percent: 7 is 7%. */
  thresholdPercent: number;
  /** `null` = the regime's first year. */
  fromYear: number | null;
  /** `null` = the regime's last year. */
  toYear: number | null;
  excludeAreaA: boolean;
}

/** The editable fields of a condition as GraphQL delivers them (`TaxRulingConditionInput`). */
export interface RawTaxRulingConditionInput {
  kind: TaxRulingConditionKind;
  direction: TaxRulingConditionDirection;
  thresholdPercent: number;
  fromYear?: number | null;
  toYear?: number | null;
  excludeAreaA?: boolean | null;
}

/** A condition as the resolver hands it to the provider: validated and normalized. */
export type TaxRulingConditionRowInput = Omit<
  TaxRulingConditionProto,
  'id' | 'ownerId' | 'regimeId'
>;

function badUserInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

function assertYear(year: number, name: string): void {
  if (!Number.isInteger(year) || year < MIN_TAX_INCENTIVE_YEAR || year > MAX_TAX_INCENTIVE_YEAR) {
    throw badUserInput(
      `${name} must be a year between ${MIN_TAX_INCENTIVE_YEAR} and ${MAX_TAX_INCENTIVE_YEAR} (got ${year})`,
    );
  }
}

/**
 * Validates a condition against the regime it belongs to: a threshold of 0 to 100 percent (four
 * decimals at most are kept), and years within the regime's years, `fromYear` not after `toYear`.
 * `excludeAreaA` defaults to true; it only means something for local subcontracting.
 */
export function normalizeTaxRulingConditionInput(
  input: RawTaxRulingConditionInput,
  regime: Pick<TaxIncentiveRegimeProto, 'fromYear' | 'toYear'>,
): TaxRulingConditionRowInput {
  const { thresholdPercent } = input;
  if (!Number.isFinite(thresholdPercent) || thresholdPercent < 0 || thresholdPercent > 100) {
    throw badUserInput(
      `thresholdPercent must be a percentage between 0 and 100 (got ${thresholdPercent})`,
    );
  }
  const fromYear = input.fromYear ?? null;
  const toYear = input.toYear ?? null;
  const regimeRange = `${regime.fromYear}-${regime.toYear ?? ''}`;
  for (const [year, name] of [
    [fromYear, 'fromYear'],
    [toYear, 'toYear'],
  ] as const) {
    if (year === null) {
      continue;
    }
    assertYear(year, name);
    if (year < regime.fromYear || (regime.toYear !== null && year > regime.toYear)) {
      throw badUserInput(`${name} (${year}) must be within the regime's years (${regimeRange})`);
    }
  }
  if (fromYear !== null && toYear !== null && toYear < fromYear) {
    throw badUserInput(`toYear (${toYear}) cannot be before fromYear (${fromYear})`);
  }
  return {
    kind: input.kind,
    direction: input.direction,
    thresholdPercent: Math.round(thresholdPercent * 10_000) / 10_000,
    fromYear,
    toYear,
    excludeAreaA: input.excludeAreaA ?? true,
  };
}

/** A stored `tax_ruling_conditions` row → the camelCase condition. */
export function mapTaxRulingConditionRow(
  row: IGetTaxRulingConditionsByOwnerIdsResult,
): TaxRulingConditionProto {
  return {
    id: row.id,
    ownerId: row.owner_id,
    regimeId: row.regime_id,
    kind: row.kind,
    direction: row.direction,
    // pgtyped reads numeric as a string
    thresholdPercent: Number(row.threshold_percent),
    fromYear: row.from_year,
    toYear: row.to_year,
    excludeAreaA: row.exclude_area_a,
  };
}

const PG_CHECK_VIOLATION = '23514';
const PG_FOREIGN_KEY_VIOLATION = '23503';

/** Turns the database errors a condition write can hit into errors the caller can act on. */
export function translateTaxRulingConditionWriteError(error: unknown): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === PG_CHECK_VIOLATION) {
    return badUserInput('A tax ruling condition value is out of range');
  }
  if (code === PG_FOREIGN_KEY_VIOLATION) {
    return new GraphQLError('The tax incentive regime was not found', {
      extensions: { code: 'NOT_FOUND' },
    });
  }
  return error;
}

/**
 * The conditions the corporate tax ruling compliance report checks when no regime in force sets any
 * for the year: the three it hard-coded before they became setup data.
 */
export const DEFAULT_TAX_RULING_CONDITIONS: readonly TaxRulingConditionRowInput[] = [
  {
    kind: 'RND_SHARE_OF_INCOME',
    direction: 'AT_LEAST',
    thresholdPercent: 7,
    fromYear: null,
    toYear: null,
    excludeAreaA: true,
  },
  {
    kind: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
    direction: 'UNDER',
    thresholdPercent: 10,
    fromYear: null,
    toYear: null,
    excludeAreaA: true,
  },
  {
    kind: 'FOREIGN_SUBCONTRACTING_SHARE_OF_RND',
    direction: 'UNDER',
    thresholdPercent: 10,
    fromYear: null,
    toYear: null,
    excludeAreaA: true,
  },
];

/** A condition the report checks for a year, with where it comes from. */
export interface EffectiveTaxRulingCondition extends TaxRulingConditionRowInput {
  /** The stored condition; `null` for a default. */
  id: string | null;
  regimeId: string | null;
}

/**
 * The conditions that apply to a tax year: those of the regimes in force that year (fromYear not
 * after it, toYear empty or not before it) whose own years, bounded by the regime's, cover it. When
 * there are none, the defaults, with `usesDefaults` set.
 */
export function taxRulingConditionsForYear(
  regimes: readonly Pick<TaxIncentiveRegimeProto, 'id' | 'fromYear' | 'toYear'>[],
  conditions: readonly TaxRulingConditionProto[],
  year: number,
): { conditions: EffectiveTaxRulingCondition[]; usesDefaults: boolean } {
  const regimesInForce = new Map(
    regimes
      .filter(
        regime => regime.fromYear <= year && (regime.toYear === null || regime.toYear >= year),
      )
      .map(regime => [regime.id, regime]),
  );
  const applying = conditions.filter(
    condition =>
      regimesInForce.has(condition.regimeId) &&
      (condition.fromYear === null || condition.fromYear <= year) &&
      (condition.toYear === null || condition.toYear >= year),
  );
  if (applying.length === 0) {
    return {
      conditions: DEFAULT_TAX_RULING_CONDITIONS.map(condition => ({
        ...condition,
        id: null,
        regimeId: null,
      })),
      usesDefaults: true,
    };
  }
  return {
    conditions: applying.map(({ ownerId: _ownerId, ...condition }) => condition),
    usesDefaults: false,
  };
}
