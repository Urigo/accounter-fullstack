import {
  formatAddress,
  fullName,
  validateAddress,
  validateEmployer,
  type Address,
  type EmployerDetails,
} from '../common.js';
import { date, money, percent, plainNumber } from '../format.js';
import { FormPdf, GENERATED_NOTE, type TableCell } from '../pdf/document.js';
import { Validator } from '../validate.js';

/**
 * Part א (payments) of Form 106. Amounts in shekels. Keys follow the lines of the Tax Authority's
 * form, numbered here as in the edition of 12.2026. `form106PaymentLines` gives the lines of a tax
 * year's form with their field codes.
 */
export interface Form106Payments {
  /**
   * 1. Salary and other payments taxed at regular rates. Code 158/172. After the expenses of part
   * ד, and without industrial shift pay (line 2).
   */
  taxableSalary?: number;
  /** 1.1 Salary for training-fund (קרן השתלמות) deposits. Code 218/219. */
  trainingFundSalary?: number;
  trainingFundEmployerRatePercent?: number;
  trainingFundEmployerAmount?: number;
  /** Taxable excess of the employer's training-fund deposits (included in line 1). */
  trainingFundTaxableExcess?: number;
  /** 1.2 Salary for pension (קצבה) deposits. */
  pensionSalary?: number;
  pensionEmployerRatePercent?: number;
  /** Employer contribution to the benefits (תגמולים) component. */
  pensionEmployerAmount?: number;
  pensionTaxableExcess?: number;
  /** 1.3 Salary for severance deposits. */
  severanceSalary?: number;
  severanceEmployerAmount?: number;
  severanceTaxablePart?: number;
  /** 1.4 Severance top-up (השלמת התחייבות לפיצויים). */
  severanceTopUpAmount?: number;
  severanceTopUpTaxablePart?: number;
  /** Total employer contributions to pension funds, severance included, disability excluded. Code 248/249. */
  employerPensionContributionsTotal?: number;
  /** "הכנסה מבוטחת" (insured income). Code 244/245. */
  insuredIncome?: number;
  /** 1.5 Expense reimbursement (included in line 1). */
  expenseReimbursement?: number;
  /** 1.6 Overtime / special effort (included in line 1). */
  overtime?: number;
  /** 1.7 Car benefit (included in line 1). */
  carBenefit?: number;
  /** 1.8 Section 102, work-income track (included in line 1). */
  section102WorkIncome?: number;
  /** 1.9 Section 102, capital track: the benefit taxed as work income (included in line 1). */
  section102CapitalTrack?: number;
  /** 1.10 Loss-of-work-capacity insurance paid by the employer. */
  disabilityInsuranceEmployer?: number;
  disabilityInsuranceTaxablePart?: number;
  disabilityInsuranceEmployee?: number;
  /** 1.11 "Special salary" to a soldier, section 11(ג). Code 197/198. */
  soldierSpecialSalary?: number;
  section11Credit?: number;
  /** 1.12 Eilat resident: income from personal exertion produced in Eilat. Code 139/183. */
  eilatIncome?: number;
  /** 2. Industrial shift pay. Code 068/069. */
  industrialShiftPay?: number;
  /** 3. Pension (קצבה): exempt part (209) and taxable part (258/272). */
  pensionExemptPercent?: number;
  pensionExempt?: number;
  pensionTaxable?: number;
  /** 4. Survivors' pension: exempt (209) / taxable (258/272). */
  survivorsPensionExempt?: number;
  survivorsPensionTaxable?: number;
  /** 5. Retirement or death grants: exempt (209) / taxable (258/272). */
  retirementGrantExempt?: number;
  retirementGrantTaxable?: number;
  /** 6. Income after death and taxable death grant (40%). Code 214/314. */
  incomeAfterDeath?: number;
  taxableDeathGrant?: number;
  /** 7. Income exempt under section 9(5). Code 109/309. */
  exemptSection9_5?: number;
  /**
   * 8. Income exempt under section 2(2), of a new immigrant or a veteran returning resident. Not
   * part of line 1. Code 039/047. From tax year 2026.
   */
  exemptSection2_2?: number;
  /** 9. Other exempt payment (line 8 until 2025). Code 209. */
  otherExempt?: number;
}

