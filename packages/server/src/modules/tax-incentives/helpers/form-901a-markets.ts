/**
 * Markets, populations and thresholds of form 901א (annual notice of an industrial preferred
 * enterprise, s.18A of the Law for the Encouragement of Capital Investments, 1959).
 *
 * Everything here is a constant or a one-line rule that is expected to change: the market
 * definition after the accountant is consulted, the populations when the ITA publishes its own
 * list. Keeping them apart from the bucketing logic (`form-901a.helper.ts`) means such a change
 * touches this file only.
 */

import { countryCodeToAlpha2 } from '../../../shared/helpers/country-codes.js';

/** The country code (ISO 3166-1 alpha-3, as in `businesses.country`) of the Israel row. */
export const ISRAEL_COUNTRY_CODE = 'ISR';

/**
 * The market a sale belongs to, given the customer's country code.
 *
 * Today a market is the customer's country, so this is the identity. It is the single place that
 * decides what a market is: treating the EU as one market, for example, only changes this
 * function (and the populations below). The result is the code the row is reported under; the
 * Israel row is the market `ISRAEL_COUNTRY_CODE`.
 */
export function marketOf(countryCode: string): string {
  return countryCode;
}

const HEBREW_REGION_NAMES = new Intl.DisplayNames(['he'], { type: 'region' });

/**
 * The name of a market as the Hebrew form prints it (for example "ארצות הברית", "הולנד").
 *
 * The Hebrew display name of the market's country comes from `Intl`. Without an alpha-2 code (a
 * market that is not a country, such as a future "EU"), without a display name, or when `Intl`
 * answers with the code it was given (its way of saying that it does not know it), the fallback
 * name is used, without the trailing " (the)" of the `CountryCode` enum keys the countries table
 * is seeded from ("Netherlands (the)").
 */
export function hebrewMarketName(marketCode: string, fallbackName: string): string {
  const alpha2 = countryCodeToAlpha2(marketCode);
  if (alpha2) {
    try {
      const displayName = HEBREW_REGION_NAMES.of(alpha2);
      if (displayName && displayName !== alpha2) {
        return displayName;
      }
    } catch {
      // not a well-formed region code: use the fallback
    }
  }
  return fallbackName.replace(/ \(the\)$/, '');
}

/**
 * A market of its own row has a share of total sales that is strictly greater than this many
 * percent ("עולה על 5%" on the form): a market at exactly 5% goes to "other markets".
 */
export const INDIVIDUAL_MARKET_SHARE_PERCENT = 5;

/**
 * The form has four lines for individual markets (rows 2-5). Any more are still returned, with an
 * issue, so the accountant can attach a continuation sheet.
 */
export const FORM_INDIVIDUAL_MARKET_LINES = 4;

/**
 * A competitive enterprise (מפעל תחרותי, s.18A(c)(1)) meets ANY ONE of: (a) a biotech or nano
 * sector approval (not computable here); (b) the income from sales to any single market, Israel
 * included, is at most this many percent of the sales income; (c) at least
 * `COMPETITIVENESS_MIN_SHARE_PERCENT` of the sales go to a single market whose population meets
 * the year's threshold.
 */
export const SINGLE_MARKET_MAX_SHARE_PERCENT = 75;

/** Condition (c) of s.18A(c)(1): at least this many percent of the sales go to one large market. */
export const COMPETITIVENESS_MIN_SHARE_PERCENT = 25;

/** First tax year of the preferred enterprise regime (the 2011 amendment), and of the form. */
export const FIRST_FORM_901A_YEAR = 2011;

export const THRESHOLD_2011 = 12_000_000;
export const THRESHOLD_BASE_YEAR = 2012;
export const THRESHOLD_BASE_POPULATION = 14_000_000;
export const THRESHOLD_ANNUAL_INDEXATION = 0.014;

/**
 * The population (inhabitants) a market needs for the tax year, per s.18A(c)(1)(c): 12M for 2011,
 * 14M for 2012, and from 2013 "14M updated by 1.4% a year".
 *
 * The indexing is read as COMPOUND growth from 2012: `14,000,000 * 1.014^(year - 2012)`, rounded
 * to a whole number of inhabitants. A linear reading (`14M * (1 + 0.014 * (year - 2012))`) gives
 * slightly lower figures (about 0.3M lower by 2030), which matters for markets near the threshold:
 * the Netherlands (17.9M) crosses the compound threshold around 2030. VERIFY against the figure the ITA publishes for each year: the form
 * does not say which year the first 1.4% step applies to (2013 is read here as one step on 2012),
 * so the base year is ambiguous. Change `THRESHOLD_BASE_YEAR` / the rate here only.
 *
 * @throws RangeError for a year before 2011, when the regime did not exist.
 */
