import { describe, expect, it } from 'vitest';
import {
  annualCreditPoints,
  calculateMonths,
  catchUpCreditPoints,
  combatReservistPoints,
  creditPointsFromForm101,
  degreePoints,
  dischargedSoldierPoints,
  newImmigrantPoints,
  type Form101Facts,
} from '../src/index.js';
import { man, months } from './helpers.js';

const points = (facts: Form101Facts, month: string) => creditPointsFromForm101(facts, month).total;
const father = (birthYear: number, extra: Partial<Form101Facts> = {}): Form101Facts => ({
  gender: 'male',
  children: [{ birthYear }],
  ...extra,
});
const mother = (birthYear: number, extra: Partial<Form101Facts> = {}): Form101Facts => ({
  gender: 'female',
  children: [{ birthYear }],
  ...extra,
});

describe('base points (sections 34, 36, 36א)', () => {
  it('resident man 2.25, resident woman 2.75 (2022 booklet examples)', () => {
    expect(points({ gender: 'male' }, '2022-05')).toBe(2.25);
    expect(points({ gender: 'female' }, '2022-05')).toBe(2.75);
    expect(points({ gender: 'male', resident: false }, '2022-05')).toBe(0);
  });
});

describe('parent tables', () => {
  it('father: birth year 1.5 then 2.5 until 2023; from 2024 2.5 / 4.5 / 4.5 / 3.5 / 2.5', () => {
    // 2022 booklet: a father with a child in the birth year = 3.75; with a child aged 1-5 = 4.75
    expect(points(father(2021), '2021-06')).toBe(3.75);
    expect(points(father(2021), '2022-06')).toBe(4.75);
    expect(points(father(2021), '2023-06')).toBe(4.75);
    expect(points(father(2021), '2024-06')).toBe(5.75);
    expect(points(father(2021), '2025-06')).toBe(4.75);
    expect(points(father(2024), '2024-06')).toBe(4.75);
    expect(points(father(2024), '2025-06')).toBe(6.75);
    expect(points(father(2024), '2026-06')).toBe(6.75);
  });

  it('father: ages 6-12 get 1 point in 2022-2023, ages 6-17 from 2024; nothing at 18', () => {
    expect(points(father(2014), '2021-06')).toBe(2.25);
    expect(points(father(2014), '2022-06')).toBe(3.25);
    expect(points(father(2008), '2023-06')).toBe(2.25); // age 15
    expect(points(father(2008), '2024-06')).toBe(3.25); // age 16
    expect(points(father(2006), '2024-06')).toBe(2.25); // age 18
  });

  it('mother: 6-12 is 1 point in 2021, 2 in 2022-2023; 6-17 is 2 from 2024; 0.5 at 18', () => {
    expect(points(mother(2014), '2021-06')).toBe(3.75);
    expect(points(mother(2014), '2022-06')).toBe(4.75);
    expect(points(mother(2010), '2023-06')).toBe(3.75); // age 13
    expect(points(mother(2010), '2024-06')).toBe(4.75);
    expect(points(mother(2006), '2024-06')).toBe(3.25);
    expect(points(mother(2005), '2024-06')).toBe(2.75); // age 19
    expect(points(mother(2024), '2024-06')).toBe(5.25);
    expect(points(mother(2023), '2025-06')).toBe(7.25);
  });

  it('several children add up', () => {
    const facts: Form101Facts = {
      gender: 'female',
      children: [{ birthYear: 2025 }, { birthYear: 2022 }, { birthYear: 2015 }],
    };
    // 2026: ages 1 (4.5), 4 (2.5), 11 (2)
    expect(points(facts, '2026-01')).toBe(2.75 + 4.5 + 2.5 + 2);
  });

  it('a mother may move one birth-year point to the next year', () => {
    const facts: Form101Facts = {
      gender: 'female',
      children: [{ birthYear: 2024, deferBirthYearPoint: true }],
    };
    expect(points(facts, '2024-06')).toBe(4.25);
    expect(points(facts, '2025-06')).toBe(8.25);
  });

  it('a child with a disability adds 2 points', () => {
    expect(
      points(father(2021, { children: [{ birthYear: 2021, disabled: true }] }), '2023-06'),
    ).toBe(6.75);
    const lines = creditPointsFromForm101(
      father(2021, { children: [{ birthYear: 2021, disabled: true }] }),
      '2023-06',
    ).lines;
    expect(lines.find(l => l.code === 'DISABLED_CHILD')?.points).toBe(2);
  });
});