/** Part ב (deductions). Amounts in shekels, apart from the days of reserve duty. */
export interface Form106Deductions {
  /** 14. Income tax withheld (line 13 until 2025). Code 042. */
  incomeTaxWithheld: number;
  /** 15. Deductions approved by the assessing officer (line 14 until 2025). */
  approvedDeductions?: number;
  /** 16. Self-employed member pension, deduction (section 47; line 15 until 2025). Code 135/180. */
  selfEmployedPensionDeduction?: number;
  /** Self-employed member pension, credit (section 45א(ה)). Code 268/269. */
  selfEmployedPensionCredit?: number;
  /** Life insurance. Code 036/081. */
  lifeInsurance?: number;
  /** Survivors' pension insurance. Code 140/240. */
  survivorsInsurance?: number;
  /** Employee pension contribution as "עמית שכיר". Code 045/086. */
  employeePensionContribution?: number;
  /** Union dues. Line 1 is after the half of them that is deductible. */
  unionDues?: number;
  /** Professional liability insurance deducted from salary. Line 1 is after it. */
  professionalLiabilityInsurance?: number;
  /** Donations to public institutions (section 46). Code 037/237. */
  donations?: number;
  /**
   * The number of days of reserve duty in the year before, which gives a combat soldier credit
   * points (section 39ב). Code 003/027. From tax year 2026.
   */
  reserveDaysPreviousYear?: number;
  /** Recuperation-day price deducted from salary. Code 011/012. Until tax year 2025. */
  recuperationReduction?: number;
  /** Temporary-order salary cut. Code 011/012. */
  temporarySalaryCut?: number;
  /** Bituach Leumi deducted from the employee, health tax excluded. */
  nationalInsurance?: number;
  /** Bituach Leumi deducted from a pensioner. Code 030/089. */
  pensionerNationalInsurance?: number;
  /** Health tax (מס בריאות) deducted. */
  healthInsurance?: number;
}

export interface Form106Data {
  taxYear: number;
  employer: EmployerDetails;
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    address?: Address;
    /** Kibbutz or cooperative moshav member. */
    kibbutzMember?: boolean;
  };
  /** Months (1–12) the employee worked in the tax year. */
  monthsWorked: number[];
  /** Amounts for the tax year itself. */
  payments: Form106Payments;
  /** Extra payments made this year for the previous year (second column). */
  previousYearPayments?: Form106Payments;
  deductions: Form106Deductions;
  previousYearDeductions?: Partial<Form106Deductions>;
  /** Part ג. */
  credits: {
    /** Number of credit points given, e.g. 2.25. */
    creditPoints: number;
    /** Other credits given by the employer, in shekels. */
    otherCredits?: number;
    /** Credits approved by the assessing officer, in shekels. */
    assessingOfficerCredits?: number;
  };
  /** Part ד: payments allowed as an expense to the employee, no tax withheld. */
  employerPaidExpenses?: { details: string; authority: string; amount: number; ceiling?: number }[];
  /** Who signs for the employer. The signature itself is left blank. */
  signer?: { name?: string; role?: string; date?: string };
}

interface Line<T> {
  number: string;
  label: string;
  code: string;
  key?: keyof T;
  /** What the line prints, when that is not the amount of `key`. */
  value?: (data: Partial<T> | undefined) => string;
  /** Included in line 1 (marked * on the form). */
  includedInLine1?: boolean;
  /**
   * The first and the last tax year whose form has the line. Statements of 2026 on follow the
   * edition of 12.2026. Those of earlier years stay on the edition of 1.2026 when they are printed
   * again: what the new one added is about benefits that began in 2026.
   */
  from?: number;
  until?: number;
}

/** A line that moved down by one in 2026, below the new line 8. */
const movedDown = <T>(number: number, line: Omit<Line<T>, 'number'>): Line<T>[] => [
  { ...line, number: String(number), until: 2025 },
  { ...line, number: String(number + 1), from: 2026 },
];