export function populationThreshold(year: number): number {
  if (!Number.isInteger(year) || year < FIRST_FORM_901A_YEAR) {
    throw new RangeError(
      `Form 901a has no market population threshold for ${year}: it starts in ${FIRST_FORM_901A_YEAR}`,
    );
  }
  if (year === FIRST_FORM_901A_YEAR) {
    return THRESHOLD_2011;
  }
  if (year <= THRESHOLD_BASE_YEAR) {
    return THRESHOLD_BASE_POPULATION;
  }
  return Math.round(
    THRESHOLD_BASE_POPULATION * (1 + THRESHOLD_ANNUAL_INDEXATION) ** (year - THRESHOLD_BASE_YEAR),
  );
}

/** A country's population and the year of the estimate. */
export interface MarketPopulation {
  /** Inhabitants. */
  population: number;
  /** The year the figure estimates. */
  sourceYear: number;
}

/** Year of the figures in `MARKET_POPULATIONS`. */
export const POPULATION_SOURCE_YEAR = 2023;

function millions(value: number): MarketPopulation {
  return { population: Math.round(value * 1_000_000), sourceYear: POPULATION_SOURCE_YEAR };
}

/**
 * A small curated map of country populations (ISO 3166-1 alpha-3), for the markets likely to
 * appear. The figures are rounded mid-2023 estimates (UN World Population Prospects 2024
 * revision) and are applied to every tax year: they are meant to tell a large market from a small
 * one, not to settle a market that sits near the threshold (e.g. the Netherlands, Romania or
 * Chile). A country missing here has an unknown population: the report says so and the box is
 * ticked by hand. To be replaced by the ITA's own list if it publishes one.
 */
export const MARKET_POPULATIONS: Readonly<Record<string, MarketPopulation>> = {
  ISR: millions(9.8),
  USA: millions(335),
  GBR: millions(68.3),
  DEU: millions(84.5),
  FRA: millions(66.4),
  NLD: millions(17.9),
  CAN: millions(40.1),
  AUS: millions(26.6),
  JPN: millions(124.5),
  CHN: millions(1410.7),
  IND: millions(1428.6),
  KOR: millions(51.7),
  ITA: millions(58.9),
  ESP: millions(48.1),
  SWE: millions(10.5),
  CHE: millions(8.8),
  IRL: millions(5.3),
  BEL: millions(11.7),
  POL: millions(36.7),
  BRA: millions(216.4),
  MEX: millions(128.5),
  SGP: millions(6.0),
  AUT: millions(9.1),
  DNK: millions(5.9),
  NOR: millions(5.5),
  FIN: millions(5.6),
  PRT: millions(10.4),
  CZE: millions(10.9),
  HUN: millions(9.6),
  GRC: millions(10.4),
  ROU: millions(19.1),
  BGR: millions(6.8),
  UKR: millions(37.0),
  TUR: millions(85.8),
  RUS: millions(144.4),
  ZAF: millions(60.4),
  ARG: millions(45.8),
  CHL: millions(19.6),
  COL: millions(52.1),
  IDN: millions(277.5),
  THA: millions(71.8),
  VNM: millions(98.9),
  PHL: millions(117.3),
  MYS: millions(34.3),
  HKG: millions(7.5),
  TWN: millions(23.4),
  ARE: millions(9.5),
  SAU: millions(36.9),
  EGY: millions(112.7),
  NGA: millions(223.8),
  NZL: millions(5.2),
  // Small and offshore jurisdictions a software company often invoices (foundations, holding
  // companies, funds). They are all far below any threshold, so a figure to the thousand is
  // plenty: what matters is that their market is ticked as small instead of left unknown.
  CYM: millions(0.072),
  VGB: millions(0.039),
  BMU: millions(0.064),
  JEY: millions(0.103),
  GGY: millions(0.064),
  IMN: millions(0.084),
  GIB: millions(0.033),
  LIE: millions(0.04),
  MCO: millions(0.036),
  MLT: millions(0.535),
  CYP: millions(1.26),
  LUX: millions(0.654),
  PAN: millions(4.468),
  SYC: millions(0.127),
};

/** The population of a market (its code from `marketOf`), or `null` when it is not known. */
export function populationOf(marketCode: string): MarketPopulation | null {
  return MARKET_POPULATIONS[marketCode] ?? null;
}
