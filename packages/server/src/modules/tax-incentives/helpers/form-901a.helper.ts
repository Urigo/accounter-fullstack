import { GraphQLError } from 'graphql';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AnnualRevenueRecord } from '../../reports/helpers/annual-revenue.helper.js';
import {
  roundingTolerance,
  SHAAM6111_MISSING_VAT_NUMBER_MESSAGE,
} from '../../reports/helpers/shaam6111-computation.helper.js';
import type {
  DevelopmentArea,
  TaxIncentiveRegimeProto,
  TaxIncentivesDerivation,
} from '../types.js';
import {
  COMPETITIVENESS_MIN_SHARE_PERCENT,
  FORM_INDIVIDUAL_MARKET_LINES,
  INDIVIDUAL_MARKET_SHARE_PERCENT,
  ISRAEL_COUNTRY_CODE,
  marketOf,
  POPULATION_SOURCE_YEAR,
  populationOf,
  populationThreshold,
  SINGLE_MARKET_MAX_SHARE_PERCENT,
} from './form-901a-markets.js';
import { isForm901aRegime } from './tax-incentives.helper.js';

/**
 * Form 901א (annual notice of an industrial preferred enterprise, s.18A of the Law for the
 * Encouragement of Capital Investments): the markets table and the checks around it. Pure: the
 * resolver loads the revenue records, the regimes and the header data.
 */

export type Form901aIssueSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface Form901aIssue {
  /** Stable machine-readable identifier of the rule. */
  code: string;
  severity: Form901aIssueSeverity;
  message: string;
}

export type Form901aRowKind = 'ISRAEL' | 'MARKET' | 'OTHER_MARKETS';

export interface Form901aRow {
  kind: Form901aRowKind;
  /** The market code (a country code while a market is a country); `null` for "other markets". */
  marketCode: string | null;
  marketName: string | null;
  /** Revenue in whole local-currency units. */
  revenue: number;
  /** Share of the total sales in percent, 2 decimals. */
  sharePercent: number;
  /** Inhabitants, when known; always `null` for "other markets". */
  population: number | null;
  /** Population at or above the year's threshold; `null` when unknown or for "other markets". */
  meetsPopulationThreshold: boolean | null;
  /**
   * Whether the row's box (√) is ticked on the paper form. The form marks the markets whose
   * population is BELOW the threshold ("פחות מ"). `null` for the Israel row (no box) and for a
   * market of unknown population. On the "other markets" row it is `true` when every market in
   * the bucket has a known population below the threshold, `false` when the bucket is empty, and
   * otherwise `null` (a market of unknown or at-or-above-threshold population: to confirm with the
   * accountant).
   */
  markOnForm: boolean | null;
}

/** Condition (b) of s.18A(c)(1): no single market, Israel included, is over 75% of the sales. */
export interface Form901aSingleMarketCapTest {
  /** `null` when unattributed revenue could change the result, or there is no revenue. */
  met: boolean | null;
  /** The largest market (Israel included). */
  marketCode: string | null;
  marketName: string | null;
  /** Its share of the total sales in percent (the row's share when it has one). */
  sharePercent: number | null;
  maxSharePercent: number;
}

/** Condition (c) of s.18A(c)(1): at least 25% of the sales go to one market that is large enough. */
export interface Form901aLargeMarketTest {
  /** `null` when unattributed revenue or an unknown population could change the result. */
  met: boolean | null;
  /** The largest market whose population meets the threshold. */
  marketCode: string | null;
  marketName: string | null;
  sharePercent: number | null;
  requiredSharePercent: number;
}

export interface Form901aCompetitiveness {
  /** (b) or (c); `null` when neither is met and one of them is undetermined. */
  met: boolean | null;
  singleMarketCap: Form901aSingleMarketCapTest;
  largeMarket: Form901aLargeMarketTest;
  /** Condition (a), a biotech / nano sector approval, cannot be computed: always `false`. */
  sectorConditionComputed: false;
}

