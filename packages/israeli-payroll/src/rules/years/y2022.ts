import { BL_RATES_2019_2024 } from '../bl-rates.js';
import { brackets, creditPoints2022to2023, MINIMUM_WAGE } from '../common.js';
import type { YearRules } from '../types.js';

export const RULES_2022: YearRules = {
  year: 2022,
  incomeTax: {
    monthlyBrackets: brackets(6450, 9240, 14_840, 20_620, 42_910),
    surtax: { ratePct: 3, annualThreshold: 663_240 },
    sources: ['ita_booklet_2022'],
    status: 'official',
  },
  creditPoints: creditPoints2022to2023(223, 2022),
  pensionTax: {
    creditRatePct: 35,
    creditMaxDepositPct: 7,
    insuredIncomeCapMonthly: 8900,
    employerExemptPct: 7.5,
    employerSalaryCapMonthly: 26_378,
    severanceCeilingAnnual: 34_900,
    trainingFundExemptPct: 7.5,
    trainingFundSalaryCapMonthly: 15_712,
    sources: ['ita_booklet_2022'],
    status: 'official',
  },
  bituachLeumi: [
    {
      from: '2022-01',
      reducedThreshold: 6331,
      maxInsurable: 45_075,
      rates: BL_RATES_2019_2024,
      sources: ['btl_circ_2022'],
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
  // The 2022 circular expected 5,400 from 4/2022; it never took effect (2023 circular).
  minimumWage: [MINIMUM_WAGE['2018-04']!],
  convalescenceDailyRate: [{ from: '2017-07', amount: 378 }],
  benefits: {
    mobilePhoneMonthly: 105,
    carValuePct: 2.48,
    carPriceCap: null,
    carReduction: { hybrid: null, plugIn: 1000, electric: 1200 },
    sources: ['ita_booklet_2022'],
  },
  notes: [
    'The +1 point for children aged 6-12 was enacted in May 2022, retroactive to January; payroll applied it from about June.',
  ],
};
