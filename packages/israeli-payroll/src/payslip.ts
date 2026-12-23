import {
  addRaw,
  blBands,
  blCategory,
  blRaw,
  form102Column,
  reducedBandWages,
  roundBl,
  subRaw,
} from './bituach-leumi/contributions.js';
import {
  contributionsOnEarlierMonths,
  spreadAdditionalPayment,
  type Attribution,
  type BlMonthRecord,
} from './bituach-leumi/spreading.js';
import { catchUpCreditPoints, creditPointsFromForm101 } from './credit-points/compute.js';
import {
  addMonths,
  assertDate,
  assertYearMonth,
  daysInMonth,
  employedDaysInMonth,
  monthOfDate,
  monthsBetween,
  monthsCountedInTaxYear,
  yearOf,
  type YearMonth,
} from './dates.js';
import { PayrollInputError } from './errors.js';
import { employerDepositExcess, type ExcessState } from './funds/excess.js';
import { checkPensionObligations } from './funds/obligations.js';
import { checkMinimumWage } from './labor/minimum-wage.js';
import { roundMoney, roundTo } from './money.js';
import { BENEFIT_CATALOG, payItemFlags, type PayItemDefinition } from './pay-items.js';
import { getRules, RULES_VERSION, type MonthRules } from './rules/index.js';
import {
  cumulativeIncomeTax,
  eligibleTownCredit,
  fixedRateIncomeTax,
  monthlyIncomeTax,
  pensionCredit,
  type CumulativeTaxResult,
} from './tax/income-tax.js';
import type {
  FundTerms,
  PayItem,
  PayrollWarning,
  PayslipInput,
  PayslipLine,
  PayslipOptions,
  PayslipResult,
  YtdState,
} from './types.js';
import { emptyYtd, startTaxYear, trimBlHistory } from './ytd.js';

const MAXIMUM_RATE_PCT = 47;

function validate(input: PayslipInput): void {
  const issues: string[] = [];
  const check = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      issues.push((error as Error).message);
    }
  };
  check(() => assertYearMonth(input.month, 'month'));
  check(() => assertDate(input.employee?.startDate, 'employee.startDate'));
  if (input.employee?.endDate) check(() => assertDate(input.employee.endDate!, 'employee.endDate'));
  if (input.employee?.birthDate)
    check(() => assertDate(input.employee.birthDate!, 'employee.birthDate'));
  if (!input.employee?.id) issues.push('employee.id: required');
  if (input.payItems)
    for (const [i, item] of input.payItems.entries()) {
      if (!Number.isFinite(item.amount)) issues.push(`payItems[${i}].amount: not a number`);
    }
  if (!Array.isArray(input.payItems)) issues.push('payItems: required (may be empty)');
  if (input.ytd?.lastMonth && input.month && input.ytd.lastMonth >= input.month) {
    issues.push(`ytd: already includes ${input.ytd.lastMonth}, not before ${input.month}`);
  }
  if (issues.length) throw new PayrollInputError('Invalid payslip input', issues);
}

interface ClassifiedItem {
  item: PayItem;
  flags: PayItemDefinition;
}

function fundAmounts(
  terms: FundTerms | null | undefined,
  itemWage: number,
  rounding: PayslipOptions['rounding'],
) {
  if (!terms) return null;
  const wage = terms.wage ?? (terms.wageCap == null ? itemWage : Math.min(itemWage, terms.wageCap));
  const at = (pct: number | undefined) => roundMoney((wage * (pct ?? 0)) / 100, rounding);
  return {
    wage,
    employee: at(terms.employeePct),
    employer: at(terms.employerPct),
    severance: at(terms.severancePct),
    disability: at(terms.disabilityPct),
    fundId: terms.fundId,
  };
}

function applyOverride(
  state: ExcessState,
  result: { benefit: number; state: ExcessState },
  override: number | undefined,
): { benefit: number; state: ExcessState } {
  if (override === undefined) return result;
  return { benefit: override, state: { ...result.state, booked: state.booked + override } };
}

/**
 * Calculates one employee's payslip for one month: gross to net, employer costs, credits, the new
 * year-to-date state and warnings, following the rules payroll software applies (see README).
 */