export interface Form901aMarketsTable {
  year: number;
  rows: Form901aRow[];
  /** Total sales of the year in whole local-currency units: all revenue, attributed or not. */
  total: number;
  /** Revenue that has no customer or country, in whole local-currency units. */
  unattributedRevenue: number;
  /** The unattributed revenue's share of the total sales, from the same rounding as the rows. */
  unattributedSharePercent: number;
  populationThreshold: number;
  /** The year the population figures estimate. */
  populationSourceYear: number;
  competitiveness: Form901aCompetitiveness;
  issues: Form901aIssue[];
}

/* ------------------------------------------------------------------------------------------------
 * Rounding
 * ---------------------------------------------------------------------------------------------- */

/**
 * Rounds `values` to `decimals` places so that they add up to `target` (rounded to the same
 * places), by the largest-remainder method: every value is floored to the grid, then the units
 * that are still missing go one by one to the values with the largest dropped remainder (ties to
 * the earlier value). Plain rounding can leave printed shares at 99.99 or 100.01; this cannot.
 * Works on negative values too (a market with net credit notes).
 */
export function largestRemainderRound(
  values: readonly number[],
  target: number,
  decimals: number,
): number[] {
  const scale = 10 ** decimals;
  // trim float noise (0.07 * 100 = 7.000000000000001) before flooring
  const scaled = values.map(value => Math.round(value * scale * 1e6) / 1e6);
  const floors = scaled.map(Math.floor);
  const targetUnits = Math.round(target * scale);
  let missing = targetUnits - floors.reduce((sum, value) => sum + value, 0);
  const order = scaled
    .map((value, index) => ({ index, remainder: value - floors[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  const result = [...floors];
  for (let i = 0; missing > 0 && order.length > 0; i = (i + 1) % order.length) {
    result[order[i].index] += 1;
    missing -= 1;
  }
  return result.map(units => units / scale);
}

/* ------------------------------------------------------------------------------------------------
 * Markets table
 * ---------------------------------------------------------------------------------------------- */

export interface Form901aMarketsInput {
  year: number;
  /** The year's P&L revenue records, in the local currency (`getAnnualRevenueRecords`). */
  records: readonly AnnualRevenueRecord[];
  /** The owner's local currency code (ILS): a record in another currency is a foreign invoice. */
  localCurrency: string;
  /** Customer names by business ID, for messages. */
  customerNames?: ReadonlyMap<string, string>;
  /** Market (country) names by code; a missing one falls back to the code. */
  marketNames?: ReadonlyMap<string, string>;
}

interface MarketTotal {
  code: string;
  /** Agorot (hundredths): sums of integers are exact, so share comparisons are too. */
  cents: number;
}

const toCents = (amount: number) => Math.round(amount * 100);

/**
 * The records of customers recorded as Israeli (`businesses.country` defaults to 'ISR') whose
 * revenue is in a foreign currency: probably a foreign customer whose country was never set, whose
 * sales then land on the Israel row. One entry per customer.
 */
export function findLikelyMisclassifiedIsraeliCustomers(
  records: readonly AnnualRevenueRecord[],
  localCurrency: string,
): Array<{
  businessId: string;
  currencies: string[];
  recordCount: number;
  /** Revenue of the foreign-currency records, in the local currency. */
  amountLocal: number;
}> {
  const byCustomer = new Map<
    string,
    { currencies: Set<string>; recordCount: number; cents: number }
  >();
  for (const record of records) {
    if (
      !record.businessId ||
      marketOf(record.country ?? '') !== ISRAEL_COUNTRY_CODE ||
      record.currency === localCurrency
    ) {
      continue;
    }
    const entry = byCustomer.get(record.businessId) ?? {
      currencies: new Set<string>(),
      recordCount: 0,
      cents: 0,
    };
    entry.currencies.add(record.currency);
    entry.recordCount += 1;
    entry.cents += toCents(record.amountLocal);
    byCustomer.set(record.businessId, entry);
  }
  return [...byCustomer.entries()].map(([businessId, entry]) => ({
    businessId,
    currencies: [...entry.currencies].sort(),
    recordCount: entry.recordCount,
    amountLocal: entry.cents / 100,
  }));
}

/**
 * A percentage in a message that compares it with a limit: 2 decimals, but more when rounding
 * would print the limit itself ("75.00% over the 75% cap") although the value is not on it.
 */
const formatPercentAgainst = (value: number, limit: number) => {
  for (let decimals = 2; decimals <= 6; decimals += 1) {
    const text = value.toFixed(decimals);
    if (Number(text) !== limit || value === limit) {
      return `${text}%`;
    }
  }
  return `${value}%`;
};
const formatAmount = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * The markets table of form 901א for a tax year, with the competitiveness test and the issues of
 * the table itself.
 *
 * - Market: `marketOf(customer country)`. The Israel row (market `ISR`) is always present, even at
 *   0. Every other market whose share of the total sales is STRICTLY greater than 5% has a row of
 *   its own, largest first; the rest are summed into one "other markets" row (always present, as
 *   on the form). More than 4 individual markets are all returned (the form has 4 lines) with an
 *   issue.
 * - Total: all the year's revenue, including revenue with no customer or country. That revenue is
 *   `unattributedRevenue`: it cannot be placed on a market row, so it is an ERROR issue (the form
 *   cannot be filed until it is resolved) and the rows add up to the total less it.
 * - Amounts are whole shekels and shares percent with 2 decimals, both rounded with the
 *   largest-remainder method over the rows and the unattributed revenue, so they add up to the
 *   rounded total and to 100.00 exactly.
 * - Population: each market row carries its population (curated map) and whether it meets the
 *   year's threshold; an unknown population is a WARNING (tick the box by hand).
 * - Competitiveness (`evaluateCompetitiveness`): (b) no market over 75% or (c) at least 25% to a
 *   market that meets the threshold; a WARNING when neither holds, another when undetermined.
 * - The sales base is the P&L revenue (sort codes 800 and 810), as decided by the user.
 */
export function buildForm901aMarketsTable(input: Form901aMarketsInput): Form901aMarketsTable {
  const { year, records, localCurrency, customerNames, marketNames } = input;
  const threshold = populationThreshold(year);
  const issues: Form901aIssue[] = [];
  const marketName = (code: string) => marketNames?.get(code) ?? code;

  // 1. revenue by market, in cents
  const marketCents = new Map<string, number>();
  let unattributedCents = 0;
  for (const record of records) {
    const cents = toCents(record.amountLocal);
    if (!record.businessId || !record.country) {
      unattributedCents += cents;
      continue;
    }
    const market = marketOf(record.country);
    marketCents.set(market, (marketCents.get(market) ?? 0) + cents);
  }
  const attributedCents = [...marketCents.values()].reduce((sum, cents) => sum + cents, 0);
  const totalCents = attributedCents + unattributedCents;

  // 2. rows: Israel, then the markets above 5% (exact comparison in cents: 5% itself is "other")
  const exceedsIndividualShare = (cents: number) =>
    totalCents > 0 && cents * 100 > INDIVIDUAL_MARKET_SHARE_PERCENT * totalCents;
  const markets: MarketTotal[] = [...marketCents.entries()]
    .filter(([code]) => code !== ISRAEL_COUNTRY_CODE)
    .map(([code, cents]) => ({ code, cents }))
    .sort((a, b) => b.cents - a.cents || a.code.localeCompare(b.code));
  const individual = markets.filter(market => exceedsIndividualShare(market.cents));
  const otherCents = markets
    .filter(market => !exceedsIndividualShare(market.cents))
    .reduce((sum, market) => sum + market.cents, 0);
  const israelCents = marketCents.get(ISRAEL_COUNTRY_CODE) ?? 0;

  type Draft = {
    kind: Form901aRowKind;
    code: string | null;
    cents: number;
  };
  const drafts: Draft[] = [
    { kind: 'ISRAEL', code: ISRAEL_COUNTRY_CODE, cents: israelCents },
    ...individual.map(market => ({
      kind: 'MARKET' as const,
      code: market.code,
      cents: market.cents,
    })),
    { kind: 'OTHER_MARKETS', code: null, cents: otherCents },
  ];

  // 3. whole shekels and shares that add up (the unattributed revenue takes part, unshown)
  const parts = [...drafts.map(draft => draft.cents), unattributedCents];
  const total = Math.round(totalCents / 100);
  const revenues = largestRemainderRound(
    parts.map(cents => cents / 100),
    total,
    0,
  );
  const shares =
    totalCents > 0
      ? largestRemainderRound(
          parts.map(cents => (cents / totalCents) * 100),
          100,
          2,
        )
      : parts.map(() => 0);

  const otherBucket = markets.filter(market => !exceedsIndividualShare(market.cents));
  const rows: Form901aRow[] = drafts.map((draft, index) => {
    const population = draft.code ? populationOf(draft.code) : null;
    const meets = population ? population.population >= threshold : null;
    let markOnForm: boolean | null = null;
    if (draft.kind === 'MARKET' && meets !== null) {
      markOnForm = !meets;
    } else if (draft.kind === 'OTHER_MARKETS') {
      if (otherBucket.length === 0) {
        // nothing in the bucket (a 0 line): nothing to tick
        markOnForm = false;
      } else if (
        // every market of the bucket is known to be below the threshold
        otherBucket.every(market => {
          const known = populationOf(market.code);
          return known !== null && known.population < threshold;
        })
      ) {
        markOnForm = true;
      }
    }
    return {
      kind: draft.kind,
      marketCode: draft.code,
      marketName: draft.code ? marketName(draft.code) : null,
      revenue: revenues[index],
      sharePercent: shares[index],
      population: population?.population ?? null,
      meetsPopulationThreshold: meets,
      markOnForm,
    };
  });
  const unattributedRevenue = revenues[revenues.length - 1];
  const unattributedSharePercent = shares[shares.length - 1];

  // 4. issues of the table
  if (totalCents <= 0) {
    issues.push({
      code: 'NO_REVENUE',
      severity: 'WARNING',
      message:
        totalCents === 0
          ? `No revenue is booked in ${year}: every share is 0%.`
          : `The revenue booked in ${year} is negative: the shares are not meaningful.`,
    });
  }
  if (unattributedCents !== 0) {
    issues.push({
      code: 'UNATTRIBUTED_REVENUE',
      severity: 'ERROR',
      message: `${formatAmount(unattributedCents / 100)} ${localCurrency} of the ${year} revenue has no customer or country, so it cannot be placed on a market row. The form cannot be filed until each such charge is linked to a customer with a country; it is counted in the total.`,
    });
  }
  if (individual.length > FORM_INDIVIDUAL_MARKET_LINES) {
    issues.push({
      code: 'TOO_MANY_MARKETS',
      severity: 'WARNING',
      message: `${individual.length} markets exceed ${INDIVIDUAL_MARKET_SHARE_PERCENT}% of the sales, but the form has ${FORM_INDIVIDUAL_MARKET_LINES} lines for them: all are listed; attach the rest on a continuation sheet.`,
    });
  }
  for (const row of rows) {
    if (row.kind === 'MARKET' && row.population === null) {
      issues.push({
        code: 'MARKET_POPULATION_UNKNOWN',
        severity: 'WARNING',
        message: `The population of ${row.marketName} (${row.marketCode}) is not known: tick its box on the form by hand (the ${year} threshold is ${threshold.toLocaleString('en-US')} inhabitants).`,
      });
    }
  }
  for (const finding of findLikelyMisclassifiedIsraeliCustomers(records, localCurrency)) {
    const name = customerNames?.get(finding.businessId) ?? finding.businessId;
    issues.push({
      code: 'LIKELY_MISCLASSIFIED_ISRAELI_CUSTOMER',
      severity: 'WARNING',
      message: `${name} is recorded as an Israeli customer, but ${finding.recordCount} of its revenue records (${formatAmount(finding.amountLocal)} ${localCurrency} in total) are in ${finding.currencies.join('/')}. If it is a foreign customer, set its country: until then its sales are on the Israel row.`,
    });
  }

  // 5. competitiveness
  const shareOfMarket = (code: string, cents: number): number | null => {
    if (totalCents <= 0) {
      return null;
    }
    // the row's own (largest-remainder) share, so the two never disagree
    const row = rows.find(item => item.marketCode === code && item.kind !== 'OTHER_MARKETS');
    return row ? row.sharePercent : Math.round((cents / totalCents) * 10_000) / 100;
  };
  const { competitiveness, issues: competitivenessIssues } = evaluateCompetitiveness({
    year,
    threshold,
    marketCents,
    unattributedCents,
    totalCents,
    marketName,
    shareOfMarket,
  });
  issues.push(...competitivenessIssues);

  return {
    year,
    rows,
    total,
    unattributedRevenue,
    unattributedSharePercent,
    populationThreshold: threshold,
    populationSourceYear: POPULATION_SOURCE_YEAR,
    competitiveness,
    issues,
  };
}

/**
 * The competitiveness test of s.18A(c)(1) (מפעל תחרותי), met by any ONE of:
 * (a) a biotech or nano sector approval: not computable, so never counted;
 * (b) the income from sales to any single market, Israel included, is at most 75% of the sales;
 * (c) at least 25% of the sales go to one market whose population meets the year's threshold.
 *
 * `met` is (b) or (c). A condition is `null` (undetermined) when revenue with no customer or
 * country could change it: the unattributed revenue may belong to any market, so a market's cents
 * lie between its attributed cents plus the unattributed credits and plus the unattributed
 * invoices. (b) is null when the largest market is within 75% only on one side of that range; (c)
 * when the best large market reaches 25% only on one side. (c) is also undetermined when a market of unknown population has at least 25%. Comparisons
 * are exact, in cents: exactly 75% passes (b) and exactly 25% passes (c).
 */
function evaluateCompetitiveness(input: {
  year: number;
  threshold: number;
  marketCents: ReadonlyMap<string, number>;
  unattributedCents: number;
  totalCents: number;
  marketName: (code: string) => string;
  shareOfMarket: (code: string, cents: number) => number | null;
}): { competitiveness: Form901aCompetitiveness; issues: Form901aIssue[] } {
  const { year, threshold, marketCents, unattributedCents, totalCents, marketName, shareOfMarket } =
    input;
  const hasSales = totalCents > 0;
  // revenue with no customer could belong to any market: credits (negative) lower a market's
  // cents, invoices raise them, so each market's cents lie between `+ low` and `+ high`
  const unattributedLow = Math.min(unattributedCents, 0);
  const unattributedHigh = Math.max(unattributedCents, 0);
  const byRevenue = (a: { code: string; cents: number }, b: { code: string; cents: number }) =>
    b.cents - a.cents || a.code.localeCompare(b.code);
  const markets = [...marketCents.entries()].map(([code, cents]) => ({ code, cents }));

  // (b) no single market over 75%
  const largest = [...markets].sort(byRevenue)[0] ?? null;
  let capMet: boolean | null = null;
  if (hasSales) {
    if (!largest) {
      // every sale is unattributed: it could all be one market
      capMet = null;
    } else if (
      (largest.cents + unattributedHigh) * 100 <=
      SINGLE_MARKET_MAX_SHARE_PERCENT * totalCents
    ) {
      capMet = true;
    } else if (
      (largest.cents + unattributedLow) * 100 >
      SINGLE_MARKET_MAX_SHARE_PERCENT * totalCents
    ) {
      capMet = false;
    } else {
      // the unattributed revenue could move the largest market across 75%
      capMet = null;
    }
  }

  // (c) at least 25% to one market of at least the threshold population
  const qualifying = markets
    .filter(market => {
      const population = populationOf(market.code);
      return population !== null && population.population >= threshold;
    })
    .sort(byRevenue);
  const best = qualifying[0] ?? null;
  const reachesRequired = (cents: number) =>
    cents * 100 >= COMPETITIVENESS_MIN_SHARE_PERCENT * totalCents;
  const unknownLarge = markets.filter(
    market => populationOf(market.code) === null && reachesRequired(market.cents),
  );
  let largeMet: boolean | null = null;
  if (hasSales) {
    const bestCents = best?.cents ?? 0;
    if (best && reachesRequired(bestCents + unattributedLow)) {
      largeMet = true;
    } else if (reachesRequired(bestCents + unattributedHigh) || unknownLarge.length > 0) {
      largeMet = null;
    } else {
      largeMet = false;
    }
  }

  let met: boolean | null = null;
  if (capMet === true || largeMet === true) {
    met = true;
  } else if (capMet === false && largeMet === false) {
    met = false;
  }

  const competitiveness: Form901aCompetitiveness = {
    met,
    singleMarketCap: {
      met: capMet,
      marketCode: largest?.code ?? null,
      marketName: largest ? marketName(largest.code) : null,
      sharePercent: largest ? shareOfMarket(largest.code, largest.cents) : null,
      maxSharePercent: SINGLE_MARKET_MAX_SHARE_PERCENT,
    },
    largeMarket: {
      met: largeMet,
      marketCode: best?.code ?? null,
      marketName: best ? marketName(best.code) : null,
      sharePercent: best ? shareOfMarket(best.code, best.cents) : null,
      requiredSharePercent: COMPETITIVENESS_MIN_SHARE_PERCENT,
    },
    sectorConditionComputed: false,
  };

  const issues: Form901aIssue[] = [];
  const thresholdText = threshold.toLocaleString('en-US');
  if (met === false) {
    const exactShare = (cents: number) => (cents / totalCents) * 100;
    const bestText = best
      ? `the largest market that meets the population threshold (${thresholdText} inhabitants in ${year}) is ${marketName(best.code)}, with ${formatPercentAgainst(exactShare(best.cents), COMPETITIVENESS_MIN_SHARE_PERCENT)}, under the required ${COMPETITIVENESS_MIN_SHARE_PERCENT}%`
      : `no market with sales meets the population threshold (${thresholdText} inhabitants in ${year})`;
    issues.push({
      code: 'COMPETITIVENESS_NOT_MET',
      severity: 'WARNING',
      message: `Neither competitiveness condition of s.18A(c)(1) is met in ${year}. (b) ${marketName(largest!.code)} has ${formatPercentAgainst(exactShare(largest!.cents), SINGLE_MARKET_MAX_SHARE_PERCENT)} of the sales, over the ${SINGLE_MARKET_MAX_SHARE_PERCENT}% cap on a single market; (c) ${bestText}. A biotech or nano sector approval (condition (a)) could still make the enterprise competitive: it is not computed here. To be confirmed with the accountant.`,
    });
  } else if (met === null && hasSales) {
    const reasons: string[] = [];
    if (unattributedCents !== 0) {
      reasons.push(
        `${formatAmount(unattributedCents / 100)} of the revenue has no customer or country and could change the result`,
      );
    }
    if (unknownLarge.length > 0) {
      reasons.push(
        `the population of ${unknownLarge.map(market => marketName(market.code)).join(', ')} is not known, and its share is at least ${COMPETITIVENESS_MIN_SHARE_PERCENT}%`,
      );
    }
    issues.push({
      code: 'COMPETITIVENESS_UNDETERMINED',
      severity: 'WARNING',
      message: `The competitiveness conditions of s.18A(c)(1) in ${year} cannot be settled: ${reasons.join('; ')}. Resolve it and check again. To be confirmed with the accountant.`,
    });
  }
  return { competitiveness, issues };
}

/* ------------------------------------------------------------------------------------------------
 * Gate and header
 * ---------------------------------------------------------------------------------------------- */

/** An INFO issue when the year's regimes do not require form 901א (the report is still computed). */
export function form901aGateIssues(incentives: TaxIncentivesDerivation, year: number) {
  const issues: Form901aIssue[] = [];
  if (!incentives.requiresForm901a) {
    issues.push({
      code: 'FORM_NOT_REQUIRED',
      severity: 'INFO',
      message:
        incentives.activeRegimes.length === 0
          ? `No tax incentive regime is in force in ${year}, so form 901a is not required. The figures are shown for reference.`
          : `None of the regimes in force in ${year} is an industrial preferred or special preferred enterprise, so form 901a is not required. The figures are shown for reference.`,
    });
  }
  return issues;
}

/**
 * `NOT_REQUIRED`: no election year applies, so no form 908 is expected; `FILED`: a filing date is
 * recorded; `MISSING`: an election year applies but no filing date is recorded.
 */
export type Form901aForm908Status = 'NOT_REQUIRED' | 'FILED' | 'MISSING';

export interface Form901aHeader {
  companyName: string;
  taxFileNumber: string | null;
  address: string | null;
  activityDomain: string | null;
  assessingOffice: string | null;
  /** Date form 908 was filed, when recorded. */
  form908FiledOn: TimelessDateString | null;
  form908Status: Form901aForm908Status;
  developmentArea: DevelopmentArea | null;
}

/**
 * The regimes the header data is read from: those that make form 901a due (an industrial
 * preferred or special preferred enterprise). When none of the active regimes does, all of them.
 */
function sourceRegimes(incentives: TaxIncentivesDerivation): TaxIncentiveRegimeProto[] {
  const required = incentives.activeRegimes.filter(isForm901aRegime);
  return required.length > 0 ? required : incentives.activeRegimes;
}

/** The first value of `pick` among the source regimes, then among the other active regimes. */
function fromSourceRegimes<T>(
  incentives: TaxIncentivesDerivation,
  pick: (regime: TaxIncentiveRegimeProto) => T | null,
): T | null {
  const source = sourceRegimes(incentives);
  const others = incentives.activeRegimes.filter(regime => !source.includes(regime));
  for (const regime of [...source, ...others]) {
    const value = pick(regime);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

/**
 * The 908 filing date of the year: the first recorded among the regimes that make the form
 * required (in the order `taxIncentivesForYear` returns them), then among the other active ones.
 */
export function form908FiledOnOf(incentives: TaxIncentivesDerivation): TimelessDateString | null {
  return fromSourceRegimes(incentives, regime => regime.form908FiledOn);
}

/** The development area of the year, read from the regimes that make the form required first. */
export function form901aDevelopmentAreaOf(
  incentives: TaxIncentivesDerivation,
): DevelopmentArea | null {
  return fromSourceRegimes(incentives, regime => regime.developmentArea);
}

/**
 * The 908 status: `FILED` with a date; `MISSING` when no date is recorded but a regime that makes
 * the form required (any active regime when none does) has an election year; else `NOT_REQUIRED`.
 */
export function form908StatusOf(incentives: TaxIncentivesDerivation): Form901aForm908Status {
  if (form908FiledOnOf(incentives)) {
    return 'FILED';
  }
  return sourceRegimes(incentives).some(regime => regime.electionYear !== null)
    ? 'MISSING'
    : 'NOT_REQUIRED';
}

/**
 * Issues about header data the form needs and the books do not have: no regime, no development
 * area, no 908 filing date although an election year applies, no activity domain, no file number,
 * assessing office or address.
 */
export function form901aHeaderIssues(
  header: Form901aHeader,
  incentives: TaxIncentivesDerivation,
  year: number,
): Form901aIssue[] {
  const issues: Form901aIssue[] = [];
  const warn = (code: string, message: string) =>
    issues.push({ code, severity: 'WARNING', message });

  if (incentives.activeRegimes.length === 0) {
    warn(
      'NO_ACTIVE_REGIME',
      `No tax incentive regime is set for ${year}: add the enterprise's regime (with its development area and form 908 date) on the admin business.`,
    );
  } else {
    if (!header.developmentArea) {
      warn(
        'NO_DEVELOPMENT_AREA',
        `The regime in force in ${year} has no development area: set it on the admin business.`,
      );
    }
    if (header.form908Status === 'MISSING') {
      warn(
        'NO_FORM_908_DATE',
        `The regime in force in ${year} has an election year but no form 908 filing date: set it on the admin business, or the form will say 908 was not filed.`,
      );
    }
  }
  if (!header.activityDomain) {
    warn(
      'NO_ACTIVITY_DOMAIN',
      `No activity domain (occupation description) is set in the ${year} form 1214 profile or the admin business settings: fill it in there.`,
    );
  }
  if (!header.taxFileNumber) {
    warn('NO_TAX_FILE_NUMBER', 'The business has no tax file number (VAT / company number).');
  }
  if (!header.assessingOffice) {
    warn(
      'NO_ASSESSING_OFFICE',
      'The admin business has no tax assessing office (משרד פקיד השומה).',
    );
  }
  if (!header.address) {
    warn('NO_ADDRESS', 'The business has no address.');
  }
  return issues;
}

/* ------------------------------------------------------------------------------------------------
 * 6111 cross-check
 * ---------------------------------------------------------------------------------------------- */

/**
 * The 6111 revenue lines that are domestic (section 1.1 of the layout, `profit-and-loss.ts` of the
 * shaam6111 generator): 1010 sales in Israel, 1015 sales of buildings as a building contractor,
 * 1025 work as a contractor, 1030 services in Israel and 1051 revenue from related parties in
 * Israel. The foreign lines (1020 sales abroad, 1040 services abroad, 1052 related parties abroad)
 * and 1090 (other income) are not domestic revenue.
 */
export const FORM_6111_DOMESTIC_REVENUE_CODES = [1010, 1015, 1025, 1030, 1051] as const;

/**
 * Compares the Israel row with the 6111 domestic revenue (`FORM_6111_DOMESTIC_REVENUE_CODES`).
 * Returns a WARNING when they differ by more than rounding can explain, `null` otherwise.
 *
 * Each 6111 line is rounded to the shekel on its own, and the Israel row has its own
 * largest-remainder rounding, so books that agree exactly can still differ by nearly two shekels.
 *
 * @param lineCount how many rounded amounts the two sides come from: the non-zero domestic 6111
 *   lines that were summed, plus one for the Israel row (see `roundingTolerance`)
 */
export function compareIsraelRowTo6111(
  israelRevenue: number,
  form6111DomesticRevenue: number,
  lineCount: number,
): Form901aIssue | null {
  const difference = israelRevenue - form6111DomesticRevenue;
  if (Math.abs(difference) <= roundingTolerance(lineCount)) {
    return null;
  }
  return {
    code: 'FORM_6111_DOMESTIC_REVENUE_MISMATCH',
    severity: 'WARNING',
    message: `The Israel row (${formatAmount(israelRevenue)}) differs from the domestic revenue of form 6111 (codes ${FORM_6111_DOMESTIC_REVENUE_CODES.join(' + ')}: ${formatAmount(form6111DomesticRevenue)}) by ${formatAmount(difference)}. Check the IRS codes of the revenue entities and the countries of the customers.`,
  };
}

/**
 * The INFO issue for a 6111 computation that failed. The error text is shown only when it is
 * meant for people (a `GraphQLError`, or the known missing-VAT-number precondition); anything
 * else (a database error, say) stays out of the response, so the text is generic.
 */
export function form6111UnavailableIssue(error: unknown): Form901aIssue {
  const isSafeToShow =
    error instanceof GraphQLError ||
    (error instanceof Error && error.message === SHAAM6111_MISSING_VAT_NUMBER_MESSAGE);
  return {
    code: 'FORM_6111_CROSS_CHECK_UNAVAILABLE',
    severity: 'INFO',
    message: isSafeToShow
      ? `The Israel row was not compared with form 6111, which could not be computed: ${(error as Error).message}`
      : 'The Israel row was not compared with form 6111: the 6111 cross-check could not be computed.',
  };
}

/** Orders issues by severity (errors first), keeping the order they were raised in. */
export function sortIssuesBySeverity(issues: readonly Form901aIssue[]): Form901aIssue[] {
  const rank: Record<Form901aIssueSeverity, number> = { ERROR: 0, WARNING: 1, INFO: 2 };
  return issues
    .map((issue, index) => ({ issue, index }))
    .sort((a, b) => rank[a.issue.severity] - rank[b.issue.severity] || a.index - b.index)
    .map(({ issue }) => issue);
}
