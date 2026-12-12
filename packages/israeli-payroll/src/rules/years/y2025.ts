import { BL_RATES_FROM_FEB_2025, BL_RATES_JAN_2025 } from '../bl-rates.js';
import { brackets, CREDIT_POINTS_FROM_2024, MINIMUM_WAGE } from '../common.js';
import type { YearRules } from '../types.js';

export const RULES_2025: YearRules = {
  year: 2025,
  incomeTax: {
    monthlyBrackets: brackets(7010, 10_060, 16_150, 22_440, 46_690),
    surtax: { ratePct: 3, annualThreshold: 721_560 },
    sources: ['ita_booklet_2025', 'law_2025_freeze'],
    status: 'official',
  },
  creditPoints: CREDIT_POINTS_FROM_2024,
  pensionTax: {
    creditRatePct: 35,
    creditMaxDepositPct: 7,
    insuredIncomeCapMonthly: 9700,
    employerExemptPct: 7.5,
    // The Tax Authority used the benefits average wage (13,316) for 3(ה3) in 2025.
    employerSalaryCapMonthly: 33_290,
    severanceCeilingAnnual: 44_100,
    trainingFundExemptPct: 7.5,
    trainingFundSalaryCapMonthly: 15_712,
    sources: ['ita_booklet_2025', 'harel_ceilings_2025'],
    status: 'official',
  },
  bituachLeumi: [
    {
      from: '2025-01',
      reducedThreshold: 7522,
      maxInsurable: 50_695,
      rates: BL_RATES_JAN_2025,
      sources: ['btl_circ_2025_jan'],
      status: 'official',
    },
    {
      from: '2025-02',
      reducedThreshold: 7522,
      maxInsurable: 50_695,
      rates: BL_RATES_FROM_FEB_2025,
      sources: ['btl_circ_2025_feb'],
      status: 'official',
    },
  ],
  additionalPaymentSpreadThreshold: [
    { from: '2024-04', amount: 1470 },
    { from: '2025-04', amount: 1561.92 },
  ],
  averageWage: {
    btlContributions: 12_536,
    btlBenefits: 13_316,
    incomeTax: 13_316,
    sources: ['btl_average_wage_page', 'ita_booklet_2025'],
  },
  minimumWage: [MINIMUM_WAGE['2024-04']!, MINIMUM_WAGE['2025-04']!],
  convalescenceDailyRate: [{ from: '2023-07', amount: 418 }],
  benefits: {
    mobilePhoneMonthly: 115,
    carValuePct: 2.48,
    carPriceCap: 583_100,
    carReduction: { hybrid: 560, plugIn: 1130, electric: 1350 },
    sources: ['ita_booklet_2025'],
  },
};