const PAYMENT_LINES: readonly Line<Form106Payments>[] = [
  {
    number: '1',
    label: 'משכורת ותשלומים אחרים החייבים בשיעורי מס רגילים',
    code: '158/172',
    key: 'taxableSalary',
  },
  {
    number: '1.1',
    label: 'משכורת לצורך הפקדות לקרן השתלמות',
    code: '218/219',
    key: 'trainingFundSalary',
  },
  {
    number: '',
    label: 'הפקדות המעסיק לקרן השתלמות (שיעור / סכום)',
    code: '',
    value: d => joinRate(d?.trainingFundEmployerRatePercent, d?.trainingFundEmployerAmount),
  },
  {
    number: '',
    label: 'מזה: חלק חייב בהפקדות המעסיק לקרן השתלמות',
    code: '',
    key: 'trainingFundTaxableExcess',
    includedInLine1: true,
  },
  { number: '1.2', label: 'משכורת לצורך הפקדות לקצבה', code: '', key: 'pensionSalary' },
  {
    number: '',
    label: 'הפקדות המעסיק לרכיב התגמולים (שיעור / סכום)',
    code: '',
    value: d => joinRate(d?.pensionEmployerRatePercent, d?.pensionEmployerAmount),
  },
  {
    number: '',
    label: 'מזה: חלק חייב בהפקדות המעסיק לקצבה',
    code: '',
    key: 'pensionTaxableExcess',
    includedInLine1: true,
  },
  { number: '1.3', label: 'משכורת לצורך הפקדות לפיצויים', code: '', key: 'severanceSalary' },
  {
    number: '',
    label: 'הפקדות המעסיק לרכיב הפיצויים / מזה חייב',
    code: '',
    value: d => joinPair(d?.severanceEmployerAmount, d?.severanceTaxablePart),
  },
  {
    number: '1.4',
    label: 'השלמת התחייבות לפיצויים / מזה חייב',
    code: '',
    value: d => joinPair(d?.severanceTopUpAmount, d?.severanceTopUpTaxablePart),
  },
  {
    number: '',
    label: 'סה"כ הפרשות המעסיק לקופות גמל לקצבה (כולל פיצויים)',
    code: '248/249',
    key: 'employerPensionContributionsTotal',
  },
  { number: '', label: 'סה"כ "הכנסה מבוטחת"', code: '244/245', key: 'insuredIncome' },
  {
    number: '1.5',
    label: 'החזר הוצאות',
    code: '',
    key: 'expenseReimbursement',
    includedInLine1: true,
  },
  {
    number: '1.6',
    label: 'שעות נוספות / מאמץ מיוחד',
    code: '',
    key: 'overtime',
    includedInLine1: true,
  },
  { number: '1.7', label: 'שווי שימוש ברכב', code: '', key: 'carBenefit', includedInLine1: true },
  {
    number: '1.8',
    label: 'סעיף 102 – מסלול הכנסת עבודה',
    code: '',
    key: 'section102WorkIncome',
    includedInLine1: true,
  },
  {
    number: '1.9',
    label: 'סעיף 102 – מסלול הוני',
    code: '',
    key: 'section102CapitalTrack',
    until: 2025,
  },
  {
    number: '1.9',
    label: 'סעיף 102 – מסלול הוני: ההטבה החייבת כהכנסת עבודה',
    code: '',
    key: 'section102CapitalTrack',
    includedInLine1: true,
    from: 2026,
  },
  {
    number: '1.10',
    label: 'ביטוח אובדן כושר עבודה: מעסיק / מזה חייב / עובד',
    code: '',
    value: d =>
      joinPair(
        d?.disabilityInsuranceEmployer,
        d?.disabilityInsuranceTaxablePart,
        d?.disabilityInsuranceEmployee,
      ),
  },
  {
    number: '1.11',
    label: '"משכורת מיוחדת" לחייל, סעיף 11(ג)',
    code: '197/198',
    key: 'soldierSpecialSalary',
    includedInLine1: true,
  },
  { number: '', label: 'סכום הזיכוי לפי סעיף 11(ג)', code: '', key: 'section11Credit' },
  {
    number: '1.12',
    label: 'לתושב אילת – הכנסה מיגיעה אישית שהופקה באילת',
    code: '139/183',
    key: 'eilatIncome',
  },
  { number: '2', label: 'שכר משמרות בתעשייה', code: '068/069', key: 'industrialShiftPay' },
  {
    number: '3',
    label: 'קצבה: פטור (שיעור / סכום)',
    code: '209',
    value: d => joinRate(d?.pensionExemptPercent, d?.pensionExempt),
  },
  { number: '', label: 'קצבה: חייב', code: '258/272', key: 'pensionTaxable' },
  {
    number: '4',
    label: 'קצבת שאירים: פטור / חייב',
    code: '209 / 258/272',
    value: d => joinPair(d?.survivorsPensionExempt, d?.survivorsPensionTaxable),
  },
  {
    number: '5',
    label: 'מענקים עקב פרישה / מוות: פטור / חייב',
    code: '209 / 258/272',
    value: d => joinPair(d?.retirementGrantExempt, d?.retirementGrantTaxable),
  },
  {
    number: '6',
    label: 'הכנסה לאחר פטירה / מענק מוות חייב (40%)',
    code: '214/314',
    value: d => joinPair(d?.incomeAfterDeath, d?.taxableDeathGrant),
  },
  { number: '7', label: 'הכנסה פטורה לפי סעיף 9(5)', code: '109/309', key: 'exemptSection9_5' },
  {
    number: '8',
    label: 'הכנסה פטורה לפי סעיף 2(2) מישראל לעולה חדש / תושב חוזר ותיק',
    code: '039/047',
    key: 'exemptSection2_2',
    from: 2026,
  },
  ...movedDown<Form106Payments>(8, {
    label: 'תשלום אחר פטור ממס',
    code: '209',
    key: 'otherExempt',
  }),
];