describe('single parents (section 40(ב))', () => {
  it('a custodial single father uses the mother table plus 1', () => {
    expect(points(father(2020, { singleParent: true }), '2026-06')).toBe(2.25 + 2 + 1);
  });

  it('a sole parent gets both tables plus 1', () => {
    expect(points(father(2020, { soleParent: true }), '2026-06')).toBe(2.25 + 2 + 1 + 1);
  });

  it('a father whose child lives with the mother uses the father table; maintenance adds up to 1', () => {
    const facts: Form101Facts = {
      gender: 'male',
      children: [{ birthYear: 2025, livesWithEmployee: false }],
    };
    expect(points(facts, '2026-06')).toBe(6.75);
    expect(points({ ...facts, childMaintenanceShare: 1 }, '2026-06')).toBe(7.75);
    expect(points({ ...facts, childMaintenanceShare: 0.5 }, '2026-06')).toBe(7.25);
  });

  it('a single or sole parent gets the extra point only for a child who lives with them', () => {
    const away: Form101Facts = {
      gender: 'male',
      singleParent: true,
      children: [{ birthYear: 2020, livesWithEmployee: false }],
    };
    expect(points(away, '2026-06')).toBe(2.25 + 1);
    expect(points({ ...away, childMaintenanceShare: 1 }, '2026-06')).toBe(2.25 + 1 + 1);
  });

  it('maintenance needs a child who lives elsewhere, and does not add to the single-parent point', () => {
    const home: Form101Facts = {
      gender: 'male',
      childMaintenanceShare: 1,
      children: [{ birthYear: 2020 }],
    };
    expect(points(home, '2026-06')).toBe(2.25 + 1);
    expect(
      points(
        {
          ...home,
          singleParent: true,
          children: [{ birthYear: 2020 }, { birthYear: 2018, livesWithEmployee: false }],
        },
        '2026-06',
      ),
    ).toBe(2.25 + 2 + 1 + 1);
    // a child who has grown up gives no maintenance point
    expect(
      points({ ...home, children: [{ birthYear: 2007, livesWithEmployee: false }] }, '2026-06'),
    ).toBe(2.25);
  });

  it('remarried and paying alimony: 1 point', () => {
    expect(points({ gender: 'male', paysAlimonyRemarried: true }, '2026-06')).toBe(3.25);
  });
});

describe('degrees (section 40ג)', () => {
  it("bachelor's completed from 2023: 1 point a year for the study years, at most 3, from the next year", () => {
    const d = { kind: 'bachelor' as const, completedYear: 2023, studyYears: 3 };
    expect([2023, 2024, 2025, 2026, 2027].map(y => degreePoints(d, y))).toEqual([0, 1, 1, 1, 0]);
    expect(degreePoints({ ...d, studyYears: 4 }, 2027)).toBe(0);
    expect(degreePoints({ ...d, studyYears: 2 }, 2026)).toBe(0);
  });

  it("master's from 2023: 0.5 for at most 2 years; medicine 1 for 3 years then 0.5 for 2", () => {
    expect(
      [2025, 2026, 2027].map(y => degreePoints({ kind: 'master', completedYear: 2024 }, y)),
    ).toEqual([0.5, 0.5, 0]);
    expect(
      [2024, 2026, 2027, 2028, 2029].map(y =>
        degreePoints({ kind: 'medicine', completedYear: 2023 }, y),
      ),
    ).toEqual([1, 1, 0.5, 0.5, 0]);
  });

  it('completed 2014-2022: one year only, the next year or the one after by choice', () => {
    expect(degreePoints({ kind: 'bachelor', completedYear: 2021 }, 2022)).toBe(1);
    expect(degreePoints({ kind: 'bachelor', completedYear: 2021 }, 2023)).toBe(0);
    expect(degreePoints({ kind: 'bachelor', completedYear: 2021, chosenYear: 2023 }, 2023)).toBe(1);
    expect(degreePoints({ kind: 'master', completedYear: 2020, chosenYear: 2022 }, 2022)).toBe(0.5);
  });
});

