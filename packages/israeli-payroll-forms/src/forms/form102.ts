import { PDFDocument } from 'pdf-lib';
import {
  formatAddress,
  sum,
  validateEmployer,
  type EmployerDetails,
  type YearMonth,
} from '../common.js';
import { hebrewMonth, money, percent } from '../format.js';
import { FormPdf, GENERATED_NOTE } from '../pdf/document.js';
import { Validator } from '../validate.js';

/**
 * One Bituach Leumi column of Form 102 (טור). Amounts in shekels.
 *
 * - טור 1 `regular`: Israeli-resident employees from 18 to retirement age.
 * - טור 2 `controllingShareholders`: controlling shareholders of a closely held company (18 to
 *   retirement age).
 * - טור 3 `other`: everyone else (under 18, over retirement age, exempt, etc.).
 */
export interface Form102NationalInsuranceColumn {
  /** Number of employees (row א). */
  employees: number;
  /** Total wages including benefits and wages above the maximum (row ב). */
  totalWages: number;
  /** Wages charged at the reduced rate, up to the reduced-rate threshold. */
  reducedRateWages: number;
  /** Wages charged at the full rate, from the threshold up to the maximum insurable income. */
  fullRateWages?: number;
  /** Wages above the maximum insurable income (no contributions). */
  aboveMaximumWages?: number;
  /** National insurance contributions, employee plus employer. */
  nationalInsurance: number;
  /** Health insurance contributions. */
  healthInsurance: number;
  /** טור 1 only: employees whose income is up to the reduced-rate threshold. */
  employeesUpToThreshold?: number;
}

export interface Form102Data {
  month: YearMonth;
  /**
   * Report code: 01 current, 02 additional, 03 wage differences and additional payments
   * (convalescence pay, bonuses: reported apart from the month's pay, spread under regulation 5),
   * 04 contribution adjustment, 05 no employment, 08 correction, 09 file closure, 12 payment only.
   */
  reportCode?: '01' | '02' | '03' | '04' | '05' | '08' | '09' | '12';
  employer: EmployerDetails & {
    /** Bituach Leumi employer file number, when it differs from the deduction file. */
    nationalInsuranceFileNumber?: string;
  };
  nationalInsurance: {
    regular: Form102NationalInsuranceColumn;
    controllingShareholders?: Form102NationalInsuranceColumn;
    other?: Form102NationalInsuranceColumn;
  };
  /** The back of the form: controlling shareholders listed one by one. */
  controllingShareholders?: {
    id: string;
    name: string;
    birthYear: number;
    jobPercent: number;
    secondJob?: boolean;
    workDays: number;
    wages: number;
    deductedNationalInsuranceAndHealth: number;
  }[];
  /**
   * Income tax withheld. Required, except on a report of additional payments (code 03), which is
   * Bituach Leumi's only: the month's tax is on the regular report.
   */
  incomeTax?: {
    /** Employees paid this month. */
    employees: number;
    /** Total salary, including salary from which no tax was withheld. */
    totalWages: number;
    /** Income tax withheld from salaries. */
    taxWithheld: number;
    /** Payments other than salary (type 06): recipients, amount, withholding. */
    otherPayments?: { recipients: number; amount: number; taxWithheld: number };
  };
}

type ColumnKey = 'regular' | 'controllingShareholders' | 'other';
const COLUMN_KEYS: ColumnKey[] = ['regular', 'controllingShareholders', 'other'];