const DEDUCTION_LINES: readonly Line<Form106Deductions>[] = [
  ...movedDown<Form106Deductions>(13, {
    label: 'מס הכנסה שנוכה (כולל מס נוסף לפי סעיף 121ב)',
    code: '042',
    key: 'incomeTaxWithheld',
  }),
  ...movedDown<Form106Deductions>(14, {
    label: 'ניכויים שאושרו על ידי פקיד השומה',
    code: '',
    key: 'approvedDeductions',
  }),
  ...movedDown<Form106Deductions>(15, {
    label: 'קופת גמל לקצבה כעמית עצמאי – ניכוי (סעיף 47)',
    code: '135/180',
    key: 'selfEmployedPensionDeduction',
  }),
  {
    number: '',
    label: 'קופת גמל לקצבה כעמית עצמאי – זיכוי (סעיף 45א(ה))',
    code: '268/269',
    key: 'selfEmployedPensionCredit',
  },
  { number: '', label: 'ביטוח חיים', code: '036/081', key: 'lifeInsurance' },
  { number: '', label: 'ביטוח קצבת שאירים', code: '140/240', key: 'survivorsInsurance' },
  {
    number: '',
    label: 'קופת גמל לקצבה כעמית שכיר',
    code: '045/086',
    key: 'employeePensionContribution',
  },
  { number: '', label: 'דמי חבר בארגון עובדים', code: '', key: 'unionDues' },
  {
    number: '',
    label: 'ביטוח אחריות מקצועית שנוכה מהשכר',
    code: '',
    key: 'professionalLiabilityInsurance',
  },
  { number: '', label: 'תרומות למוסדות ציבור', code: '037/237', key: 'donations' },
  {
    number: '',
    label: 'מספר ימי מילואים בשנה הקודמת',
    code: '003/027',
    key: 'reserveDaysPreviousYear',
    value: d => plainNumber(d?.reserveDaysPreviousYear),
    from: 2026,
  },
  {
    number: '',
    label: 'מחיר יום הבראה שהופחת מהשכר',
    code: '011/012',
    key: 'recuperationReduction',
    until: 2025,
  },
  { number: '', label: 'הפחתת שכר בהוראת שעה', code: '011/012', key: 'temporarySalaryCut' },
  {
    number: '',
    label: 'ביטוח לאומי שנוכה מהעובד (ללא דמי בריאות)',
    code: '',
    key: 'nationalInsurance',
  },
  {
    number: '',
    label: 'ביטוח לאומי שנוכה מקצבה',
    code: '030/089',
    key: 'pensionerNationalInsurance',
  },
  { number: '', label: 'דמי ביטוח בריאות', code: '', key: 'healthInsurance' },
];

