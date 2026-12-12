/**
 * Pay item catalog. Each item says how it is treated: paid in cash or not, taxable, insurable
 * (Bituach Leumi), pensionable (pension and severance are deposited on it), whether it feeds the
 * training fund, and whether Bituach Leumi treats it as an additional payment to spread.
 */
export interface PayItemFlags {
  /** Paid to the employee (part of gross pay). */
  paid: boolean;
  /** Part of taxable income. */
  taxable: boolean;
  /** Part of the Bituach Leumi / health base. */
  insurable: boolean;
  /** Pension and severance deposits are calculated on it. */
  pensionable: boolean;
  /** Training-fund deposits are calculated on it (defaults to `pensionable`). */
  trainingFundable: boolean;
  /** An additional payment (תשלום נוסף) that Bituach Leumi spreads over 12 months (regulation 5). */
  blAdditionalPayment: boolean;
  /** Shown in the printed taxable income. False only for reserve-duty pay. */
  inPrintedTaxableIncome: boolean;
  /** Counts toward the minimum-wage test. */
  countsForMinimumWage: boolean;
}

export interface PayItemDefinition extends PayItemFlags {
  code: string;
  label: string;
  labelHe: string;
}

function def(
  code: string,
  label: string,
  labelHe: string,
  flags: Partial<PayItemFlags>,
): PayItemDefinition {
  const pensionable = flags.pensionable ?? false;
  return {
    code,
    label,
    labelHe,
    paid: true,
    taxable: true,
    insurable: true,
    pensionable,
    trainingFundable: flags.trainingFundable ?? pensionable,
    blAdditionalPayment: false,
    inPrintedTaxableIncome: true,
    countsForMinimumWage: false,
    ...flags,
  };
}

