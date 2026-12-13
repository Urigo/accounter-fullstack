import { BL_RATES_2019_2024 } from '../bl-rates.js';
import { brackets, CREDIT_POINTS_FROM_2024, MINIMUM_WAGE } from '../common.js';
import type { YearRules } from '../types.js';

export const RULES_2024: YearRules = {
  year: 2024,
  incomeTax: {
    monthlyBrackets: brackets(7010, 10_060, 16_150, 22_440, 46_690),
    surtax: { ratePct: 3, annualThreshold: 721_560 },
    sources: ['ita_booklet_2024'],
    status: 'official',
  },
  creditPoints: CREDIT_POINTS_FROM_2024,
  pensionTax: {
    creditRatePct: 35,
    creditMaxDepositPct: 7,
    insuredIncomeCapMonthly: 9700,
    employerExemptPct: 7.5,
    employerSalaryCapMonthly: 31_340,
    severanceCeilingAnnual: 41_500,
    trainingFundExemptPct: 7.5,
    trainingFundSalaryCapMonthly: 15_712,
    sources: ['ita_booklet_2024'],
    status: 'official',
  },
  bituachLeumi: [
    {
      from: '2024-01',
      reducedThreshold: 7522,
      maxInsurable: 49_030,
      rates: BL_RATES_2019_2024,
      sources: ['btl_circ_2024'],
      status: 'official',
    },
  ],
  additionalPaymentSpreadThreshold: [
    { from: '2023-04', amount: 1393 },
    { from: '2024-04', amount: 1470 },
  ],
  averageWage: {
    btlContributions: 12_536,
    btlBenefits: 12_536,
    incomeTax: 12_536,
    sources: ['btl_average_wage_page'],
  },
  minimumWage: [MINIMUM_WAGE['2023-04']!, MINIMUM_WAGE['2024-04']!],
  // Frozen at the 2023 rate; one day is deducted and remitted to the Tax Authority (see labor/convalescence).
  convalescenceDailyRate: [{ from: '2023-07', amount: 418 }],
  benefits: {
    mobilePhoneMonthly: 115,
    carValuePct: 2.48,
    carPriceCap: 563_790,
    carReduction: { hybrid: 540, plugIn: 1090, electric: 1310 },
    sources: ['ita_booklet_2024'],
  },
  notes: [
    'Amendment 271 (parent points for ages 0-3) passed on 18.3.2024, retroactive to January; payroll applied it from about April and recovered January-March by a catch-up.',
  ],
};