const linesOfYear = <T>(lines: readonly Line<T>[], taxYear: number): Line<T>[] =>
  lines.filter(
    ({ from, until }) =>
      (from === undefined || taxYear >= from) && (until === undefined || taxYear <= until),
  );

/**
 * The payment lines of a tax year's form, in its order, with their field codes (registered spouse
 * first).
 */
export const form106PaymentLines = (taxYear: number): readonly Line<Form106Payments>[] =>
  linesOfYear(PAYMENT_LINES, taxYear);

/** The deduction lines of a tax year's form, as `form106PaymentLines`. */
export const form106DeductionLines = (taxYear: number): readonly Line<Form106Deductions>[] =>
  linesOfYear(DEDUCTION_LINES, taxYear);

const printed = <T>({ key, value }: Line<T>, data: Partial<T> | undefined): string =>
  value ? value(data) : money(data?.[key!] as number | undefined);

function joinRate(rate: number | undefined, value: number | undefined): string {
  if (rate === undefined && value === undefined) return '';
  return [percent(rate), money(value)].filter(Boolean).join(' / ');
}

function joinPair(...values: (number | undefined)[]): string {
  if (values.every(value => value === undefined)) return '';
  return values.map(value => (value === undefined ? '—' : money(value))).join(' / ');
}

const PAYMENT_KEYS: readonly (keyof Form106Payments)[] = [
  'taxableSalary',
  'trainingFundSalary',
  'trainingFundEmployerAmount',
  'trainingFundTaxableExcess',
  'pensionSalary',
  'pensionEmployerAmount',
  'pensionTaxableExcess',
  'severanceSalary',
  'severanceEmployerAmount',
  'severanceTaxablePart',
  'severanceTopUpAmount',
  'severanceTopUpTaxablePart',
  'employerPensionContributionsTotal',
  'insuredIncome',
  'expenseReimbursement',
  'overtime',
  'carBenefit',
  'section102WorkIncome',
  'section102CapitalTrack',
  'disabilityInsuranceEmployer',
  'disabilityInsuranceTaxablePart',
  'disabilityInsuranceEmployee',
  'soldierSpecialSalary',
  'section11Credit',
  'eilatIncome',
  'industrialShiftPay',
  'pensionExempt',
  'pensionTaxable',
  'survivorsPensionExempt',
  'survivorsPensionTaxable',
  'retirementGrantExempt',
  'retirementGrantTaxable',
  'incomeAfterDeath',
  'taxableDeathGrant',
  'exemptSection9_5',
  'exemptSection2_2',
  'otherExempt',
];

/** Refuses an amount that the form of the year has no line for, which would go missing on the page. */
function checkHasLine<T>(
  v: Validator,
  lines: readonly Line<T>[],
  taxYear: number,
  data: Partial<T> | undefined,
  path: string,
): void {
  if (!Number.isInteger(taxYear)) return; // an issue of its own
  const ofYear = new Set(linesOfYear(lines, taxYear).map(line => line.key));
  for (const key of new Set(lines.map(line => line.key))) {
    if (key && data?.[key] && !ofYear.has(key))
      v.add(`${path}.${String(key)}`, `has no line on the form of ${taxYear}`);
  }
}