export const PAY_ITEM_CATALOG = {
  BASE_SALARY: def('BASE_SALARY', 'Base salary', 'שכר יסוד', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  HOURLY_WAGE: def('HOURLY_WAGE', 'Hourly wage', 'שכר שעתי', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  DAILY_WAGE: def('DAILY_WAGE', 'Daily wage', 'שכר יומי', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  /** Pensionable only when the contract says so: pass `pensionable: true` on the item or the option. */
  GLOBAL_OVERTIME: def('GLOBAL_OVERTIME', 'Global overtime', 'שעות נוספות גלובליות', {}),
  OVERTIME: def('OVERTIME', 'Overtime', 'שעות נוספות', {}),
  FIXED_ALLOWANCE: def('FIXED_ALLOWANCE', 'Fixed allowance', 'תוספת קבועה', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  SENIORITY_ALLOWANCE: def('SENIORITY_ALLOWANCE', 'Seniority allowance', 'תוספת ותק', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  VACATION_PAY: def('VACATION_PAY', 'Paid vacation days', 'דמי חופשה', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  SICK_PAY: def('SICK_PAY', 'Sick pay', 'דמי מחלה', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  HOLIDAY_PAY: def('HOLIDAY_PAY', 'Holiday pay', 'דמי חגים', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  COMMISSION: def('COMMISSION', 'Commission', 'עמלות', {}),
  BONUS: def('BONUS', 'Bonus (one-off, spread by Bituach Leumi)', 'מענק / בונוס לפריסה', {
    blAdditionalPayment: true,
  }),
  MONTHLY_BONUS: def('MONTHLY_BONUS', 'Regular monthly bonus', 'פרמיה חודשית', {}),
  THIRTEENTH_SALARY: def('THIRTEENTH_SALARY', '13th salary', 'משכורת 13', {
    blAdditionalPayment: true,
  }),
  /** Wage differences for earlier months. Pass `relatesTo` to attribute them to those months. */
  WAGE_DIFFERENCES: def('WAGE_DIFFERENCES', 'Wage differences', 'הפרשי שכר', {
    blAdditionalPayment: true,
  }),
  /** An additional payment for Bituach Leumi: spread under regulation 5 like a bonus. */
  CONVALESCENCE: def('CONVALESCENCE', 'Convalescence pay', 'דמי הבראה', {
    blAdditionalPayment: true,
  }),
  VACATION_REDEMPTION: def('VACATION_REDEMPTION', 'Vacation redemption', 'פדיון חופשה', {}),
  TRAVEL: def('TRAVEL', 'Travel allowance', 'נסיעות', {}),
  MEALS_ALLOWANCE: def('MEALS_ALLOWANCE', 'Meals allowance', 'אש"ל / ארוחות', {}),
  PHONE_ALLOWANCE: def('PHONE_ALLOWANCE', 'Phone allowance', 'החזר טלפון', {}),
  HOLIDAY_GIFT: def('HOLIDAY_GIFT', 'Holiday gift (cash or voucher)', 'שי לחג', {}),
  /** Unpaid leave or absence: a negative amount. */
  ABSENCE_DEDUCTION: def('ABSENCE_DEDUCTION', 'Absence deduction', 'הפחתת היעדרות', {
    pensionable: true,
    countsForMinimumWage: true,
  }),
  /**
   * Reserve-duty pay (תגמולי מילואים) paid through the employer: taxed and insurable, but not in the
   * printed taxable income.
   */
  RESERVE_DUTY_PAY: def('RESERVE_DUTY_PAY', 'Reserve duty pay', 'תגמולי מילואים', {
    inPrintedTaxableIncome: false,
  }),
  REIMBURSEMENT: def('REIMBURSEMENT', 'Expense reimbursement', 'החזר הוצאות', {
    taxable: false,
    insurable: false,
  }),
  OTHER_TAXABLE: def('OTHER_TAXABLE', 'Other taxable payment', 'תשלום חייב אחר', {}),
  OTHER_EXEMPT: def('OTHER_EXEMPT', 'Other exempt payment', 'תשלום פטור אחר', {
    taxable: false,
    insurable: false,
  }),
} as const satisfies Record<string, PayItemDefinition>;

export type KnownPayItemCode = keyof typeof PAY_ITEM_CATALOG;

/** A benefit in kind: not paid, but its value is taxable (and insurable) imputed income. */
export const BENEFIT_CATALOG = {
  CAR: { code: 'CAR', label: 'Car usage value', labelHe: 'שווי רכב' },
  PHONE: { code: 'PHONE', label: 'Mobile phone value', labelHe: 'שווי טלפון נייד' },
  MEALS: { code: 'MEALS', label: 'Meals value', labelHe: 'שווי ארוחות' },
  GIFT: { code: 'GIFT', label: 'Gift value', labelHe: 'שווי מתנה' },
  INSURANCE: { code: 'INSURANCE', label: 'Insurance paid by the employer', labelHe: 'שווי ביטוח' },
  LOAN: { code: 'LOAN', label: 'Interest benefit on a loan', labelHe: 'שווי הלוואה' },
  OTHER: { code: 'OTHER', label: 'Other benefit', labelHe: 'שווי אחר' },
} as const;

/** The flags of an item code, with per-item overrides. Unknown codes are taxable, insurable, paid. */
export function payItemFlags(
  code: string,
  overrides: Partial<PayItemFlags> = {},
): PayItemDefinition {
  const known = (PAY_ITEM_CATALOG as Record<string, PayItemDefinition>)[code];
  const base = known ?? def(code, code, code, {});
  const pensionable = overrides.pensionable ?? base.pensionable;
  return {
    ...base,
    ...overrides,
    pensionable,
    trainingFundable:
      overrides.trainingFundable ??
      (overrides.pensionable === undefined ? base.trainingFundable : pensionable),
  };
}

/** Car usage value per month (cars registered from 2010): 2.48% of the capped list price, less the green-car reduction. */
export function carBenefitValue(input: {
  listPrice: number;
  pct: number;
  priceCap: number | null;
  reduction?: number | null;
}): number {
  const price =
    input.priceCap === null ? input.listPrice : Math.min(input.listPrice, input.priceCap);
  return Math.max(0, Math.round((price * input.pct) / 100) - (input.reduction ?? 0));
}
