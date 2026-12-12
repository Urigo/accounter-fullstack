import { formatAddress } from '../common.js';
import {
  form126EmployeeTotal,
  form126Totals,
  validateForm126,
  type Form126Data,
} from '../files/form126.js';
import { plainNumber, wholeMoney } from '../format.js';
import { FormPdf, GENERATED_NOTE } from '../pdf/document.js';

const MONTH_LABELS: Record<number, string> = {
  13: 'מענק / משכורת 13',
  14: 'הפרשים לשנה קודמת',
  15: 'הפרשים לשנים קודמות',
  16: 'פיצויים',
};

/** Renders a summary of the Form 126 annual report (the data of the file) as a PDF. */
export async function renderForm126Summary(
  data: Form126Data,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const doc = await buildForm126Summary(data, options);
  return doc.finish(GENERATED_NOTE);
}

/** @internal Lays out the Form 126 summary; exported for tests. */
export async function buildForm126Summary(
  data: Form126Data,
  options: { creationDate?: Date } = {},
): Promise<FormPdf> {
  validateForm126(data);
  const totals = form126Totals(data);
  const doc = await FormPdf.create({
    title: `טופס 126 – ${data.taxYear} – ${data.employer.name}`,
    subject: `Form 126 ${data.taxYear} summary`,
    keywords: ['126', String(data.taxYear), data.employer.deductionFileNumber],
    author: data.employer.name,
    creationDate: options.creationDate,
  });
  doc.setContinuationTitle(`טופס 126 לשנת המס ${data.taxYear}`);
  doc.header({
    formNumber: '126',
    title: 'דוח שנתי מהמעסיק על משכורת ועל ניכויים',
    subtitle: `לשנת המס ${data.taxYear} · ריכוז נתוני הקובץ (רשומות 10, 20, 30, 40, 50) · סכומים בשקלים שלמים`,
  });

  doc.section('', 'פרטי המעסיק');
  doc.fields([
    { label: 'שם המעסיק', value: data.employer.name, width: 2 },
    { label: 'מספר תיק ניכויים', value: data.employer.deductionFileNumber, valueAlign: 'left' },
    {
      label: 'תיק ביטוח לאומי',
      value: data.employer.nationalInsuranceFileNumber,
      valueAlign: 'left',
    },
    { label: 'מספר אגד', value: String(data.branchNumber ?? 0), valueAlign: 'left', width: 0.6 },
  ]);
  doc.fields([
    { label: 'כתובת', value: formatAddress(data.employer.address), width: 2.6 },
    { label: 'טלפון', value: data.employer.phone, valueAlign: 'left' },
    { label: 'דואר אלקטרוני', value: data.employer.email, valueAlign: 'left', width: 1.6 },
  ]);
  doc.spacer(6);

  doc.section('', 'סיכום (רשומות 30 ו-40)');
  doc.table(
    [
      { header: 'פירוט', width: 4 },
      { header: 'לפי רשומות העובדים', width: 1.8, align: 'left' },
      { header: 'לפי דיווחי 102', width: 1.8, align: 'left' },
      { header: 'הפרש', width: 1.3, align: 'left' },
    ],
    [
      ['מספר עובדים', String(totals.employees), '', ''],
      ['מספר רשומות עובד (20)', String(totals.employeeRecords), '', ''],
      [
        'סה"כ משכורת ותשלומים (שדה 39)',
        wholeMoney(totals.totalSalary),
        wholeMoney(totals.form102Wages),
        wholeMoney(totals.totalSalary - totals.form102Wages),
      ],
      [
        'מס הכנסה שנוכה (שדה 116)',
        wholeMoney(totals.incomeTaxWithheld),
        wholeMoney(totals.form102TaxWithheld),
        wholeMoney(totals.incomeTaxWithheld - totals.form102TaxWithheld),
      ],
      [
        'ביטוח לאומי ובריאות שנוכו מהעובדים (124+125)',
        wholeMoney(totals.nationalInsurance + totals.healthInsurance),
        '',
        '',
      ],
      [
        'ביטוח לאומי ובריאות לפי 102 (עובד ומעסיק)',
        '',
        wholeMoney(totals.form102NationalInsuranceAndHealth),
        '',
      ],
      [
        'תשלומים החייבים בביטוח לאומי (שדה 126)',
        wholeMoney(totals.nationalInsuranceIncome),
        '',
        '',
      ],
    ],
  );
  doc.spacer(6);

  doc.section('', 'פירוט חודשי (רשומות 50)');
  const months = [...data.months].sort((a, b) => a.month - b.month);
  doc.table(
    [
      { header: 'חודש', width: 1.6 },
      { header: 'עובדים', width: 0.8, align: 'center' },
      { header: 'משכורת', width: 1.5, align: 'left' },
      { header: 'מס שנוכה', width: 1.5, align: 'left' },
      { header: 'מס מעסיקים', width: 1.2, align: 'left' },
      { header: 'ביטוח לאומי ובריאות', width: 1.5, align: 'left' },
    ],
    months.map(month => [
      MONTH_LABELS[month.month] ?? String(month.month).padStart(2, '0'),
      String(month.employees),
      wholeMoney(month.totalWages),
      wholeMoney(month.taxWithheld),
      wholeMoney(month.employerTax ?? 0),
      wholeMoney(month.nationalInsuranceAndHealth),
    ]),
    {
      footerRows: [
        [
          'סה"כ',
          '',
          wholeMoney(totals.form102Wages),
          wholeMoney(totals.form102TaxWithheld),
          wholeMoney(months.reduce((s, m) => s + (m.employerTax ?? 0), 0)),
          wholeMoney(totals.form102NationalInsuranceAndHealth),
        ],
      ],
    },
  );
  doc.spacer(6);

  doc.section('', 'פירוט העובדים (רשומות 20)');
  const employees = [...data.employees].sort((a, b) =>
    a.id.padStart(9, '0').localeCompare(b.id.padStart(9, '0')),
  );
  doc.table(
    [
      { header: 'מספר זהות', width: 1.2, align: 'center' },
      { header: 'שם', width: 2 },
      { header: 'סוג משרה', width: 0.7, align: 'center' },
      { header: 'חודשים', width: 0.7, align: 'center' },
      { header: 'סה"כ משכורת (39)', width: 1.4, align: 'left' },
      { header: 'מס (116)', width: 1.2, align: 'left' },
      { header: 'ב"ל (124)', width: 1, align: 'left' },
      { header: 'בריאות (125)', width: 1, align: 'left' },
      { header: 'נ"ז (77)', width: 0.7, align: 'left' },
    ],
    employees.map(employee => [
      employee.id,
      `${employee.firstName} ${employee.lastName}`,
      employee.jobType,
      String(employee.monthsWorked.length),
      wholeMoney(form126EmployeeTotal(employee.amounts)),
      wholeMoney(employee.amounts.incomeTaxWithheld ?? 0),
      wholeMoney(employee.amounts.nationalInsurance ?? 0),
      wholeMoney(employee.amounts.healthInsurance ?? 0),
      plainNumber(employee.amounts.creditPoints),
    ]),
  );
  doc.spacer(10);
  doc.signatures(['שם המצהיר', 'תפקיד', 'תאריך', 'חתימה']);
  return doc;
}
