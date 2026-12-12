import { BL_RATES_2019_2024 } from '../bl-rates.js';
import { brackets, CREDIT_POINTS_2021, MINIMUM_WAGE } from '../common.js';
import type { YearRules } from '../types.js';

export const RULES_2021: YearRules = {
  year: 2021,
  incomeTax: {
    monthlyBrackets: brackets(6290, 9030, 14_490, 20_140, 41_910),
    // 647,640 (53,970 a month). 651,600 was the 2020 threshold; it fell in 2021 with the CPI.
    surtax: { ratePct: 3, annualThreshold: 647_640 },
    sources: ['ita_booklet_2021'],
    status: 'official',
  },
  creditPoints: CREDIT_POINTS_2021,
  pensionTax: {
    creditRatePct: 35,
    creditMaxDepositPct: 7,
    insuredIncomeCapMonthly: 8700,
    employerExemptPct: 7.5,
    employerSalaryCapMonthly: 26_378,
    severanceCeilingAnnual: 34_900,
    trainingFundExemptPct: 7.5,
    trainingFundSalaryCapMonthly: 15_712,
    sources: ['ita_booklet_2021'],
    status: 'official',
  },
  bituachLeumi: [
    {
      from: '2021-01',
      reducedThreshold: 6331,
      maxInsurable: 44_020,
      rates: BL_RATES_2019_2024,
      sources: ['btl_circ_2021'],
      status: 'official',
    },
  ],
  additionalPaymentSpreadThreshold: [{ from: '2017-12', amount: 1325 }],
  averageWage: {
    btlContributions: 10_551,
    btlBenefits: 10_551,
    incomeTax: 10_551,
    sources: ['btl_average_wage_page'],
  },
  minimumWage: [MINIMUM_WAGE['2018-04']!],
  convalescenceDailyRate: [{ from: '2017-07', amount: 378 }],
  benefits: {
    mobilePhoneMonthly: 105,
    carValuePct: 2.48,
    carPriceCap: null,
    carReduction: null,
    sources: ['ita_booklet_2021'],
  },
};
