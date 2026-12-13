import {
  formatAddress,
  fullName,
  MARITAL_STATUS_LABELS,
  sum,
  validateAddress,
  validateEmployer,
  type Address,
  type EmployerDetails,
  type IsoDate,
  type MaritalStatus,
  type YearMonth,
} from '../common.js';
import { date, hebrewMonth, money, percent, plainNumber, yearMonth } from '../format.js';
import { FormPdf, type TableCell } from '../pdf/document.js';
import { Validator } from '../validate.js';

export interface PayslipPayment {
  code?: string;
  description: string;
  /** Units: hours, days, or 1. */
  quantity?: number;
  /** Price per unit. */
  rate?: number;
  amount: number;
  /** When the payment belongs to another period (e.g. salary differences), that period. */
  forPeriod?: YearMonth;
  /** Value of a benefit in kind (car, phone…): taxed but not paid in cash. */
  benefitInKind?: boolean;
  /** Counted for pension and other social rights. */
  pensionable?: boolean;
}

export interface PayslipFundDeduction {
  description: string;
  fundName?: string;
  /** The salary the rate applies to. */
  basis?: number;
  ratePercent?: number;
  amount: number;
}

export interface PayslipBalance {
  previous: number;
  accrued: number;
  used: number;
  balance: number;
}

/**
 * Everything a payslip must show under the Wage Protection Law (חוק הגנת השכר), section 24 and
 * its schedule. Amounts in shekels.
 */
export interface PayslipData {
  period: YearMonth;
  paymentDate?: IsoDate;
  employer: EmployerDetails;
  employee: {
    id: string;
    firstName: string;
    lastName: string;
    employeeNumber?: string;
    address?: Address;
    startDate: IsoDate;
    /** Seniority in years (with the employer or at the workplace, whichever is higher). */
    seniorityYears?: number;
    jobTitle?: string;
    department?: string;
    /** Scope of position for a salaried employee. */
    jobPercent?: number;
    payBasis: 'monthly' | 'hourly' | 'daily';
    /** Grade and rank under a collective agreement, if any. */
    grade?: string;
    maritalStatus?: MaritalStatus;
  };
  work: {
    /** Working days at the workplace in the period. */
    workDaysInPeriod?: number;
    /** Working hours at the workplace in the period. */
    workHoursInPeriod?: number;
    daysWorked: number;
    hoursWorked?: number;
    /** The employee is exempt from the Hours of Work and Rest Law (no hours shown). */
    exemptFromHoursOfWorkLaw?: boolean;
    /** Value of one regular working hour. */
    hourlyValue?: number;
  };
  payments: PayslipPayment[];
  /** Must equal the sum of `payments`. */
  grossPay: number;
  deductions: {
    incomeTax: number;
    nationalInsurance: number;
    healthInsurance: number;
    funds?: PayslipFundDeduction[];
    other?: { description: string; amount: number }[];
  };
  /** Must equal gross minus every deduction. */
  netPay: number;
  /** Employer contributions not paid to the employee (pension, severance, training fund, NI…). */
  employerContributions?: PayslipFundDeduction[];
  bases: {
    taxableIncome: number;
    nationalInsuranceIncome: number;
    /** Total counted for pension and social rights. */
    pensionableIncome?: number;
  };
  /** Year-to-date totals, this month included. */
  yearToDate: {
    grossPay: number;
    taxableIncome: number;
    nationalInsuranceIncome: number;
    incomeTax: number;
    nationalInsurance: number;
    healthInsurance: number;
    netPay?: number;
  };
  balances?: { vacation?: PayslipBalance; sick?: PayslipBalance };
  tax: { creditPoints: number; creditPointValue?: number; marginalRatePercent: number };
  payment: {
    method: 'bank-transfer' | 'cheque' | 'cash' | 'third-party';
    bankName?: string;
    bank?: string;
    branch?: string;
    account?: string;
    /** For `third-party`: who pays. */
    payer?: string;
  };
  /** The minimum wage for the period, as the schedule requires. */
  minimumWage?: { monthly: number; hourly: number; youth?: string };
  notes?: string[];
}

