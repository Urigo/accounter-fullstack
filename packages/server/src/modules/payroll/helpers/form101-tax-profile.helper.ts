import {
  creditPointsFromForm101,
  SUPPORTED_YEARS,
  type Form101Facts,
} from '@accounter/israeli-payroll';
import type { TaxProfileRow } from '../providers/employee-facts.provider.js';
import { monthsOfYear, pickEffective, toYearMonth } from './month.helper.js';
import { toEngineTaxProfile } from './payroll-calculation.helper.js';
import { degreeFactOf, type EngineTaxProfile } from './payroll-engine.js';

/** What a Form 101 draft is filled from. */
export interface Form101TaxProfile {
  taxProfile: EngineTaxProfile | null;
  /** The tax year of the profile, when it is before the form's. */
  factsFromYear?: number;
}

/**
 * The tax profile for a worker's Form 101 draft of `year`, with only the credits that still run. A
 * year without a profile takes what still holds of the latest earlier one: employees need the draft
 * in January, often before anyone added the new year's profile. The draft says which year the facts
 * are of, and the employee checks them.
 *
 * Only the draft does this. Payroll needs a profile of its own year (`taxProfileInMonth`).
 */
export function taxProfileForForm101(
  versions: readonly TaxProfileRow[],
  year: number,
): Form101TaxProfile {
  const version = pickEffective(versions, toYearMonth(year, 12));
  const stored = toEngineTaxProfile(version);
  if (!version || !stored) {
    return { taxProfile: null };
  }
  const taxProfile = withCreditsOf(year, stored);
  if (version.tax_year >= year) {
    return { taxProfile };
  }
  return {
    taxProfile: {
      ...taxProfile,
      // given for one tax year only
      combatReserveDaysPreviousYear: null,
      coordinationCertificates: [],
      authorityCreditPoints: null,
    },
    factsFromYear: version.tax_year,
  };
}

/**
 * The profile without a degree, a discharge from the army or an immigration that gives no credit
 * points in `year`: they give points for a few years only. A profile of the year itself can hold one
 * that ended, because a new year's profile starts from the facts of the year before.
 */
function withCreditsOf(year: number, profile: EngineTaxProfile): EngineTaxProfile {
  if (year < Math.min(...SUPPORTED_YEARS)) {
    // the calculator has no rules for the year, so nothing says which credit ended
    return profile;
  }
  const givesPoints = (facts: Omit<Form101Facts, 'gender' | 'resident'>) =>
    monthsOfYear(year).some(
      month =>
        creditPointsFromForm101({ gender: 'male', resident: false, ...facts }, month).total > 0,
    );
  const { newImmigrantSince: arrivalDate, dischargedSoldierRelease: dischargeDate } = profile;
  // a length of service that nobody entered does not end the credit
  const serviceMonths = profile.militaryServiceMonths ?? 24;
  return {
    ...profile,
    degrees: profile.degrees.filter(degree => givesPoints({ degrees: [degreeFactOf(degree)] })),
    newImmigrantSince:
      arrivalDate && givesPoints({ newImmigrant: { arrivalDate } }) ? arrivalDate : null,
    dischargedSoldierRelease:
      dischargeDate && givesPoints({ dischargedSoldier: { dischargeDate, serviceMonths } })
        ? dischargeDate
        : null,
  };
}
