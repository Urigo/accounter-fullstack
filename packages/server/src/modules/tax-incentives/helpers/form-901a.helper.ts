import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AnnualRevenueRecord } from '../../reports/helpers/annual-revenue.helper.js';
import type { DevelopmentArea, TaxIncentivesDerivation } from '../types.js';
import {
  COMPETITIVENESS_MIN_SHARE_PERCENT,
  FORM_INDIVIDUAL_MARKET_LINES,
  INDIVIDUAL_MARKET_SHARE_PERCENT,
  ISRAEL_COUNTRY_CODE,
  marketOf,
  populationOf,
  populationThreshold,
} from './form-901a-markets.js';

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
  countryCode: string | null;
  countryName: string | null;
  /** Revenue in whole local-currency units. */
  revenue: number;
  /** Share of the total sales in percent, 2 decimals. */
  sharePercent: number;
  /** Inhabitants, when known; always `null` for "other markets". */
  population: number | null;
  /** Population at or above the year's threshold; `null` when unknown or for "other markets". */
  meetsPopulationThreshold: boolean | null;
  /**
   * Whether the market's box (√) is ticked on the paper form. The form marks the markets whose
   * population is BELOW the threshold ("פחות מ"); `null` for rows without a box (Israel) or
   * without a known population.
   */
  markOnForm: boolean | null;
}

export interface Form901aCompetitiveness {
  met: boolean;
  /** The market with the largest share among those whose population meets the threshold. */
  marketCode: string | null;
  marketName: string | null;
  /** That market's share of the total sales in percent, 2 decimals. */
  share: number | null;
  requiredSharePercent: number;
}

export interface Form901aMarketsTable {
  year: number;
  rows: Form901aRow[];
  /** Total sales of the year in whole local-currency units: all revenue, attributed or not. */
  total: number;
  /** Revenue that has no customer or country, in whole local-currency units. */
  unattributedRevenue: number;
  populationThreshold: number;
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

const formatPercent = (value: number) => `${value.toFixed(2)}%`;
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
 * - Competitiveness: met when at least 25% of the total sales go to a single market whose
 *   population meets the threshold; a WARNING otherwise.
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

  const rows: Form901aRow[] = drafts.map((draft, index) => {
    const population = draft.code ? populationOf(draft.code) : null;
    const meets = population ? population.population >= threshold : null;
    return {
      kind: draft.kind,
      countryCode: draft.code,
      countryName: draft.code ? marketName(draft.code) : null,
      revenue: revenues[index],
      sharePercent: shares[index],
      population: population?.population ?? null,
      meetsPopulationThreshold: meets,
      markOnForm: draft.kind === 'MARKET' && meets !== null ? !meets : null,
    };
  });
  const unattributedRevenue = revenues[revenues.length - 1];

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
        message: `The population of ${row.countryName} (${row.countryCode}) is not known: tick its box on the form by hand (the ${year} threshold is ${threshold.toLocaleString('en-US')} inhabitants).`,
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

  // 5. competitiveness: at least 25% to one market whose population meets the threshold
  const qualifying = [...marketCents.entries()]
    .map(([code, cents]) => ({ code, cents, population: populationOf(code) }))
    .filter(market => market.population && market.population.population >= threshold)
    .sort((a, b) => b.cents - a.cents || a.code.localeCompare(b.code));
  const best = qualifying[0] ?? null;
  const met =
    best !== null &&
    totalCents > 0 &&
    best.cents * 100 >= COMPETITIVENESS_MIN_SHARE_PERCENT * totalCents;
  const competitiveness: Form901aCompetitiveness = {
    met,
    marketCode: best?.code ?? null,
    marketName: best ? marketName(best.code) : null,
    share: best && totalCents > 0 ? Math.round((best.cents / totalCents) * 10_000) / 100 : null,
    requiredSharePercent: COMPETITIVENESS_MIN_SHARE_PERCENT,
  };
  if (!met && totalCents > 0) {
    const unknownBig = [...marketCents.entries()].filter(
      ([code, cents]) =>
        populationOf(code) === null &&
        cents * 100 >= COMPETITIVENESS_MIN_SHARE_PERCENT * totalCents,
    );
    const bestText = best
      ? `the largest market that meets the population threshold is ${marketName(best.code)}, with ${formatPercent(competitiveness.share ?? 0)}`
      : 'no market with sales meets the population threshold';
    issues.push({
      code: 'COMPETITIVENESS_NOT_MET',
      severity: 'WARNING',
      message: `Less than ${COMPETITIVENESS_MIN_SHARE_PERCENT}% of the sales go to a single market with at least ${threshold.toLocaleString('en-US')} inhabitants (${year}): ${bestText}.${
        unknownBig.length > 0
          ? ` The population of ${unknownBig.map(([code]) => marketName(code)).join(', ')} is not known, and its share is at least ${COMPETITIVENESS_MIN_SHARE_PERCENT}%: if it meets the threshold, the condition is met.`
          : ''
      }`,
    });
  }