export function payslipTotalDeductions(data: PayslipData): number {
  const d = data.deductions;
  return sum([
    d.incomeTax,
    d.nationalInsurance,
    d.healthInsurance,
    ...(d.funds ?? []).map(fund => fund.amount),
    ...(d.other ?? []).map(other => other.amount),
  ]);
}

export function validatePayslip(data: PayslipData): void {
  const v = new Validator('payslip');
  if (!v.object(data, 'data')) v.done();
  v.yearMonth(data.period, 'period');
  v.date(data.paymentDate, 'paymentDate', { required: false });
  validateEmployer(v, data.employer);
  const e = data.employee;
  if (v.object(e, 'employee')) {
    v.israeliId(e.id, 'employee.id');
    v.text(e.firstName, 'employee.firstName');
    v.text(e.lastName, 'employee.lastName');
    v.date(e.startDate, 'employee.startDate');
    validateAddress(v, e.address, 'employee.address');
    v.percent(e.jobPercent, 'employee.jobPercent');
    v.oneOf(e.payBasis, 'employee.payBasis', ['monthly', 'hourly', 'daily']);
  }
  if (v.object(data.work, 'work')) {
    v.amount(data.work.daysWorked, 'work.daysWorked', { required: true });
    v.amount(data.work.hoursWorked, 'work.hoursWorked');
    v.amount(data.work.hourlyValue, 'work.hourlyValue');
  }
  if (!Array.isArray(data.payments) || data.payments.length === 0) {
    v.add('payments', 'must list at least one payment');
  } else {
    for (const [i, payment] of data.payments.entries()) {
      v.text(payment.description, `payments[${i}].description`);
      v.amount(payment.amount, `payments[${i}].amount`, { required: true, allowNegative: true });
      v.yearMonth(payment.forPeriod, `payments[${i}].forPeriod`, { required: false });
    }
    v.amount(data.grossPay, 'grossPay', { required: true });
    v.sum(
      data.grossPay,
      sum(data.payments.map(payment => payment.amount)),
      'grossPay',
      'the payments',
    );
  }
  if (v.object(data.deductions, 'deductions')) {
    for (const key of ['incomeTax', 'nationalInsurance', 'healthInsurance'] as const) {
      v.amount(data.deductions[key], `deductions.${key}`, {
        required: true,
        allowNegative: key === 'incomeTax',
      });
    }
    for (const [i, fund] of (data.deductions.funds ?? []).entries()) {
      v.text(fund.description, `deductions.funds[${i}].description`);
      v.amount(fund.amount, `deductions.funds[${i}].amount`, { required: true });
      v.percent(fund.ratePercent, `deductions.funds[${i}].ratePercent`);
    }
    for (const [i, other] of (data.deductions.other ?? []).entries()) {
      v.text(other.description, `deductions.other[${i}].description`);
      v.amount(other.amount, `deductions.other[${i}].amount`, {
        required: true,
        allowNegative: true,
      });
    }
    v.amount(data.netPay, 'netPay', { required: true, allowNegative: true });
    if (typeof data.grossPay === 'number') {
      v.sum(
        data.netPay,
        sum([data.grossPay, -payslipTotalDeductions(data)]),
        'netPay',
        'gross pay minus deductions',
      );
    }
  }
  for (const [i, contribution] of (data.employerContributions ?? []).entries()) {
    v.text(contribution.description, `employerContributions[${i}].description`);
    v.amount(contribution.amount, `employerContributions[${i}].amount`, { required: true });
  }
  if (v.object(data.bases, 'bases')) {
    v.amount(data.bases.taxableIncome, 'bases.taxableIncome', {
      required: true,
      allowNegative: true,
    });
    v.amount(data.bases.nationalInsuranceIncome, 'bases.nationalInsuranceIncome', {
      required: true,
    });
  }
  if (v.object(data.yearToDate, 'yearToDate')) {
    for (const key of [
      'grossPay',
      'taxableIncome',
      'nationalInsuranceIncome',
      'incomeTax',
      'nationalInsurance',
      'healthInsurance',
    ] as const) {
      v.amount(data.yearToDate[key], `yearToDate.${key}`, { required: true, allowNegative: true });
    }
  }
  if (v.object(data.tax, 'tax')) {
    v.amount(data.tax.creditPoints, 'tax.creditPoints', { required: true });
    v.percent(data.tax.marginalRatePercent, 'tax.marginalRatePercent', { required: true });
  }
  if (v.object(data.payment, 'payment')) {
    v.oneOf(data.payment.method, 'payment.method', [
      'bank-transfer',
      'cheque',
      'cash',
      'third-party',
    ]);
    if (data.payment.method === 'bank-transfer') {
      v.digits(data.payment.bank, 'payment.bank', { min: 1, max: 3 });
      v.digits(data.payment.branch, 'payment.branch', { min: 1, max: 4 });
      v.text(data.payment.account, 'payment.account');
    }
  }
  v.done();
}