export function validateForm106(data: Form106Data): void {
  const v = new Validator('Form 106');
  if (!v.object(data, 'data')) v.done();
  v.year(data.taxYear, 'taxYear');
  validateEmployer(v, data.employer);
  if (v.object(data.employee, 'employee')) {
    v.israeliId(data.employee.id, 'employee.id');
    v.text(data.employee.firstName, 'employee.firstName');
    v.text(data.employee.lastName, 'employee.lastName');
    validateAddress(v, data.employee.address, 'employee.address');
  }
  if (!Array.isArray(data.monthsWorked) || data.monthsWorked.length === 0) {
    v.add('monthsWorked', 'must list at least one month (1-12)');
  } else {
    for (const [i, month] of data.monthsWorked.entries())
      v.integer(month, `monthsWorked[${i}]`, { min: 1, max: 12 });
    if (new Set(data.monthsWorked).size !== data.monthsWorked.length)
      v.add('monthsWorked', 'has a month twice');
  }
  for (const [name, payments] of [
    ['payments', data.payments],
    ['previousYearPayments', data.previousYearPayments],
  ] as const) {
    if (payments === undefined && name === 'previousYearPayments') continue;
    if (!v.object(payments, name)) continue;
    for (const key of PAYMENT_KEYS) v.amount(payments[key], `${name}.${key}`);
    v.percent(payments.trainingFundEmployerRatePercent, `${name}.trainingFundEmployerRatePercent`);
    v.percent(payments.pensionEmployerRatePercent, `${name}.pensionEmployerRatePercent`);
    v.percent(payments.pensionExemptPercent, `${name}.pensionExemptPercent`);
    checkHasLine(v, PAYMENT_LINES, data.taxYear, payments, name);
  }
  if (v.object(data.deductions, 'deductions')) {
    for (const { key } of form106DeductionLines(data.taxYear)) {
      const value = data.deductions[key!];
      if (key === 'reserveDaysPreviousYear') {
        v.integer(value, `deductions.${key}`, { required: false, max: 366 });
      } else {
        v.amount(value, `deductions.${key}`, { required: key === 'incomeTaxWithheld' });
      }
    }
    checkHasLine(v, DEDUCTION_LINES, data.taxYear, data.deductions, 'deductions');
  }
  checkHasLine(
    v,
    DEDUCTION_LINES,
    data.taxYear,
    data.previousYearDeductions,
    'previousYearDeductions',
  );
  if (v.object(data.credits, 'credits')) {
    v.amount(data.credits.creditPoints, 'credits.creditPoints', { required: true });
    v.amount(data.credits.otherCredits, 'credits.otherCredits');
    v.amount(data.credits.assessingOfficerCredits, 'credits.assessingOfficerCredits');
  }
  for (const [i, expense] of (data.employerPaidExpenses ?? []).entries()) {
    v.text(expense.details, `employerPaidExpenses[${i}].details`);
    v.amount(expense.amount, `employerPaidExpenses[${i}].amount`, { required: true });
  }
  v.done();
}

/** Renders Form 106 (annual statement of salary and deductions to the employee) as a PDF. */
export async function renderForm106(
  data: Form106Data,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const doc = await buildForm106(data, options);
  return doc.finish(GENERATED_NOTE);
}