  return {
    year,
    rows,
    total,
    unattributedRevenue,
    populationThreshold: threshold,
    competitiveness,
    issues,
  };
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

export interface Form901aHeader {
  companyName: string;
  taxFileNumber: string | null;
  address: string | null;
  activityDomain: string | null;
  assessingOffice: string | null;
  /** Date form 908 was filed; `null` = not filed (or not recorded). */
  form908FiledOn: TimelessDateString | null;
  developmentArea: DevelopmentArea | null;
}

/**
 * The 908 filing date of the year's regimes: the first recorded among the active regimes (in the
 * order `taxIncentivesForYear` returns them).
 */
export function form908FiledOnOf(incentives: TaxIncentivesDerivation): TimelessDateString | null {
  return incentives.activeRegimes.find(regime => regime.form908FiledOn)?.form908FiledOn ?? null;
}

/**
 * Issues about header data the form needs and the books do not have: no regime, no development
 * area, no 908 filing date although the regime has an election year, no activity domain, no file
 * number, assessing office or address.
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
    if (!incentives.developmentArea) {
      warn(
        'NO_DEVELOPMENT_AREA',
        `The regime in force in ${year} has no development area: set it on the admin business.`,
      );
    }
    if (!header.form908FiledOn && incentives.activeRegimes.some(r => r.electionYear !== null)) {
      warn(
        'NO_FORM_908_DATE',
        `The regime in force in ${year} has an election year but no form 908 filing date: set it on the admin business, or the form will say 908 was not filed.`,
      );
    }
  }
  if (!header.activityDomain) {
    warn(
      'NO_ACTIVITY_DOMAIN',
      `No activity domain (occupation description) is set in the ${year} form 1214 profile: fill it in there.`,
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

/** The 6111 domestic-revenue lines: 1010 (sales in Israel) and 1030 (other domestic revenue). */
export const FORM_6111_DOMESTIC_REVENUE_CODES = [1010, 1030] as const;

/** A difference up to this many shekels is rounding (each 6111 line is rounded on its own). */
export const FORM_6111_ROUNDING_TOLERANCE = 1;

/**
 * Compares the Israel row with the 6111 domestic revenue (codes 1010 + 1030). Returns a WARNING
 * when they differ by more than the ₪1 of rounding, `null` otherwise.
 */
export function compareIsraelRowTo6111(
  israelRevenue: number,
  form6111DomesticRevenue: number,
): Form901aIssue | null {
  const difference = israelRevenue - form6111DomesticRevenue;
  if (Math.abs(difference) <= FORM_6111_ROUNDING_TOLERANCE) {
    return null;
  }
  return {
    code: 'FORM_6111_DOMESTIC_REVENUE_MISMATCH',
    severity: 'WARNING',
    message: `The Israel row (${formatAmount(israelRevenue)}) differs from the domestic revenue of form 6111 (codes ${FORM_6111_DOMESTIC_REVENUE_CODES.join(' + ')}: ${formatAmount(form6111DomesticRevenue)}) by ${formatAmount(difference)}. Check the IRS codes of the revenue entities and the countries of the customers.`,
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