describe('discharged soldiers (section 39א) and new immigrants (section 35)', () => {
  it('2 points for 36 months after the discharge month after a full service, 1 after a shorter one', () => {
    const full: Form101Facts = {
      gender: 'male',
      dischargedSoldier: { dischargeDate: '2024-08-15', serviceMonths: 32 },
    };
    expect(dischargedSoldierPoints(full, '2024-08')).toBe(0);
    expect(dischargedSoldierPoints(full, '2024-09')).toBe(2);
    expect(dischargedSoldierPoints(full, '2027-08')).toBe(2);
    expect(dischargedSoldierPoints(full, '2027-09')).toBe(0);
    expect(
      dischargedSoldierPoints(
        { gender: 'female', dischargedSoldier: { dischargeDate: '2024-08-15', serviceMonths: 22 } },
        '2025-01',
      ),
    ).toBe(2);
    expect(
      dischargedSoldierPoints(
        { gender: 'male', dischargedSoldier: { dischargeDate: '2024-08-15', serviceMonths: 22 } },
        '2025-01',
      ),
    ).toBe(1);
    expect(
      dischargedSoldierPoints(
        { gender: 'male', dischargedSoldier: { dischargeDate: '2024-08-15', serviceMonths: 10 } },
        '2025-01',
      ),
    ).toBe(0);
  });

  it('arrived before 2022: 3 points for 18 months, 2 for 12, 1 for 12', () => {
    const f: Form101Facts = { gender: 'male', newImmigrant: { arrivalDate: '2021-03-10' } };
    expect(
      ['2021-03', '2022-08', '2022-09', '2023-08', '2023-09', '2024-08', '2024-09'].map(m =>
        newImmigrantPoints(f, m),
      ),
    ).toEqual([3, 3, 2, 2, 1, 1, 0]);
  });

  it('arrived from 2022 (amendment 262): 1 for 12 months, 3 for 18, 2 for 12, 1 for 12', () => {
    const f: Form101Facts = { gender: 'female', newImmigrant: { arrivalDate: '2024-01-05' } };
    expect(
      [
        '2023-12',
        '2024-01',
        '2024-12',
        '2025-01',
        '2026-06',
        '2026-07',
        '2027-06',
        '2027-07',
        '2028-06',
        '2028-07',
      ].map(m => newImmigrantPoints(f, m)),
    ).toEqual([0, 1, 1, 3, 3, 2, 2, 1, 1, 0]);
    expect(points(f, '2025-01')).toBe(5.75);
  });

  it('combat reservists in 2026-2027: from 30 days, and a quarter point for every 5 days after 50', () => {
    const days = [0, 29, 30, 39, 40, 49, 50, 54, 55, 59, 60, 109, 110, 300];
    const expected = [0, 0, 0.5, 0.5, 0.75, 0.75, 1, 1, 1.25, 1.25, 1.5, 3.75, 4, 4];
    expect(days.map(d => combatReservistPoints(d, 2026))).toEqual(expected);
    expect(days.map(d => combatReservistPoints(d, 2027))).toEqual(expected);
    expect(combatReservistPoints(110, 2025)).toBe(0);
  });

  it('combat reservists from 2028: from 20 days, up to 4 points', () => {
    expect([19, 20, 24, 25, 30, 84, 85, 200].map(d => combatReservistPoints(d, 2028))).toEqual([
      0, 0.75, 0.75, 1, 1.25, 3.75, 4, 4,
    ]);
  });

  it('the days of the previous year give the month its reservist points', () => {
    const facts: Form101Facts = { gender: 'male', combatReserveDaysPreviousYear: 62 };
    expect(points(facts, '2025-06')).toBe(2.25);
    expect(points(facts, '2026-06')).toBe(2.25 + 1.5);
    expect(points({ ...facts, reservistPoints: 1 }, '2026-06')).toBe(3.25);
  });

  it('combat reservist points count from 2026 only', () => {
    expect(points({ gender: 'male', reservistPoints: 1 }, '2025-06')).toBe(2.25);
    expect(points({ gender: 'male', reservistPoints: 1 }, '2026-06')).toBe(3.25);
  });
});

