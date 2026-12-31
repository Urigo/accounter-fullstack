import { BL_RATES_2019_2024 } from '../bl-rates.js';
import { brackets, creditPoints2022to2023, MINIMUM_WAGE } from '../common.js';
import type { YearRules } from '../types.js';

export const RULES_2023: YearRules = {
  year: 2023,
  incomeTax: {
    monthlyBrackets: brackets(6790, 9730, 15_620, 21_710, 45_180),
    surtax: { ratePct: 3, annualThreshold: 698_280 },
    sources: ['ita_booklet_2023'],
    status: 'official',
  },
  creditPoints: creditPoints2022to2023(235, 2023),
  pensionTax: {
    creditRatePct: 35,
    creditMaxDepositPct: 7,
    insuredIncomeCapMonthly: 9400,
    employerExemptPct: 7.5,
    employerSalaryCapMonthly: 29_675,
    severanceCeilingAnnual: 39_300,
    trainingFundExemptPct: 7.5,
    trainingFundSalaryCapMonthly: 15_712,
    sources: ['ita_booklet_2023'],
    status: 'official',
  },
  bituachLeumi: [
    {
      from: '2023-01',
      reducedThreshold: 7122,
      maxInsurable: 47_465,
      rates: BL_RATES_2019_2024,
      sources: ['btl_circ_2023'],
      status: 'official',
    },
  ],
  additionalPaymentSpreadThreshold: [
    { from: '2017-12', amount: 1325 },
    { from: '2023-04', amount: 1393 },
  ],
  averageWage: {
    btlContributions: 11_870,
    btlBenefits: 11_870,
    incomeTax: 11_870,
    sources: ['btl_average_wage_page'],
  },
  minimumWage: [MINIMUM_WAGE['2018-04']!, MINIMUM_WAGE['2023-04']!],
  // 418 from July 2023 (extension order of 11.9.2023, secondary sources).
  convalescenceDailyRate: [
    { from: '2017-07', amount: 378 },
    { from: '2023-07', amount: 418 },
  ],
  benefits: {
    mobilePhoneMonthly: 115,
    carValuePct: 2.48,
    carPriceCap: 545_550,
    carReduction: { hybrid: 530, plugIn: 1050, electric: 1260 },
    sources: ['ita_booklet_2023'],
  },
};
