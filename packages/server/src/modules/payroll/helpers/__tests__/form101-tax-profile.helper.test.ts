import { describe, expect, it } from 'vitest';
import type { TaxProfileRow } from '../../providers/employee-facts.provider.js';
import { taxProfileForForm101 } from '../form101-tax-profile.helper.js';
import { taxProfileInMonth } from '../payroll-calculation.helper.js';

/** A stored tax profile of `year`, in force from its January. */
const profileOf = (year: number, facts: Partial<TaxProfileRow> = {}) =>
  ({
    tax_year: year,
    effective_from: `${year}-01`,
    children: [],
    degrees: [],
    coordination_certificates: [],
    main_employer: true,
    has_other_income: false,
    ...facts,
  }) as TaxProfileRow;

/** What is given for one tax year only. */
const oneYearFacts: Partial<TaxProfileRow> = {
  combat_reserve_days_previous_year: 40,
  authority_credit_points: '3.5',
  coordination_certificates: [{ validFrom: '2026-02-01', validTo: '2027-01-31', taxRate: 20 }],
};

describe('taxProfileForForm101', () => {
  it('takes the latest version of the year itself, as it was given', () => {
    const versions = [
      profileOf(2026, { effective_from: '2026-06', marital_status: 'MARRIED', ...oneYearFacts }),
      profileOf(2026, { marital_status: 'SINGLE' }),
      profileOf(2025),
    ];
    const { taxProfile, ...rest } = taxProfileForForm101(versions, 2026);
    expect(taxProfile).toMatchObject({
      maritalStatus: 'MARRIED',
      combatReserveDaysPreviousYear: 40,
      authorityCreditPoints: 3.5,
      coordinationCertificates: [{ validFrom: '2026-02-01' }],
    });
    expect(rest).toEqual({});
  });

  it('takes the latest earlier year when the year has none, and says which', () => {
    const children = [{ birthDate: '2020-05-01', inCustody: true }];
    const versions = [
      profileOf(2028, { marital_status: 'WIDOWED' }),
      profileOf(2026, {
        effective_from: '2026-06',
        marital_status: 'DIVORCED',
        single_parent: true,
        disabled: true,
        eligible_town: 'ישוב לדוגמה',
        has_other_income: true,
        other_income_kind: 'PENSION',
        main_employer: false,
        children,
      }),
      profileOf(2026, { marital_status: 'MARRIED' }),
      profileOf(2025, { marital_status: 'SINGLE' }),
    ];
    const { taxProfile, factsFromYear } = taxProfileForForm101(versions, 2027);
    expect(factsFromYear).toBe(2026);
    expect(taxProfile).toMatchObject({
      maritalStatus: 'DIVORCED',
      singleParent: true,
      disabled: true,
      eligibleTown: 'ישוב לדוגמה',
      hasOtherIncome: true,
      otherIncomeKind: 'PENSION',
      mainEmployer: false,
      children,
    });

    // only the draft goes back a year: payroll still has no profile for 2027
    expect(taxProfileInMonth(versions, '2027-01')).toBeNull();
  });

  it('knows nothing without a profile of the year or an earlier one', () => {
    expect(taxProfileForForm101([], 2027)).toEqual({ taxProfile: null });
    expect(taxProfileForForm101([profileOf(2028)], 2027)).toEqual({ taxProfile: null });
  });

  it('leaves behind what was given for the earlier year only', () => {
    const { taxProfile } = taxProfileForForm101([profileOf(2026, oneYearFacts)], 2027);
    expect(taxProfile).toMatchObject({
      combatReserveDaysPreviousYear: null,
      authorityCreditPoints: null,
      coordinationCertificates: [],
    });
  });

  it('carries a degree, a discharge and immigration while they still give credit points', () => {
    const carried = (facts: Partial<TaxProfileRow>) =>
      taxProfileForForm101([profileOf(2026, facts)], 2027).taxProfile;
    const degrees = (...completed: [kind: string, completedOn: string][]) =>
      carried({ degrees: completed.map(([kind, completedOn]) => ({ kind, completedOn })) })?.degrees;

    // a first degree gives points for three years, a second for two, a certificate for one
    expect(
      degrees(
        ['BACHELOR', '2023-07-01'],
        ['BACHELOR', '2024-07-01'],
        ['MASTER', '2024-07-01'],
        ['MASTER', '2025-07-01'],
        ['PROFESSIONAL_CERTIFICATE', '2025-07-01'],
        ['PROFESSIONAL_CERTIFICATE', '2026-07-01'],
      ),
    ).toEqual([
      { kind: 'BACHELOR', completedOn: '2024-07-01' },
      { kind: 'MASTER', completedOn: '2025-07-01' },
      { kind: 'PROFESSIONAL_CERTIFICATE', completedOn: '2026-07-01' },
    ]);

    // 36 months after the month of discharge
    const discharged = (date: string, months: number | null = 32) =>
      carried({ discharged_soldier_release: date, military_service_months: months } as never)
        ?.dischargedSoldierRelease;
    expect(discharged('2023-12-31')).toBeNull();
    expect(discharged('2024-01-01')).toBe('2024-01-01');
    expect(discharged('2024-01-01', null)).toBe('2024-01-01');

    // 54 months from the month of arrival
    const immigrated = (date: string) =>
      carried({ new_immigrant_since: date } as never)?.newImmigrantSince;
    expect(immigrated('2022-07-31')).toBeNull();
    expect(immigrated('2022-08-01')).toBe('2022-08-01');

    // a returning resident gets no points, and the form no longer asks
    expect(carried({ returning_resident_since: '2026-03-01' } as never)).toMatchObject({
      returningResidentSince: null,
    });
  });
});