export function calculatePayslip(input: PayslipInput): PayslipResult {
  validate(input);
  const o: PayslipOptions = input.options ?? {};
  const rounding = o.rounding ?? 'shekel';
  const { employee, month } = input;
  const warnings: PayrollWarning[] = [];
  const warn = (code: string, message: string) => warnings.push({ code, message });

  const rules: MonthRules = getRules(month, o.rules);
  if (rules.fallbackFromYear) {
    warn(
      'RULES_FALLBACK',
      `No rules for ${yearOf(month)} yet; the ${rules.fallbackFromYear} rules were used.`,
    );
  }
  const year = yearOf(month);
  let ytd: YtdState = input.ytd ?? emptyYtd(year);
  if (ytd.taxYear < year) ytd = startTaxYear(ytd, year);
  else if (ytd.taxYear > year)
    throw new PayrollInputError(`ytd is for ${ytd.taxYear}, after ${month}`);

  const days = employedDaysInMonth(month, employee.startDate, employee.endDate);
  if (days === 0) warn('NOT_EMPLOYED', `${employee.id} is not employed in ${month}.`);
  const monthShare = days / daysInMonth(month);
  const k = monthsCountedInTaxYear(month, employee.startDate);
  if (
    ytd.payslips === 0 &&
    k > 1 &&
    (o.taxMethod ?? 'cumulative') === 'cumulative' &&
    !input.taxCoordination
  ) {
    warn(
      'YTD_MISSING',
      `No earlier payslips in ${year}: the cumulative tax treats the ${k - 1} earlier month(s) counted as months without income. Pass the year-to-date state.`,
    );
  }

  // ---- pay items
  const items: ClassifiedItem[] = input.payItems.map(item => {
    const overrides = { ...item.flags };
    if (
      item.code === 'GLOBAL_OVERTIME' &&
      o.globalOvertimePensionable &&
      overrides.pensionable === undefined
    ) {
      overrides.pensionable = true;
    }
    return { item, flags: payItemFlags(item.code, overrides) };
  });
  const total = (pred: (c: ClassifiedItem) => boolean) =>
    roundTo(
      items.filter(pred).reduce((s, c) => s + c.item.amount, 0),
      2,
    );
  const isReimbursement = (c: ClassifiedItem) => c.item.code === 'REIMBURSEMENT';
  const gross = total(c => c.flags.paid && !isReimbursement(c));
  const reimbursements = total(c => c.flags.paid && isReimbursement(c));
  const reserveDutyPay = total(c => c.flags.taxable && !c.flags.inPrintedTaxableIncome);
  const taxablePaid = total(c => c.flags.taxable && c.flags.inPrintedTaxableIncome);
  const additional = items.filter(c => c.flags.insurable && c.flags.blAdditionalPayment);
  const insurablePaidRegular = total(c => c.flags.insurable && !c.flags.blAdditionalPayment);
  const pensionableWage = total(c => c.flags.pensionable);
  const trainingFundItemsWage = total(c => c.flags.trainingFundable);

  // ---- funds
  const pension = fundAmounts(input.funds?.pension, pensionableWage, rounding);
  const trainingFund = fundAmounts(input.funds?.trainingFund, trainingFundItemsWage, rounding);
  const pensionWage = pension?.wage ?? 0;
  const tfWage = trainingFund?.wage ?? 0;

  // ---- taxable deposit excesses (שווי)
  const p = rules.pensionTax;
  const tf = applyOverride(
    ytd.excess.trainingFund,
    employerDepositExcess({
      method: o.trainingFundExcess ?? 'cumulative',
      state: ytd.excess.trainingFund,
      deposit: trainingFund?.employer ?? 0,
      wage: tfWage,
      exemptRate: p.trainingFundExemptRate,
      monthlyWageCap: p.trainingFundSalaryCapMonthly,
      months: k,
      rounding,
    }),
    input.overrides?.trainingFundBenefit,
  );
  const ep = applyOverride(
    ytd.excess.employerPension,
    employerDepositExcess({
      method: o.employerPensionExcess ?? 'cumulative',
      state: ytd.excess.employerPension,
      deposit: (pension?.employer ?? 0) + (pension?.disability ?? 0),
      wage: pensionWage,
      exemptRate: p.employerExemptRate,
      monthlyWageCap: p.employerSalaryCapMonthly,
      months: k,
      rounding,
    }),
    input.overrides?.employerPensionBenefit,
  );
  const sev = applyOverride(
    ytd.excess.severance,
    employerDepositExcess({
      method: o.severanceExcess ?? 'cumulative',
      state: ytd.excess.severance,
      deposit: pension?.severance ?? 0,
      wage: pensionWage,
      // exempt up to one month's salary a year (= 1/12 a month), capped at the annual ceiling
      exemptRate: 1 / 12,
      monthlyWageCap: p.severanceCeilingAnnual,
      months: k,
      rounding,
    }),
    input.overrides?.severanceBenefit,
  );
  const benefitsValue = roundTo(
    (input.benefits ?? []).reduce((s, b) => s + b.value, 0),
    2,
  );
  const insurableBenefits = roundTo(
    (input.benefits ?? []).filter(b => b.insurable !== false).reduce((s, b) => s + b.value, 0),
    2,
  );
  const excessTotal = tf.benefit + ep.benefit + sev.benefit;
  const taxableIncome = roundTo(taxablePaid + benefitsValue + excessTotal, 2);
  const insurableRegular = roundTo(
    insurablePaidRegular + insurableBenefits + ((o.excessInsurable ?? true) ? excessTotal : 0),
    2,
  );
  const additionalTotal = roundTo(
    additional.reduce((s, c) => s + c.item.amount, 0),
    2,
  );
  const insurableIncome = roundTo(insurableRegular + additionalTotal, 2);

  // ---- Bituach Leumi
  const category = blCategory(employee, month, o.ageTransition);
  const rates = rules.bituachLeumi.rates[category];
  const bands = blBands({
    rules,
    month,
    startDate: employee.startDate,
    endDate: employee.endDate,
    noReducedBand: input.bituachLeumi?.noReducedBand,
    prorateInPartialMonth: o.prorateReducedBandInPartialMonth,
    employerKeepsReducedBand: o.employerKeepsReducedBand,
  });
  let priorMonths: BlMonthRecord[] = input.bituachLeumi?.priorMonths ?? ytd.blRecentMonths;
  const attributions: Attribution[] = [];
  if (additional.length) {
    const workedBefore = Math.min(
      11,
      Math.max(0, monthsBetween(monthOfDate(employee.startDate), month)),
    );
    if (!input.bituachLeumi?.priorMonths && priorMonths.length === 0 && workedBefore > 0) {
      priorMonths = Array.from({ length: workedBefore }, (_, i) => ({
        month: addMonths(month, -(i + 1)),
        insurableIncome: insurableRegular,
      }));
      warn(
        'BL_HISTORY_ASSUMED',
        `No Bituach Leumi history for spreading: the ${workedBefore} earlier months were assumed to have this month's regular insurable income.`,
      );
    }
    const spreadable = roundTo(
      additional.filter(c => !c.item.relatesTo?.length).reduce((s, c) => s + c.item.amount, 0),
      2,
    );
    if (spreadable) {
      attributions.push(
        ...spreadAdditionalPayment({
          amount: spreadable,
          month,
          method: o.blSpreading ?? 'regulation5',
          spreadThreshold: rules.bituachLeumi.spreadThreshold,
          priorMonths,
          currentRegularInsurable: insurableRegular,
          currentMaxInsurable: bands.maxInsurable,
          rulesOptions: o.rules,
        }),
      );
    }
    for (const c of additional.filter(x => x.item.relatesTo?.length)) {
      const share = c.item.amount / c.item.relatesTo!.length;
      for (const m of c.item.relatesTo!) attributions.push({ month: m, amount: share });
    }
  }
  const currentShare = attributions
    .filter(a => a.month === month)
    .reduce((s, a) => s + a.amount, 0);
  const earlier = attributions.filter(a => a.month !== month);
  const insurableThisMonth = roundTo(insurableRegular + currentShare, 2);
  const earlierRaw = contributionsOnEarlierMonths({
    attributions: earlier,
    priorMonths,
    defaultCategory: category,
    rulesOptions: o.rules,
  });
  const bl = roundBl(addRaw(blRaw(insurableThisMonth, rates, bands), earlierRaw.raw), rounding);
  // what the additional payments add, this month and in the months they are attributed to
  const additionalRaw = addRaw(
    subRaw(blRaw(insurableThisMonth, rates, bands), blRaw(insurableRegular, rates, bands)),
    earlierRaw.raw,
  );
  const additionalReducedBandWages =
    reducedBandWages(insurableThisMonth, bands) -
    reducedBandWages(insurableRegular, bands) +
    earlierRaw.reducedWages;

  // ---- credit points
  let points = 0;
  let entitlement: number | undefined;
  if (input.creditPoints !== undefined) {
    points = input.creditPoints;
  } else if (input.form101) {
    const facts = input.form101;
    const entitled = (m: YearMonth) => creditPointsFromForm101(facts, m, o.rules).total;
    entitlement = entitled(month);
    if (o.creditPointsCatchUp ?? true) {
      points = catchUpCreditPoints({
        month,
        startDate: employee.startDate,
        entitlement: entitled,
        appliedBefore: ytd.creditPointsApplied,
      }).points;
      if (points < 0) {
        warn(
          'CREDIT_POINTS_OVERAPPLIED',
          `Earlier months applied ${roundTo(-points, 4)} points more than the year's entitlement so far; nothing is applied this month.`,
        );
        points = 0;
      } else if (Math.abs(points - entitlement) > 1e-9) {
        warn(
          'CREDIT_POINTS_CATCH_UP',
          `Credit points ${points} include a catch-up (monthly entitlement ${entitlement}).`,
        );
      }
    } else {
      points = entitlement;
    }
  } else if (!input.taxCoordination || input.taxCoordination.kind === 'combined') {
    warn(
      'NO_CREDIT_POINTS',
      'Neither credit points nor Form 101 facts were given: no credit points applied.',
    );
  }
  const personalCreditMonth = points * rules.incomeTax.creditPointValue;

  // ---- income tax
  const otherIncome =
    input.taxCoordination?.kind === 'combined'
      ? input.taxCoordination.otherEmployerTaxableIncome
      : 0;
  const otherTax =
    input.taxCoordination?.kind === 'combined' ? input.taxCoordination.otherEmployerTaxWithheld : 0;
  const ytdTaxable = ytd.taxableIncome + taxableIncome;
  const ytdReserve = ytd.reserveDutyPay + reserveDutyPay;
  const ytdPensionEmployee = ytd.pensionEmployee + (pension?.employee ?? 0);
  const ytdPensionWage = ytd.pensionableWage + pensionWage;
  const ytdPersonalCredit = ytd.personalCredit + personalCreditMonth;
  const ytdCoordIncome = ytd.coordinationIncome + otherIncome;
  const ytdCoordTax = ytd.coordinationTax + otherTax;
  const town = input.eligibleTown;
  let tax: CumulativeTaxResult;
  let method: PayslipResult['incomeTax']['method'];
  let pensionCreditUsed: number;
  let otherCredits = 0;
  const taxMethod = o.taxMethod ?? 'cumulative';
  if (
    input.taxCoordination?.kind === 'fixedRate' ||
    input.taxCoordination?.kind === 'maximumRate'
  ) {
    const rate =
      input.taxCoordination.kind === 'fixedRate' ? input.taxCoordination.ratePct : MAXIMUM_RATE_PCT;
    tax = fixedRateIncomeTax(taxableIncome + reserveDutyPay, rate, rules, rounding);
    method = input.taxCoordination.kind;
    pensionCreditUsed = 0;
  } else if (taxMethod === 'monthly') {
    pensionCreditUsed = pensionCredit({
      rules,
      months: 1,
      employeeDeposits: pension?.employee ?? 0,
      pensionableWage: pensionWage,
    });
    const base = taxableIncome + reserveDutyPay + otherIncome;
    otherCredits = town ? eligibleTownCredit({ income: base, months: 1, ...town }) : 0;
    tax = monthlyIncomeTax({
      rules,
      taxableIncome,
      reserveDutyPay,
      coordinationIncome: otherIncome,
      coordinationTax: otherTax,
      personalCredit: personalCreditMonth,
      pensionCredit: pensionCreditUsed,
      otherCredits,
      rounding,
    });
    method = 'monthly';
  } else {
    pensionCreditUsed = pensionCredit({
      rules,
      months: k,
      employeeDeposits: ytdPensionEmployee,
      pensionableWage: ytdPensionWage,
    });
    otherCredits = town
      ? eligibleTownCredit({ income: ytdTaxable + ytdReserve + ytdCoordIncome, months: k, ...town })
      : 0;
    tax = cumulativeIncomeTax({
      rules,
      months: k,
      taxableIncome: ytdTaxable,
      reserveDutyPay: ytdReserve,
      coordinationIncome: ytdCoordIncome,
      coordinationTax: ytdCoordTax,
      personalCredit: ytdPersonalCredit,
      pensionCredit: pensionCreditUsed,
      otherCredits,
      taxWithheldBefore: ytd.incomeTax,
      rounding,
    });
    method = 'cumulative';
  }
  let incomeTax = tax.monthTax;
  if (input.overrides?.incomeTax !== undefined) {
    incomeTax = input.overrides.incomeTax;
    method = 'override';
  }
  if (rules.incomeTax.transitional) {
    warn(
      'TRANSITIONAL_BRACKETS',
      `${month}: payroll keeps the earlier brackets until a retroactive law is applied.`,
    );
  }

  // ---- totals
  const pensionEmployee = pension?.employee ?? 0;
  const tfEmployee = trainingFund?.employee ?? 0;
  const mandatoryDeductions = roundTo(
    incomeTax + bl.nationalInsurance + bl.health + pensionEmployee + tfEmployee,
    2,
  );
  const voluntary = roundTo(
    (input.voluntaryDeductions ?? []).reduce((s, d) => s + d.amount, 0),
    2,
  );
  const netSalary = roundTo(gross - mandatoryDeductions, 2);
  const netToPay = roundTo(netSalary - voluntary + reimbursements, 2);
  if (netToPay < 0) warn('NEGATIVE_NET', `Net to pay is ${netToPay}: deductions exceed the pay.`);
  const employerCost = roundTo(
    gross +
      reimbursements +
      bl.employer +
      (pension?.employer ?? 0) +
      (pension?.severance ?? 0) +
      (pension?.disability ?? 0) +
      (trainingFund?.employer ?? 0),
    2,
  );

  // ---- checks
  if (days > 0) {
    const basis = employee.payBasis ?? 'monthly';
    const mwAmount = basis === 'monthly' ? total(c => c.flags.countsForMinimumWage) : employee.rate;
    if (mwAmount !== undefined && (basis !== 'monthly' || mwAmount > 0)) {
      const mw = checkMinimumWage({
        month,
        birthDate: employee.birthDate,
        payBasis: basis,
        amount: mwAmount,
        jobPercentage: employee.jobPercentage,
        monthShare,
        workDaysPerWeek: employee.workDaysPerWeek,
        options: o.rules,
      });
      if (!mw.ok) {
        warn(
          'BELOW_MINIMUM_WAGE',
          `Pay ${mw.actual} is below the minimum wage ${mw.required} (${month}).`,
        );
      }
    }
    for (const issue of checkPensionObligations({
      month,
      startDate: employee.startDate,
      birthDate: employee.birthDate,
      gender: employee.gender,
      pension: input.funds?.pension ?? null,
    })) {
      warn(issue.code, issue.message);
    }
    if (
      input.funds?.pension &&
      items.some(c => c.item.code === 'GLOBAL_OVERTIME' && !c.flags.pensionable)
    ) {
      warn(
        'GLOBAL_OVERTIME_NOT_PENSIONABLE',
        'Global overtime is left out of the pension wage. Fixed overtime paid whatever the hours worked can be held to be part of the wage: check the contract, then set `globalOvertimePensionable` or the item flag.',
      );
    }
  }

  // ---- lines
  const earnings: PayslipLine[] = items
    .filter(c => c.flags.paid)
    .map(c => ({
      code: c.item.code,
      label: c.item.label ?? c.flags.label,
      amount: c.item.amount,
      ...(c.item.quantity === undefined ? {} : { quantity: c.item.quantity }),
      ...(c.item.rate === undefined ? {} : { rate: c.item.rate }),
    }));
  const benefitLines: PayslipLine[] = (input.benefits ?? []).map(b => ({
    code: b.code,
    label:
      b.label ?? (BENEFIT_CATALOG as Record<string, { label: string }>)[b.code]?.label ?? b.code,
    amount: b.value,
  }));
  if (tf.benefit)
    benefitLines.push({
      code: 'TRAINING_FUND_EXCESS',
      label: 'Training fund deposit above the exempt ceiling',
      amount: tf.benefit,
    });
  if (ep.benefit)
    benefitLines.push({
      code: 'EMPLOYER_PENSION_EXCESS',
      label: 'Employer pension deposit above the exempt ceiling',
      amount: ep.benefit,
    });
  if (sev.benefit)
    benefitLines.push({
      code: 'SEVERANCE_EXCESS',
      label: 'Severance deposit above the exempt ceiling',
      amount: sev.benefit,
    });
  const deductions: PayslipLine[] = [
    { code: 'INCOME_TAX', label: 'Income tax', amount: incomeTax },
    { code: 'NATIONAL_INSURANCE', label: 'National insurance', amount: bl.nationalInsurance },
    { code: 'HEALTH_INSURANCE', label: 'Health insurance', amount: bl.health },
  ];
  if (pension)
    deductions.push({
      code: 'PENSION_EMPLOYEE',
      label: 'Pension (employee)',
      amount: pension.employee,
    });
  if (trainingFund)
    deductions.push({
      code: 'TRAINING_FUND_EMPLOYEE',
      label: 'Training fund (employee)',
      amount: trainingFund.employee,
    });
  for (const d of input.voluntaryDeductions ?? [])
    deductions.push({ code: d.code, label: d.label ?? d.code, amount: d.amount });
  const employerContributions: PayslipLine[] = [
    {
      code: 'NATIONAL_INSURANCE_EMPLOYER',
      label: 'National insurance (employer)',
      amount: bl.employer,
    },
  ];
  if (pension) {
    employerContributions.push({
      code: 'PENSION_EMPLOYER',
      label: 'Pension (employer)',
      amount: pension.employer,
    });
    employerContributions.push({
      code: 'SEVERANCE',
      label: 'Severance',
      amount: pension.severance,
    });
    if (pension.disability)
      employerContributions.push({
        code: 'DISABILITY_INSURANCE',
        label: 'Disability insurance (employer)',
        amount: pension.disability,
      });
  }
  if (trainingFund)
    employerContributions.push({
      code: 'TRAINING_FUND_EMPLOYER',
      label: 'Training fund (employer)',
      amount: trainingFund.employer,
    });

  // ---- next state
  let blRecent = priorMonths.map(r => ({ ...r }));
  for (const a of earlier) {
    const r = blRecent.find(x => x.month === a.month);
    if (r) r.insurableIncome = roundTo(r.insurableIncome + a.amount, 2);
  }
  blRecent = blRecent.filter(r => r.month !== month);
  blRecent.push({
    month,
    insurableIncome: insurableThisMonth,
    category,
    ...(bands.employeeReducedThreshold === rules.bituachLeumi.reducedThreshold
      ? {}
      : { employeeReducedThreshold: bands.employeeReducedThreshold }),
    ...(bands.employerReducedThreshold === rules.bituachLeumi.reducedThreshold
      ? {}
      : { employerReducedThreshold: bands.employerReducedThreshold }),
    ...(days === 0 ? { worked: false } : {}),
  });
  const next: YtdState = {
    taxYear: year,
    lastMonth: month,
    payslips: ytd.payslips + 1,
    gross: roundTo(ytd.gross + gross, 2),
    taxableIncome: roundTo(ytdTaxable, 2),
    insurableIncome: roundTo(ytd.insurableIncome + insurableIncome, 2),
    reserveDutyPay: roundTo(ytdReserve, 2),
    coordinationIncome: roundTo(ytdCoordIncome, 2),
    coordinationTax: roundTo(ytdCoordTax, 2),
    incomeTax: roundTo(ytd.incomeTax + incomeTax, 2),
    personalCredit: ytdPersonalCredit,
    creditPointsApplied: roundTo(ytd.creditPointsApplied + points, 4),
    pensionEmployee: roundTo(ytdPensionEmployee, 2),
    pensionEmployer: roundTo(ytd.pensionEmployer + (pension?.employer ?? 0), 2),
    severance: roundTo(ytd.severance + (pension?.severance ?? 0), 2),
    disability: roundTo(ytd.disability + (pension?.disability ?? 0), 2),
    pensionableWage: roundTo(ytdPensionWage, 2),
    trainingFundEmployee: roundTo(ytd.trainingFundEmployee + tfEmployee, 2),
    trainingFundEmployer: roundTo(ytd.trainingFundEmployer + (trainingFund?.employer ?? 0), 2),
    trainingFundWage: roundTo(ytd.trainingFundWage + tfWage, 2),
    nationalInsurance: roundTo(ytd.nationalInsurance + bl.nationalInsurance, 2),
    health: roundTo(ytd.health + bl.health, 2),
    employerNationalInsurance: roundTo(ytd.employerNationalInsurance + bl.employer, 2),
    excess: { trainingFund: tf.state, employerPension: ep.state, severance: sev.state },
    blRecentMonths: trimBlHistory(blRecent, addMonths(month, 1)),
  };

  return {
    employeeId: employee.id,
    month,
    rulesVersion: RULES_VERSION,
    ...(rules.fallbackFromYear ? { rulesFallbackFromYear: rules.fallbackFromYear } : {}),
    earnings,
    benefits: benefitLines,
    deductions,
    employerContributions,
    gross,
    taxableIncome,
    insurableIncome,
    reserveDutyPay,
    pensionableWage: pensionWage,
    trainingFundWage: tfWage,
    imputed: {
      benefits: benefitsValue,
      trainingFund: tf.benefit,
      employerPension: ep.benefit,
      severance: sev.benefit,
    },
    creditPoints: {
      points,
      value: roundTo(personalCreditMonth, 2),
      ...(entitlement === undefined ? {} : { entitlement }),
    },
    incomeTax: {
      amount: incomeTax,
      method,
      monthsCounted: method === 'cumulative' ? k : 1,
      ytdTax: tax.ytdTax,
      beforeCredits: roundTo(tax.beforeCredits, 2),
      personalCredit: roundTo(method === 'cumulative' ? ytdPersonalCredit : personalCreditMonth, 2),
      pensionCredit: roundTo(pensionCreditUsed, 2),
      otherCredits: roundTo(otherCredits, 2),
      surtax: roundTo(tax.surtax, 2),
      marginalRate: tax.marginalRate,
    },
    bituachLeumi: {
      category,
      form102Column: form102Column(category),
      employeeReducedThreshold: roundTo(bands.employeeReducedThreshold, 2),
      employerReducedThreshold: roundTo(bands.employerReducedThreshold, 2),
      insurableThisMonth,
      nationalInsurance: bl.nationalInsurance,
      health: bl.health,
      employer: bl.employer,
      attributions: earlier.map(a => ({ month: a.month, amount: roundTo(a.amount, 2) })),
      earlierMonthsContributions: earlierRaw.raw.employeeTotal + earlierRaw.raw.employer,
      insurableRegular,
      additionalPayments: additionalTotal,
      additionalReducedBandWages: roundTo(additionalReducedBandWages, 2),
      additionalContributions: additionalRaw.employeeTotal + additionalRaw.employer,
      additionalHealth: additionalRaw.health,
    },
    pension: {
      wage: pensionWage,
      employee: pensionEmployee,
      employer: pension?.employer ?? 0,
      severance: pension?.severance ?? 0,
      disability: pension?.disability ?? 0,
      ...(pension?.fundId ? { fundId: pension.fundId } : {}),
    },
    trainingFund: {
      wage: tfWage,
      employee: tfEmployee,
      employer: trainingFund?.employer ?? 0,
      ...(trainingFund?.fundId ? { fundId: trainingFund.fundId } : {}),
    },
    voluntaryDeductions: voluntary,
    reimbursements,
    mandatoryDeductions,
    netSalary,
    netToPay,
    employerCost,
    warnings,
    ytd: next,
  };
}

/** Runs consecutive months for one employee, carrying the year-to-date state. */
export function calculateMonths(inputs: PayslipInput[], initial?: YtdState): PayslipResult[] {
  const results: PayslipResult[] = [];
  let ytd = initial;
  for (const input of [...inputs].sort((a, b) => a.month.localeCompare(b.month))) {
    const r = calculatePayslip({ ...input, ytd: input.ytd ?? ytd });
    results.push(r);
    ytd = r.ytd;
  }
  return results;
}
