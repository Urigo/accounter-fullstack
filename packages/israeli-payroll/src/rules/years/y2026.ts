import { BL_RATES_FROM_FEB_2025 } from '../bl-rates.js';
import { brackets, CREDIT_POINTS_FROM_2024, MINIMUM_WAGE } from '../common.js';
import type { YearRules } from '../types.js';

export const RULES_2026: YearRules = {
  year: 2026,
  incomeTax: {
    // Economic Efficiency Law 2026, chapter ג, published 31.3.2026, in force from 1.1.2026.
    monthlyBrackets: brackets(7010, 10_060, 19_000, 25_100, 46_690),
    payrollTransition: {
      until: '2026-02',
      monthlyBrackets: brackets(7010, 10_060, 16_150, 22_440, 46_690),
      note: 'Payroll for January and February 2026 ran on the 2025 brackets. The wider brackets were applied from the March payroll, and the cumulative method refunded January and February there (observed in payroll software; news reports say April for some payrolls).',
    },
    surtax: { ratePct: 3, annualThreshold: 721_560 },
    sources: ['law_2026_brackets', 'ita_booklet_2026', 'law_2025_freeze'],
    status: 'official',
  },
  creditPoints: CREDIT_POINTS_FROM_2024,
  pensionTax: {
    creditRatePct: 35,
    creditMaxDepositPct: 7,
    insuredIncomeCapMonthly: 9700,
    employerExemptPct: 7.5,
    employerSalaryCapMonthly: 34_423,
    severanceCeilingAnnual: 45_600,
    trainingFundExemptPct: 7.5,
    trainingFundSalaryCapMonthly: 15_712,
    sources: ['ita_booklet_2026', 'kz_employer_pension_exemption'],
    status: 'official',
  },
  bituachLeumi: [
    {
      // From 2026 the reduced band is a defined amount (7,522 indexed by CPI), not 60% of the average wage.
      from: '2026-01',
      reducedThreshold: 7703,
      maxInsurable: 51_910,
      rates: BL_RATES_FROM_FEB_2025,
      sources: ['btl_circ_2026', 'malam_btl_2026'],
      status: 'official',
    },
  ],
  additionalPaymentSpreadThreshold: [
    { from: '2025-04', amount: 1561.92 },
    {
      from: '2026-04',
      amount: 1610.96,
      note: '25% of 6,443.85 (Kol Zchut); the 2026 BTL circular still prints 1,561.92.',
    },
  ],
  averageWage: {
    btlContributions: 13_769,
    btlBenefits: 13_769,
    incomeTax: 13_769,
    sources: ['btl_average_wage_page', 'ita_booklet_2026'],
  },
  minimumWage: [MINIMUM_WAGE['2025-04']!, MINIMUM_WAGE['2026-04']!],
  // Collective agreement of 22.6.2026, extension order August 2026, retroactive to the start of 2026 (secondary).
  convalescenceDailyRate: [
    { from: '2026-01', amount: 451.5, note: 'Secondary sources disagree on the period covered.' },
  ],
  benefits: {
    mobilePhoneMonthly: 115,
    carValuePct: 2.48,
    carPriceCap: 596_860,
    carReduction: { hybrid: 580, plugIn: 1150, electric: 1380 },
    sources: ['ita_booklet_2026'],
  },
};