export function validateForm102(data: Form102Data): void {
  const v = new Validator('Form 102');
  if (!v.object(data, 'data')) v.done();
  v.yearMonth(data.month, 'month');
  v.oneOf(data.reportCode, 'reportCode', ['01', '02', '03', '04', '05', '08', '09', '12'], {
    required: false,
  });
  validateEmployer(v, data.employer);
  v.digits(
    data.employer?.nationalInsuranceFileNumber,
    'employer.nationalInsuranceFileNumber',
    { min: 9, max: 11 },
    { required: false },
  );
  if (v.object(data.nationalInsurance, 'nationalInsurance')) {
    if (!data.nationalInsurance.regular) v.add('nationalInsurance.regular', 'is required (טור 1)');
    for (const key of COLUMN_KEYS) {
      const column = data.nationalInsurance[key];
      if (!column) continue;
      const path = `nationalInsurance.${key}`;
      v.integer(column.employees, `${path}.employees`);
      for (const field of [
        'totalWages',
        'reducedRateWages',
        'nationalInsurance',
        'healthInsurance',
      ] as const) {
        v.amount(column[field], `${path}.${field}`, { required: true });
      }
      v.amount(column.fullRateWages, `${path}.fullRateWages`);
      v.amount(column.aboveMaximumWages, `${path}.aboveMaximumWages`);
      v.integer(column.employeesUpToThreshold, `${path}.employeesUpToThreshold`, {
        required: false,
      });
      if (column.fullRateWages !== undefined) {
        v.sum(
          column.totalWages,
          sum([column.reducedRateWages, column.fullRateWages, column.aboveMaximumWages]),
          `${path}.totalWages`,
          'reduced-rate, full-rate and above-maximum wages',
        );
      }
    }
  }
  for (const [i, holder] of (data.controllingShareholders ?? []).entries()) {
    const path = `controllingShareholders[${i}]`;
    v.israeliId(holder.id, `${path}.id`);
    v.text(holder.name, `${path}.name`);
    v.integer(holder.birthYear, `${path}.birthYear`, { min: 1900, max: 2099 });
    v.percent(holder.jobPercent, `${path}.jobPercent`, { required: true });
    v.integer(holder.workDays, `${path}.workDays`, { max: 31 });
    v.amount(holder.wages, `${path}.wages`, { required: true });
    v.amount(
      holder.deductedNationalInsuranceAndHealth,
      `${path}.deductedNationalInsuranceAndHealth`,
      { required: true },
    );
  }
  if (data.reportCode === '03' && data.incomeTax === undefined) {
    // Bituach Leumi only
  } else if (v.object(data.incomeTax, 'incomeTax')) {
    v.integer(data.incomeTax.employees, 'incomeTax.employees');
    v.amount(data.incomeTax.totalWages, 'incomeTax.totalWages', { required: true });
    v.amount(data.incomeTax.taxWithheld, 'incomeTax.taxWithheld', { required: true });
    const other = data.incomeTax.otherPayments;
    if (other) {
      v.integer(other.recipients, 'incomeTax.otherPayments.recipients');
      v.amount(other.amount, 'incomeTax.otherPayments.amount', { required: true });
      v.amount(other.taxWithheld, 'incomeTax.otherPayments.taxWithheld', { required: true });
    }
  }
  v.done();
}

/** Totals of a Form 102, as printed on it. */
export function form102Totals(data: Form102Data): {
  nationalInsurance: number;
  healthInsurance: number;
  bituachLeumiTotal: number;
  incomeTax: number;
  total: number;
} {
  const columns = COLUMN_KEYS.map(key => data.nationalInsurance[key]).filter(
    Boolean,
  ) as Form102NationalInsuranceColumn[];
  const nationalInsurance = sum(columns.map(column => column.nationalInsurance));
  const healthInsurance = sum(columns.map(column => column.healthInsurance));
  const incomeTax = sum([data.incomeTax?.taxWithheld, data.incomeTax?.otherPayments?.taxWithheld]);
  const bituachLeumiTotal = sum([nationalInsurance, healthInsurance]);
  return {
    nationalInsurance,
    healthInsurance,
    bituachLeumiTotal,
    incomeTax,
    total: sum([bituachLeumiTotal, incomeTax]),
  };
}

/** Renders a Form 102 monthly summary (Bituach Leumi and income-tax withholding) as a PDF. */
export async function renderForm102(
  data: Form102Data,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const doc = await buildForm102(data, options);
  return doc.finish(GENERATED_NOTE);
}

/**
 * Renders a month's Form 102 reports in one PDF, one after the other: the regular report (code 01)
 * and, in a month with additional payments, the report of those payments (code 03).
 */