describe('catch-up (late claims)', () => {
  it('applies in one month what makes the year total equal the entitlement', () => {
    // entitlement 6.75 a month from January, 4.75 applied January-June: July gets 18.75
    expect(
      catchUpCreditPoints({ month: '2023-07', entitlement: 6.75, appliedBefore: 6 * 4.75 }),
    ).toEqual({
      points: 18.75,
      entitledToDate: 47.25,
    });
    // a mid-year joiner counts from the start month only
    expect(
      catchUpCreditPoints({
        month: '2023-09',
        startDate: '2023-07-01',
        entitlement: 3,
        appliedBefore: 4.5,
      }).points,
    ).toBe(4.5);
  });

  it('in payslips: a disabled-child claim filed in July, then the year equals the entitlement', () => {
    const before: Form101Facts = { gender: 'male', children: [{ birthYear: 2021 }] };
    const after: Form101Facts = { gender: 'male', children: [{ birthYear: 2021, disabled: true }] };
    const slips = calculateMonths(
      months(2023).map(m => ({
        employee: man,
        month: m,
        payItems: [{ code: 'BASE_SALARY', amount: 15000 }],
        form101: m < '2023-07' ? before : after,
      })),
    );
    expect(slips.slice(0, 6).every(s => s.creditPoints.points === 4.75)).toBe(true);
    expect(slips[6]!.creditPoints.points).toBe(18.75);
    expect(slips[6]!.warnings.map(w => w.code)).toContain('CREDIT_POINTS_CATCH_UP');
    expect(slips[7]!.creditPoints.points).toBe(6.75);
    expect(slips[11]!.ytd.creditPointsApplied).toBe(81);
    expect(annualCreditPoints(after, 2023)).toBe(81);
  });

  it('2024: payroll on the old table until Amendment 271, then a catch-up', () => {
    const facts: Form101Facts = { gender: 'male', children: [{ birthYear: 2021, disabled: true }] };
    const slips = calculateMonths(
      months(2024, 1, 4).map(m => ({
        employee: man,
        month: m,
        payItems: [{ code: 'BASE_SALARY', amount: 15000 }],
        ...(m < '2024-04' ? { creditPoints: 6.75 } : { form101: facts }),
      })),
    );
    // entitlement 2.25 + 3.5 + 2 = 7.75 a month: April = 4 × 7.75 − 3 × 6.75
    expect(slips[3]!.creditPoints.points).toBe(10.75);
  });

  it('never applies negative points; it warns instead', () => {
    const slips = calculateMonths([
      {
        employee: man,
        month: '2025-01',
        payItems: [{ code: 'BASE_SALARY', amount: 10000 }],
        creditPoints: 10,
      },
      {
        employee: man,
        month: '2025-02',
        payItems: [{ code: 'BASE_SALARY', amount: 10000 }],
        form101: { gender: 'male' },
      },
    ]);
    expect(slips[1]!.creditPoints.points).toBe(0);
    expect(slips[1]!.warnings.map(w => w.code)).toContain('CREDIT_POINTS_OVERAPPLIED');
  });

  it('without catch-up the month entitlement is used as is', () => {
    const slip = calculateMonths([
      {
        employee: man,
        month: '2025-05',
        payItems: [{ code: 'BASE_SALARY', amount: 10000 }],
        form101: { gender: 'male' },
        options: { creditPointsCatchUp: false },
      },
    ])[0]!;
    expect(slip.creditPoints.points).toBe(2.25);
    expect(slip.creditPoints.value).toBe(544.5);
  });
});
