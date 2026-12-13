import type { SourceKey } from './sources.js';
import type { ChildPointsByAge, CreditPointRules, MinimumWagePeriod, TaxBracket } from './types.js';

/** Monthly brackets at 10 / 14 / 20 / 31 / 35 / 47 percent, given the tops of the first five. */
export function brackets(
  t10: number,
  t14: number,
  t20: number,
  t31: number,
  t35: number,
): TaxBracket[] {
  return [
    { upTo: t10, ratePct: 10 },
    { upTo: t14, ratePct: 14 },
    { upTo: t20, ratePct: 20 },
    { upTo: t31, ratePct: 31 },
    { upTo: t35, ratePct: 35 },
    { upTo: null, ratePct: 47 },
  ];
}

function byAge(
  birth: number,
  toddler: [number, number, number, number, number],
  sixTo12: number,
  thirteenTo17: number,
  eighteen: number,
): ChildPointsByAge {
  return {
    0: birth,
    1: toddler[0],
    2: toddler[1],
    3: toddler[2],
    4: toddler[3],
    5: toddler[4],
    '6-12': sixTo12,
    '13-17': thirteenTo17,
    18: eighteen,
  };
}

const PRE_2024_TODDLER: [number, number, number, number, number] = [2.5, 2.5, 2.5, 2.5, 2.5];
const FROM_2024_TODDLER: [number, number, number, number, number] = [4.5, 4.5, 3.5, 2.5, 2.5];

function creditPoints(
  pointValueMonthly: number,
  motherByAge: ChildPointsByAge,
  fatherByAge: ChildPointsByAge,
  sources: SourceKey[],
  status: CreditPointRules['status'],
): CreditPointRules {
  return {
    pointValueMonthly,
    residentBase: 2.25,
    womanExtra: 0.5,
    motherByAge,
    fatherByAge,
    disabledChild: 2,
    singleParentExtra: 1,
    sources,
    status,
  };
}

/** 2021: before the 2022 temporary order. Child values from Kol Zchut, confirmed by payslips. */
export const CREDIT_POINTS_2021 = creditPoints(
  218,
  byAge(1.5, PRE_2024_TODDLER, 1, 1, 0.5),
  byAge(1.5, PRE_2024_TODDLER, 0, 0, 0),
  ['ita_booklet_2021', 'kz_children_under18', 'ordinance'],
  'secondary',
);

/** 2022-2023: +1 point for children aged 6-12 (temporary order, retroactive to 1.1.2022). */
export function creditPoints2022to2023(
  pointValueMonthly: number,
  year: 2022 | 2023,
): CreditPointRules {
  return creditPoints(
    pointValueMonthly,
    byAge(1.5, PRE_2024_TODDLER, 2, 1, 0.5),
    byAge(1.5, PRE_2024_TODDLER, 1, 0, 0),
    [
      year === 2022 ? 'law_2022_children_temp' : 'law_2023_children_ext',
      year === 2022 ? 'ita_booklet_2022' : 'ita_booklet_2023',
      'kz_children_under18',
    ],
    'official',
  );
}

/** From 2024: amendments 267 (ages 6-17) and 271 (ages 0-3, retroactive to 1.1.2024). */
export const CREDIT_POINTS_FROM_2024 = creditPoints(
  242,
  byAge(2.5, FROM_2024_TODDLER, 2, 2, 0.5),
  byAge(2.5, FROM_2024_TODDLER, 1, 1, 0),
  ['law_amendment_267', 'law_amendment_271', 'ita_inst_07_2025', 'ordinance'],
  'official',
);

const MW_SOURCES: SourceKey[] = ['btl_minimum_wage_page'];

export const MINIMUM_WAGE: Record<string, MinimumWagePeriod> = {
  '2018-04': {
    from: '2018-04',
    monthly: 5300,
    hourly: 29.12,
    dailySixDayWeek: 212,
    dailyFiveDayWeek: 244.62,
    sources: MW_SOURCES,
  },
  '2023-04': {
    from: '2023-04',
    monthly: 5571.75,
    hourly: 30.61,
    dailySixDayWeek: 222.87,
    dailyFiveDayWeek: 257.16,
    sources: MW_SOURCES,
  },
  '2024-04': {
    from: '2024-04',
    monthly: 5880.02,
    hourly: 32.3,
    dailySixDayWeek: 235.2,
    dailyFiveDayWeek: 271.38,
    sources: MW_SOURCES,
  },
  '2025-04': {
    from: '2025-04',
    monthly: 6247.67,
    hourly: 34.32,
    dailySixDayWeek: 249.9,
    dailyFiveDayWeek: 288.35,
    sources: MW_SOURCES,
  },
  '2026-04': {
    from: '2026-04',
    monthly: 6443.85,
    hourly: 35.4,
    dailySixDayWeek: 257.75,
    dailyFiveDayWeek: 297.4,
    sources: MW_SOURCES,
  },
};
