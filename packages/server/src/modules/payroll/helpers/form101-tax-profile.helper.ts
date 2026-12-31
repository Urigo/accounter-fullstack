import { creditPointsFromForm101, type Form101Facts } from '@accounter/israeli-payroll';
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
 * The tax profile for a worker's Form 101 draft of `year`. A year without a profile takes what still
 * holds of the latest earlier one: employees need the draft in January, often before anyone added
 * the new year's profile. The draft says which year the facts are of, and the employee checks them.
 *
 * Only the draft does this. Payroll needs a profile of its own year (`taxProfileInMonth`).
 */
export function taxProfileForForm101(
  versions: readonly TaxProfileRow[],
  year: number,
): Form101TaxProfile {
  const version = pickEffective(versions, toYearMonth(year, 12));
  const taxProfile = toEngineTaxProfile(version);
  return version && taxProfile && version.tax_year < year
    ? { taxProfile: carriedOverTo(year, taxProfile), factsFromYear: version.tax_year }
    : { taxProfile };
}

/**
 * The facts of an earlier year's profile that hold in `year` too. What is given for one year stays
 * behind: reserve days, tax coordination certificates and credit points the Tax Authority set. So
 * does a credit that has run out by then: a degree, a discharge from the army or immigration gives
 * credit points for a few years only.
 */
function carriedOverTo(year: number, profile: EngineTaxProfile): EngineTaxProfile {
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
    combatReserveDaysPreviousYear: null,
    coordinationCertificates: [],
    authorityCreditPoints: null,
    degrees: profile.degrees.filter(degree => givesPoints({ degrees: [degreeFactOf(degree)] })),
    newImmigrantSince:
      arrivalDate && givesPoints({ newImmigrant: { arrivalDate } }) ? arrivalDate : null,
    // gives no credit points, and the official form no longer asks about it
    returningResidentSince: null,
    dischargedSoldierRelease:
      dischargeDate && givesPoints({ dischargedSoldier: { dischargeDate, serviceMonths } })
        ? dischargeDate
        : null,
  };
}
