import type { DevelopmentArea, TaxIncentiveRegimeType } from '../types.js';

/**
 * Statutory corporate tax rates of the Law for the Encouragement of Capital Investments, 1959
 * (חוק עידוד השקעות הון), by regime, development area and tax year.
 *
 * TO CONFIRM WITH THE ACCOUNTANT: every rate and year boundary below was entered from the law's
 * public summaries, not from the statute text, and has not been checked by the accountant. The
 * rates feed a consistency check against `corporate_tax_variables` (a mismatch raises a warning,
 * it never changes a computation), so a wrong entry here yields a misleading warning, not a wrong
 * tax figure. Fix the constants, not the callers.
 *
 * A distributed enterprise (`DISTRIBUTED` development area) is under the area A and the other-area
 * rates both: see `statutoryTaxRatesOf`.
 *
 * Unit: percent (16 means 16%), the same unit `corporate_tax_variables.tax_rate` is stored in.
 *
 * Sources (to be re-verified):
 * - Preferred enterprise (מפעל מועדף), s.51B of the Law (2011 amendment, Amendment 68): 15% for
 *   2011-2012 and 12.5% for 2013 (development area A: 10% and 7%); 16% from 2014 (area A: 9% for
 *   2014-2016 and 7.5% from 2017). The earlier years were added later and are the least checked.
 * - Special preferred enterprise (מפעל מועדף מיוחד), s.51B1: 8%, in development area A 5%, from
 *   2011 (entered as part of Amendment 68; some summaries date it to the 2017 amendment, so the
 *   start year in particular is to confirm).
 * - Preferred technology enterprise (מפעל טכנולוגי מועדף), s.51VG (2017 amendment): 12%, in
 *   development area A 7.5%, from 2017.
 * - Special preferred technology enterprise (מפעל טכנולוגי מועדף מיוחד), s.51VG1 (2017
 *   amendment): 6% from 2017 (no separate area A rate).
 * - Approved and benefited enterprise (מפעל מאושר / מוטב), the legacy regimes: the rate depends
 *   on the approval track, the benefit period and the foreign ownership share, so there is no
 *   single statutory rate: `null`.
 */
export interface StatutoryRateRule {
  /** First tax year (inclusive) the rate applies. */
  fromYear: number;
  /** Last tax year (inclusive); absent = no end. */
  toYear?: number;
  /** Percent. */
  rate: number;
}

interface RegimeRates {
  /** Rate outside development area A (also used when the area is not set). */
  other: readonly StatutoryRateRule[];
  /** Rate in development area A. */
  areaA: readonly StatutoryRateRule[];
}

const NO_RATE: RegimeRates = { other: [], areaA: [] };

export const STATUTORY_TAX_RATES: Readonly<Record<TaxIncentiveRegimeType, RegimeRates>> = {
  APPROVED_ENTERPRISE: NO_RATE,
  BENEFITED_ENTERPRISE: NO_RATE,
  PREFERRED_ENTERPRISE: {
    other: [
      { fromYear: 2011, toYear: 2012, rate: 15 },
      { fromYear: 2013, toYear: 2013, rate: 12.5 },
      { fromYear: 2014, rate: 16 },
    ],
    areaA: [
      { fromYear: 2011, toYear: 2012, rate: 10 },
      { fromYear: 2013, toYear: 2013, rate: 7 },
      { fromYear: 2014, toYear: 2016, rate: 9 },
      { fromYear: 2017, rate: 7.5 },
    ],
  },
  SPECIAL_PREFERRED_ENTERPRISE: {
    other: [{ fromYear: 2011, rate: 8 }],
    areaA: [{ fromYear: 2011, rate: 5 }],
  },
  PREFERRED_TECHNOLOGY_ENTERPRISE: {
    other: [{ fromYear: 2017, rate: 12 }],
    areaA: [{ fromYear: 2017, rate: 7.5 }],
  },
  SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE: {
    other: [{ fromYear: 2017, rate: 6 }],
    areaA: [{ fromYear: 2017, rate: 6 }],
  },
};

function rateIn(rules: readonly StatutoryRateRule[], year: number): number | null {
  const rule = rules.find(r => year >= r.fromYear && (r.toYear === undefined || year <= r.toYear));
  return rule?.rate ?? null;
}

/**
 * Every statutory rate (percent) a regime can have for a tax year and development area, ascending
 * and without repeats; empty when the regime has no single rate (legacy regimes) or the table has
 * no rate for that year.
 *
 * - `AREA_A`: the area A rate. `OTHER`, or no area set: the other-area rate (a missing development
 *   area is treated as "outside area A").
 * - `DISTRIBUTED` (מפעל מבוזר, sites in both): both the area A rate and the other-area rate. Which
 *   of the two applies to a given amount depends on how the income is split between the areas
 *   (`area_a_share`), which is the caller's business. When only one of the two has a rate in the
 *   year, that one is returned.
 */
export function statutoryTaxRatesOf(
  regime: TaxIncentiveRegimeType,
  developmentArea: DevelopmentArea | null,
  year: number,
): number[] {
  const rates = STATUTORY_TAX_RATES[regime];
  const candidates =
    developmentArea === 'DISTRIBUTED'
      ? [rateIn(rates.areaA, year), rateIn(rates.other, year)]
      : [rateIn(developmentArea === 'AREA_A' ? rates.areaA : rates.other, year)];
  const found = candidates.filter((rate): rate is number => rate !== null);
  return [...new Set(found)].sort((a, b) => a - b);
}

/**
 * The statutory rate (percent) of a regime for a tax year and development area, or `null` when the
 * regime has no single rate (legacy regimes) or the table has no rate for that year. A missing
 * development area is treated as "outside area A".
 *
 * A `DISTRIBUTED` enterprise has two rates, so this returns the lowest of them, the same
 * "lowest" semantics as `TaxIncentivesDerivation.statutoryTaxRate`; use `statutoryTaxRatesOf` for
 * both.
 */
export function statutoryTaxRateOf(
  regime: TaxIncentiveRegimeType,
  developmentArea: DevelopmentArea | null,
  year: number,
): number | null {
  return statutoryTaxRatesOf(regime, developmentArea, year)[0] ?? null;
}