const PAY_BASIS: Record<PayslipData['employee']['payBasis'], string> = {
  monthly: 'חודשי',
  hourly: 'שעתי',
  daily: 'יומי',
};

/** Renders a payslip (תלוש שכר) as a PDF. */
export async function renderPayslip(
  data: PayslipData,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const doc = await buildPayslip(data, options);
  return doc.finish('תלוש זה הופק ממערכת השכר. בכל שאלה על פרטי התלוש יש לפנות למעסיק.');
}

/** @internal Lays out a payslip; exported for tests. */
export async function buildPayslip(
  data: PayslipData,
  options: { creationDate?: Date } = {},
): Promise<FormPdf> {
  validatePayslip(data);
  const e = data.employee;
  const name = fullName(e);
  const doc = await FormPdf.create({
    title: `תלוש שכר – ${data.period} – ${name}`,
    subject: `Payslip ${data.period}`,
    keywords: ['payslip', data.period, e.id],
    author: data.employer.name,
    creationDate: options.creationDate,
  });
  doc.setContinuationTitle(`תלוש שכר ${hebrewMonth(data.period)} – ${name}`);
  doc.header({
    formNumber: 'תלוש שכר',
    title: `תלוש שכר לחודש ${hebrewMonth(data.period)}`,
    subtitle: `לפי סעיף 24 לחוק הגנת השכר${data.paymentDate ? ` · תאריך תשלום ${date(data.paymentDate)}` : ''}`,
  });

  doc.section('', 'המעסיק');
  doc.fields([
    { label: 'שם המעסיק', value: data.employer.name, width: 2 },
    { label: 'ח.פ / ע.מ', value: data.employer.companyId, valueAlign: 'left' },
    { label: 'תיק ניכויים', value: data.employer.deductionFileNumber, valueAlign: 'left' },
    { label: 'כתובת מקום העבודה', value: formatAddress(data.employer.address), width: 2.4 },
  ]);
  doc.spacer(3);
  doc.section('', 'העובד/ת');
  doc.fields([
    { label: 'שם', value: name, width: 1.6 },
    { label: 'מספר זהות', value: e.id, valueAlign: 'left' },
    { label: 'מספר עובד', value: e.employeeNumber, valueAlign: 'left', width: 0.8 },
    { label: 'כתובת', value: formatAddress(e.address), width: 2.4 },
  ]);
  doc.fields([
    { label: 'תחילת עבודה', value: date(e.startDate), valueAlign: 'left' },
    { label: 'ותק (שנים)', value: plainNumber(e.seniorityYears), valueAlign: 'left', width: 0.8 },
    {
      label: 'תפקיד / מחלקה',
      value: [e.jobTitle, e.department].filter(Boolean).join(' / '),
      width: 1.8,
    },
    { label: 'היקף משרה', value: percent(e.jobPercent), valueAlign: 'left', width: 0.8 },
    { label: 'בסיס שכר', value: PAY_BASIS[e.payBasis], width: 0.8 },
    { label: 'דרגה', value: e.grade, width: 0.7 },
    {
      label: 'מצב משפחתי',
      value: e.maritalStatus ? MARITAL_STATUS_LABELS[e.maritalStatus] : '',
      width: 0.9,
    },
  ]);
  doc.fields([
    {
      label: 'ימי עבודה במקום העבודה',
      value: plainNumber(data.work.workDaysInPeriod),
      valueAlign: 'left',
    },
    {
      label: 'שעות עבודה במקום העבודה',
      value: plainNumber(data.work.workHoursInPeriod),
      valueAlign: 'left',
    },
    { label: 'ימים שעבד בפועל', value: plainNumber(data.work.daysWorked), valueAlign: 'left' },
    {
      label: 'שעות שעבד בפועל',
      value: data.work.exemptFromHoursOfWorkLaw
        ? 'פטור מחוק שעות עבודה'
        : plainNumber(data.work.hoursWorked),
      valueAlign: data.work.exemptFromHoursOfWorkLaw ? 'right' : 'left',
    },
    { label: 'ערך שעת עבודה רגילה', value: money(data.work.hourlyValue), valueAlign: 'left' },
  ]);
  doc.spacer(6);

  const d = data.deductions;
  const small = { fontSize: 7.5, rowHeight: 14 };
  const paymentNote = (payment: PayslipPayment) =>
    [
      payment.forPeriod ? `עבור ${yearMonth(payment.forPeriod)}` : '',
      payment.benefitInKind ? 'שווי' : '',
    ]
      .filter(Boolean)
      .join(', ');
  const fundLabel = (fund: PayslipFundDeduction) =>
    fund.fundName ? `${fund.description} (${fund.fundName})` : fund.description;
  const rows = Math.max(
    data.payments.length + 1,
    4 + (d.funds?.length ?? 0) + (d.other?.length ?? 0),
  );
  doc.columns(40 + rows * small.rowHeight, [
    () => {
      doc.section('', 'תשלומים');
      doc.table(
        [
          { header: 'סמל', width: 0.7, align: 'center' },
          { header: 'תיאור התשלום', width: 3.2 },
          { header: 'כמות', width: 0.9, align: 'left' },
          { header: 'תעריף', width: 1.3, align: 'left' },
          { header: 'סכום', width: 1.5, align: 'left' },
        ],
        data.payments.map(payment => {
          const note = paymentNote(payment);
          return [
            payment.code ?? '',
            note ? `${payment.description} (${note})` : payment.description,
            plainNumber(payment.quantity),
            money(payment.rate),
            money(payment.amount),
          ];
        }),
        { ...small, footerRows: [['', 'סה"כ תשלומים (ברוטו)', '', '', money(data.grossPay)]] },
      );
    },
    () => {
      doc.section('', 'ניכויים');
      doc.table(
        [
          { header: 'ניכוי', width: 4.4 },
          { header: 'בסיס', width: 1.4, align: 'left' },
          { header: 'שיעור', width: 0.8, align: 'left' },
          { header: 'סכום', width: 1.4, align: 'left' },
        ],
        [
          ['מס הכנסה', money(data.bases.taxableIncome), '', money(d.incomeTax)],
          [
            'ביטוח לאומי',
            money(data.bases.nationalInsuranceIncome),
            '',
            money(d.nationalInsurance),
          ],
          ['ביטוח בריאות', money(data.bases.nationalInsuranceIncome), '', money(d.healthInsurance)],
          ...(d.funds ?? []).map(fund => [
            fundLabel(fund),
            money(fund.basis),
            percent(fund.ratePercent),
            money(fund.amount),
          ]),
          ...(d.other ?? []).map(other => [other.description, '', '', money(other.amount)]),
        ],
        { ...small, footerRows: [['סה"כ ניכויים', '', '', money(payslipTotalDeductions(data))]] },
      );
    },
  ]);
  doc.spacer(5);
  doc.fields(
    [
      { label: 'שכר ברוטו', value: money(data.grossPay), valueAlign: 'left' },
      { label: 'סה"כ ניכויים', value: money(payslipTotalDeductions(data)), valueAlign: 'left' },
      { label: 'שכר נטו לתשלום', value: money(data.netPay), valueAlign: 'left', bold: true },
    ],
    { height: 28 },
  );
  doc.spacer(5);

  const ytd = data.yearToDate;
  const contributions = data.employerContributions ?? [];
  doc.columns(40 + Math.max(contributions.length + 2, 8) * small.rowHeight, [
    () => {
      doc.section('', 'הפרשות המעסיק (שאינן משולמות לעובד)');
      doc.table(
        [
          { header: 'הפרשה', width: 4.4 },
          { header: 'בסיס', width: 1.4, align: 'left' },
          { header: 'שיעור', width: 0.8, align: 'left' },
          { header: 'סכום', width: 1.4, align: 'left' },
        ],
        contributions.map(contribution => [
          fundLabel(contribution),
          money(contribution.basis),
          percent(contribution.ratePercent),
          money(contribution.amount),
        ]),
        {
          ...small,
          emptyText: 'אין',
          footerRows: [['סה"כ הפרשות מעסיק', '', '', money(sum(contributions.map(c => c.amount)))]],
        },
      );
    },
    () => {
      doc.section('', 'נתונים מצטברים מתחילת השנה');
      doc.table(
        [
          { header: 'פירוט', width: 3 },
          { header: 'החודש', width: 1.5, align: 'left' },
          { header: 'מתחילת השנה', width: 1.5, align: 'left' },
        ],
        [
          ['ברוטו', money(data.grossPay), money(ytd.grossPay)],
          ['הכנסה חייבת במס', money(data.bases.taxableIncome), money(ytd.taxableIncome)],
          [
            'הכנסה חייבת בביטוח לאומי',
            money(data.bases.nationalInsuranceIncome),
            money(ytd.nationalInsuranceIncome),
          ],
          ['שכר לזכויות סוציאליות (פנסיה)', money(data.bases.pensionableIncome), ''],
          ['מס הכנסה', money(d.incomeTax), money(ytd.incomeTax)],
          ['ביטוח לאומי', money(d.nationalInsurance), money(ytd.nationalInsurance)],
          ['ביטוח בריאות', money(d.healthInsurance), money(ytd.healthInsurance)],
          ['נטו', money(data.netPay), money(ytd.netPay)],
        ],
        small,
      );
    },
  ]);
  doc.spacer(5);
  doc.section('', 'יתרות, מס ואמצעי תשלום');
  const balanceRow = (label: string, balance?: PayslipBalance): TableCell[] =>
    balance
      ? [
          label,
          plainNumber(balance.previous),
          plainNumber(balance.accrued),
          plainNumber(balance.used),
          { text: plainNumber(balance.balance), bold: true },
        ]
      : [label, '', '', '', ''];
  doc.table(
    [
      { header: 'ימים', width: 2 },
      { header: 'יתרה קודמת', width: 1.2, align: 'left' },
      { header: 'צבירה', width: 1.2, align: 'left' },
      { header: 'ניצול', width: 1.2, align: 'left' },
      { header: 'יתרה', width: 1.2, align: 'left' },
    ],
    [balanceRow('חופשה', data.balances?.vacation), balanceRow('מחלה', data.balances?.sick)],
  );
  doc.spacer(4);
  const p = data.payment;
  const method =
    p.method === 'bank-transfer'
      ? `העברה לחשבון ${[p.bankName, p.bank && `בנק ${p.bank}`, p.branch && `סניף ${p.branch}`, p.account && `חשבון ${p.account}`].filter(Boolean).join(', ')}`
      : p.method === 'cheque'
        ? 'המחאה'
        : p.method === 'cash'
          ? 'מזומן'
          : `באמצעות ${p.payer ?? 'צד שלישי'}`;
  doc.fields([
    {
      label: 'נקודות זיכוי',
      value: plainNumber(data.tax.creditPoints),
      valueAlign: 'left',
      width: 0.8,
    },
    {
      label: 'ערך נקודת זיכוי',
      value: money(data.tax.creditPointValue),
      valueAlign: 'left',
      width: 0.8,
    },
    {
      label: 'שיעור מס שולי',
      value: percent(data.tax.marginalRatePercent),
      valueAlign: 'left',
      width: 0.8,
    },
    { label: 'אמצעי תשלום', value: method, width: 3.2 },
  ]);
  if (data.minimumWage) {
    doc.fields([
      {
        label: 'שכר מינימום לתקופה',
        value: `חודשי ${money(data.minimumWage.monthly)} · שעתי ${money(data.minimumWage.hourly)}${data.minimumWage.youth ? ` · נוער: ${data.minimumWage.youth}` : ''}`,
      },
    ]);
  }
  for (const note of data.notes ?? []) doc.paragraph(note, { size: 8 });
  return doc;
}