export async function renderForm102Reports(
  reports: readonly Form102Data[],
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  if (reports.length === 1) return renderForm102(reports[0], options);
  const rendered = await Promise.all(reports.map(report => renderForm102(report, options)));
  const merged = await PDFDocument.create();
  for (const bytes of rendered) {
    const part = await PDFDocument.load(bytes);
    if (merged.getPageCount() === 0) {
      merged.setTitle(part.getTitle() ?? '');
      merged.setSubject(part.getSubject() ?? '');
      merged.setAuthor(part.getAuthor() ?? '');
      merged.setKeywords((part.getKeywords() ?? '').split(' ').filter(Boolean));
      if (options.creationDate) merged.setCreationDate(options.creationDate);
    }
    const pages = await merged.copyPages(part, part.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }
  return merged.save();
}

/** @internal Lays out Form 102; exported for tests. */
export async function buildForm102(
  data: Form102Data,
  options: { creationDate?: Date } = {},
): Promise<FormPdf> {
  validateForm102(data);
  const doc = await FormPdf.create({
    title: `טופס 102 – ${data.month} – ${data.employer.name}`,
    subject: `Form 102 ${data.month}`,
    keywords: ['102', data.month, data.employer.deductionFileNumber],
    author: data.employer.name,
    creationDate: options.creationDate,
  });
  doc.setContinuationTitle(`טופס 102 – ${hebrewMonth(data.month)}`);
  doc.header({
    formNumber: '102',
    title:
      data.reportCode === '03'
        ? 'דיווח על הפרשי שכר ותשלומים נוספים'
        : 'דיווח חודשי על ניכויים ממשכורת',
    subtitle: data.incomeTax
      ? `ביטוח לאומי, ביטוח בריאות ומס הכנסה · חודש ${hebrewMonth(data.month)}`
      : `ביטוח לאומי וביטוח בריאות · חודש ${hebrewMonth(data.month)}`,
  });

  doc.section('', 'פרטי המעסיק והדיווח');
  doc.fields([
    { label: 'שם המעסיק', value: data.employer.name, width: 2 },
    { label: 'מספר תיק ניכויים', value: data.employer.deductionFileNumber, valueAlign: 'left' },
    {
      label: 'תיק ביטוח לאומי',
      value: data.employer.nationalInsuranceFileNumber ?? data.employer.deductionFileNumber,
      valueAlign: 'left',
    },
    { label: 'חודש הדיווח', value: data.month.split('-').reverse().join('/'), valueAlign: 'left' },
    { label: 'קוד דיווח', value: data.reportCode ?? '01', valueAlign: 'center', width: 0.7 },
  ]);
  doc.fields([{ label: 'כתובת', value: formatAddress(data.employer.address) }]);
  doc.spacer(6);

  const ni = data.nationalInsurance;
  const columns = COLUMN_KEYS.map(key => ni[key]);
  const cell = (
    pick: (column: Form102NationalInsuranceColumn) => number | undefined,
    format: (n: number) => string = money,
  ) => {
    const values = columns.map(column => (column ? pick(column) : undefined));
    const present = values.filter((value): value is number => value !== undefined);
    return [
      ...values.map(value => (value === undefined ? '' : format(value))),
      present.length ? format(sum(present)) : '',
    ];
  };
  const count = (n: number) => String(n);
  doc.section('א', 'ריכוז שכר ודמי ביטוח – המוסד לביטוח לאומי');
  doc.table(
    [
      { header: 'שורה', width: 0.6, align: 'center' },
      { header: 'פירוט', width: 3.4 },
      { header: 'טור 1 – עובדים', width: 1.5, align: 'left' },
      { header: 'טור 2 – בעלי שליטה', width: 1.5, align: 'left' },
      { header: 'טור 3 – אחרים', width: 1.5, align: 'left' },
      { header: 'סה"כ', width: 1.5, align: 'left' },
    ],
    [
      ['א', 'מספר עובדים', ...cell(c => c.employees, count)],
      ['ב', 'שכר כולל (כולל שווי והכנסה מעל המקסימום)', ...cell(c => c.totalWages)],
      ['ג', 'שכר בשיעור מופחת', ...cell(c => c.reducedRateWages)],
      ['ד', 'שכר בשיעור מלא', ...cell(c => c.fullRateWages)],
      ['ה', 'שכר מעל ההכנסה המרבית', ...cell(c => c.aboveMaximumWages)],
      ['ו', 'דמי ביטוח לאומי (עובד ומעסיק)', ...cell(c => c.nationalInsurance)],
      ['ז', 'דמי ביטוח בריאות', ...cell(c => c.healthInsurance)],
      [
        { text: 'ח', bold: true },
        { text: 'סה"כ דמי ביטוח לתשלום', bold: true },
        ...cell(c => sum([c.nationalInsurance, c.healthInsurance])).map(text => ({
          text,
          bold: true,
        })),
      ],
      [
        'ט',
        'עובדים בטור 1 שהכנסתם עד המדרגה המופחתת',
        ...cell(c => c.employeesUpToThreshold, count),
      ],
    ],
  );
  doc.spacer(6);

  if (data.controllingShareholders?.length) {
    doc.section('ב', 'פירוט בעלי שליטה (גב הטופס)');
    doc.table(
      [
        { header: 'מספר זהות', width: 1.3, align: 'center' },
        { header: 'שם', width: 2.2 },
        { header: 'שנת לידה', width: 0.9, align: 'center' },
        { header: 'חלקיות משרה', width: 0.9, align: 'center' },
        { header: 'משרה נוספת', width: 0.9, align: 'center' },
        { header: 'ימי עבודה', width: 0.8, align: 'center' },
        { header: 'שכר', width: 1.3, align: 'left' },
        { header: 'ב"ל ובריאות שנוכו', width: 1.4, align: 'left' },
      ],
      data.controllingShareholders.map(holder => [
        holder.id,
        holder.name,
        String(holder.birthYear),
        percent(holder.jobPercent),
        holder.secondJob ? 'כן' : 'לא',
        String(holder.workDays),
        money(holder.wages),
        money(holder.deductedNationalInsuranceAndHealth),
      ]),
    );
    doc.spacer(6);
  }

  const tax = data.incomeTax;
  if (tax) {
    doc.section(data.controllingShareholders?.length ? 'ג' : 'ב', 'ניכויים במקור – מס הכנסה');
    doc.table(
      [
        { header: 'סוג', width: 0.6, align: 'center' },
        { header: 'פירוט', width: 3.4 },
        { header: 'מספר מקבלים', width: 1.3, align: 'center' },
        { header: 'סכום התשלומים', width: 1.6, align: 'left' },
        { header: 'סכום הניכוי', width: 1.6, align: 'left' },
      ],
      [
        [
          '00',
          'משכורת (כולל משכורת שלא נוכה ממנה מס)',
          String(tax.employees),
          money(tax.totalWages),
          money(tax.taxWithheld),
        ],
        ...(tax.otherPayments
          ? [
              [
                '06',
                'תשלומים שאינם משכורת',
                String(tax.otherPayments.recipients),
                money(tax.otherPayments.amount),
                money(tax.otherPayments.taxWithheld),
              ],
            ]
          : []),
      ],
    );
    doc.spacer(8);
  }

  const totals = form102Totals(data);
  doc.section('', 'סיכום לתשלום');
  doc.fields([
    { label: 'ביטוח לאומי ובריאות', value: money(totals.bituachLeumiTotal), valueAlign: 'left' },
    ...(tax
      ? [{ label: 'מס הכנסה שנוכה', value: money(totals.incomeTax), valueAlign: 'left' as const }]
      : []),
    { label: 'סה"כ לתשלום', value: money(totals.total), valueAlign: 'left', bold: true },
  ]);
  doc.spacer(10);
  doc.signatures(['שם וחתימת המעסיק', 'תאריך']);
  return doc;
}