/** @internal Lays out Form 106; exported for tests. */
export async function buildForm106(
  data: Form106Data,
  options: { creationDate?: Date } = {},
): Promise<FormPdf> {
  validateForm106(data);
  const employeeName = fullName(data.employee);
  const doc = await FormPdf.create({
    title: `טופס 106 – ${data.taxYear} – ${employeeName}`,
    subject: `Form 106 ${data.taxYear}`,
    keywords: ['106', String(data.taxYear), data.employee.id],
    author: data.employer.name,
    creationDate: options.creationDate,
  });
  doc.setContinuationTitle(`טופס 106 לשנת המס ${data.taxYear} – ${employeeName}`);
  doc.header({
    formNumber: '106',
    title: 'ריכוז שנתי של משכורת ושל ניכויים',
    subtitle: `לשנת המס ${data.taxYear} · טופס 106 · סכומים בשקלים`,
  });

  doc.section('', 'פרטי המעסיק');
  doc.fields([
    { label: 'שם המעסיק', value: data.employer.name, width: 2.2 },
    { label: 'מספר תיק ניכויים', value: data.employer.deductionFileNumber, width: 1.2 },
    { label: 'כתובת המעסיק', value: formatAddress(data.employer.address), width: 2.6 },
  ]);
  doc.spacer(4);
  doc.section('', 'פרטי העובד');
  doc.fields([
    { label: 'שם העובד', value: employeeName, width: 2 },
    { label: 'מספר זהות', value: data.employee.id, width: 1.2 },
    { label: 'כתובת העובד', value: formatAddress(data.employee.address), width: 2.6 },
    { label: 'חבר קיבוץ / מושב שיתופי', checked: !!data.employee.kibbutzMember, width: 1.5 },
  ]);
  doc.spacer(2);
  const months = new Set(data.monthsWorked);
  doc.fields(
    [
      { label: `חודשי עבודה (${months.size})`, value: '', width: 2.2, bold: true },
      ...Array.from({ length: 12 }, (_, i) => ({
        label: String(i + 1),
        checked: months.has(i + 1),
        width: 0.65,
      })),
    ],
    { height: 18 },
  );
  doc.spacer(6);

  const columns = [
    { header: 'סעיף', width: 0.55, align: 'center' as const },
    { header: 'פירוט', width: 5.2 },
    { header: 'קוד', width: 1.1, align: 'center' as const },
    { header: 'עבור שנה שוטפת', width: 1.9, align: 'left' as const },
    { header: 'תשלומים נוספים עבור שנה קודמת', width: 1.9, align: 'left' as const },
  ];
  doc.section('א', 'תשלומים', '* כלול בסעיף 1');
  doc.table(
    columns,
    form106PaymentLines(data.taxYear).map(line => [
      line.number,
      line.includedInLine1 ? `${line.label} *` : line.label,
      line.code,
      { text: printed(line, data.payments), bold: line.number === '1' },
      printed(line, data.previousYearPayments),
    ]),
  );
  doc.spacer(6);
  doc.section('ב', 'ניכויים');
  doc.table(
    columns,
    form106DeductionLines(data.taxYear).map(line => [
      line.number,
      line.label,
      line.code,
      { text: printed(line, data.deductions), bold: line.key === 'incomeTaxWithheld' },
      printed(line, data.previousYearDeductions),
    ]),
  );
  doc.spacer(6);
  doc.section('ג', 'זיכויים');
  // one lower until 2025, as the lines before them
  const [points, other, approved] = data.taxYear >= 2026 ? [17, 18, 19] : [16, 17, 18];
  doc.fields([
    {
      label: `${points}. מספר נקודות זיכוי שניתנו`,
      value: plainNumber(data.credits.creditPoints),
      valueAlign: 'left',
    },
    {
      label: `${other}. זיכויים אחרים שניתנו על ידי המעסיק`,
      value: money(data.credits.otherCredits),
      valueAlign: 'left',
    },
    {
      label: `${approved}. זיכויים שאושרו על ידי פקיד השומה`,
      value: money(data.credits.assessingOfficerCredits),
      valueAlign: 'left',
    },
  ]);
  doc.spacer(6);
  doc.section('ד', 'תשלומי מעסיק שהותרו כהוצאה לעובד ולא נוכה מהם מס');
  const expenses: TableCell[][] = (data.employerPaidExpenses ?? []).map(expense => [
    expense.details,
    expense.authority,
    money(expense.amount),
    money(expense.ceiling),
  ]);
  doc.table(
    [
      { header: 'פירוט התשלום', width: 3 },
      { header: 'תקנה / סעיף המתיר', width: 2.4 },
      { header: 'סכום ששולם בפועל', width: 1.6, align: 'left' },
      { header: 'תקרה מותרת', width: 1.6, align: 'left' },
    ],
    expenses,
    { emptyText: 'אין' },
  );
  doc.spacer(10);
  doc.section('', 'הצהרת המעסיק');
  doc.paragraph(
    'אני מצהיר/ה כי הפרטים בטופס זה נכונים ומלאים, ומתאימים לרישומי השכר של המעסיק לשנת המס.',
  );
  doc.spacer(4);
  doc.signatures(['שם החותם', 'תפקיד', 'תאריך', 'חתימה וחותמת'], {
    values: [data.signer?.name ?? '', data.signer?.role ?? '', date(data.signer?.date), ''],
  });
  return doc;
}
