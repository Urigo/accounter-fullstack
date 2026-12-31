import {
  formatAddress,
  GENDER_LABELS,
  MARITAL_STATUS_LABELS,
  validateAddress,
  validateEmployer,
  type Address,
  type EmployerDetails,
  type Gender,
  type IsoDate,
  type MaritalStatus,
} from '../common.js';
import { date, money } from '../format.js';
import { FormPdf, GENERATED_NOTE } from '../pdf/document.js';
import { Validator } from '../validate.js';

/** Section ד/ה income types, as on the form. */
export type Form101IncomeType =
  'monthly' | 'additional' | 'partial' | 'daily' | 'pension' | 'scholarship';

export const FORM_101_INCOME_TYPE_LABELS: Record<Form101IncomeType, string> = {
  monthly: 'משכורת חודש',
  additional: 'משכורת נוספת',
  partial: 'משכורת חלקית',
  daily: 'שכר עבודה (עובד יומי)',
  pension: 'קצבה',
  scholarship: 'מלגה',
};

/** Children counts by the age groups of items 7 and 8 of section ח. */
export interface Form101ChildCounts {
  bornInTaxYear?: number;
  age1To2?: number;
  age3?: number;
  age4To5?: number;
  age6To17?: number;
  /** Item 7 only. */
  age18?: number;
}

/** Section ח: requests for exemption or credit, numbered as on the form (version 11.2025). */
export interface Form101Exemptions {
  /** 1. I am an Israeli resident. */
  israeliResident?: boolean;
  /** 2. 100% disabled or permanently blind (Form 127 / certificate attached). */
  disabledOrBlind?: { receivesMonthlyAllowance?: boolean };
  /** 3. Permanent resident of a qualifying town (Form 1312א). */
  eligibleTown?: { town: string; residentSince: IsoDate };
  /** 4. New immigrant or returning resident. */
  newImmigrant?: {
    kind: 'new-immigrant' | 'returning-resident';
    arrivalDate: IsoDate;
    noIncomeUntil?: IsoDate;
  };
  /** 5. Spouse living with me who has no income (retirement age or disabled/blind). */
  spouseWithoutIncome?: boolean;
  /** 6. Parent in a single-parent family. */
  singleParentFamily?: boolean;
  /**
   * 7. Children in my custody: a married woman, a parent in a single-parent family who receives
   * the child allowance, or a sole parent.
   */
  childrenInCustody?: Form101ChildCounts;
  /**
   * 8. Children of a parent who did not tick 7, in custody or not (a married father, for example),
   * of an unmarried woman whose children are not in her custody, and of a sole parent.
   */
  childrenNotInCustody?: Form101ChildCounts;
  /** 9. Sole parent (הורה יחיד) of children in my custody. */
  soleParent?: boolean;
  /** 10. Children not in my custody whom I support (maintenance order). */
  supportingChildrenNotInCustody?: boolean;
  /** 11. Parent of children with disabilities (disabled-child benefit). */
  childrenWithDisabilities?: { count: number };
  /** 12. Alimony to a former spouse (remarried). */
  alimonyToFormerSpouse?: boolean;
  /** 13. I or my spouse are 16 but not yet 18. */
  age16To18?: boolean;
  /** 14. Discharged soldier / national service. */
  dischargedSoldier?: { serviceStart: IsoDate; serviceEnd: IsoDate };
  /** 15. Completed an academic degree, internship or vocational studies (Form 119). */
  academicDegree?: {
    kind: 'academic-degree' | 'internship' | 'vocational';
    completionYear?: number;
  };
  /** 16. Combat reservist: reserve days in the previous tax year. */
  reserveCombatant?: { reserveDaysPreviousYear: number };
}

export interface Form101OtherPayer {
  name: string;
  address?: string;
  deductionFileNumber?: string;
  incomeType: 'work' | 'pension' | 'scholarship' | 'other';
  monthlyIncome: number;
  taxWithheld: number;
}

export type Form101TaxCoordination =
  | { kind: 'none' }
  /** ט1: no income since the start of the tax year until this job. */
  | { kind: 'no-income-until-start' }
  /** ט2: other salary income; the table of payers. */
  | { kind: 'other-income'; payers: Form101OtherPayer[] }
  /** ט3: the assessing officer approved coordination (approval attached). */
  | { kind: 'assessing-officer-approval' };

export interface Form101Data {
  taxYear: number;
  /**
   * The tax year the family details, other income and requests for credit were given for, when it is
   * before `taxYear`. The form says so, and asks the employee to check them.
   */
  factsFromYear?: number;
  /** Section א. */
  employer: EmployerDetails;
  /** Section ב. */
  employee: {
    id: string;
    passportNumber?: string;
    lastName: string;
    firstName: string;
    birthDate: IsoDate;
    aliyahDate?: IsoDate;
    address?: Address;
    gender: Gender;
    maritalStatus: MaritalStatus;
    israeliResident: boolean;
    kibbutzMember: 'no' | 'income-transferred' | 'income-not-transferred';
    /** Leave out when it is not known: the field stays empty, for the employee to fill in. */
    healthFund?: { member: boolean; name?: string };
    email?: string;
    phone?: string;
    mobile?: string;
  };
  /**
   * Section ג: the children who have not turned 19 in the tax year. A name or an ID number that is
   * left out prints as an empty cell. An empty list prints as "no children to report"; leave
   * `children` out when it is not known whether there are any, and the form says so.
   */
  children?: {
    name?: string;
    id?: string;
    birthDate: IsoDate;
    inCustody: boolean;
    receivesChildAllowance: boolean;
  }[];
  /**
   * Section ד. `startDate` is the start of work in the tax year: 1 January for an employee who
   * started in an earlier year.
   */
  incomeFromThisEmployer: { type: Form101IncomeType; startDate?: IsoDate };
  /**
   * Section ה. What is left out is not known: its boxes stay empty, for the employee to tick. All
   * the fields after `hasOtherIncome` are only for an employee who has other income.
   */
  otherIncome: {
    hasOtherIncome?: boolean;
    types?: Form101IncomeType[];
    /** Where credit points and tax brackets are claimed. */
    creditPointsAgainst?: 'this-employer' | 'other-income';
    noTrainingFundDepositsElsewhere?: boolean;
    noPensionDepositsElsewhere?: boolean;
  };
  /** Section ו. */
  spouse?: {
    id?: string;
    passportNumber?: string;
    lastName: string;
    firstName: string;
    birthDate?: IsoDate;
    aliyahDate?: IsoDate;
    income: 'none' | 'work-pension-business' | 'other';
  };
  /** Section ז. */
  changes?: { date: IsoDate; details: string; notificationDate?: IsoDate }[];
  /** Section ח. */
  exemptions: Form101Exemptions;
  /** Section ט. */
  taxCoordination?: Form101TaxCoordination;
  /** Section י: the date can be pre-filled. The signature never is. */
  declaration?: { date?: IsoDate };
}

const COUNT_KEYS: (keyof Form101ChildCounts)[] = [
  'bornInTaxYear',
  'age1To2',
  'age3',
  'age4To5',
  'age6To17',
  'age18',
];

export function validateForm101(data: Form101Data): void {
  const v = new Validator('Form 101');
  if (!v.object(data, 'data')) v.done();
  v.year(data.taxYear, 'taxYear');
  v.integer(data.factsFromYear, 'factsFromYear', {
    required: false,
    min: 2000,
    max: data.taxYear - 1,
  });
  validateEmployer(v, data.employer);
  const employee = data.employee;
  if (v.object(employee, 'employee')) {
    if (employee.passportNumber && !employee.id)
      v.text(employee.passportNumber, 'employee.passportNumber');
    else v.israeliId(employee.id, 'employee.id');
    v.text(employee.firstName, 'employee.firstName');
    v.text(employee.lastName, 'employee.lastName');
    v.date(employee.birthDate, 'employee.birthDate');
    v.date(employee.aliyahDate, 'employee.aliyahDate', { required: false });
    validateAddress(v, employee.address, 'employee.address');
    v.oneOf(employee.gender, 'employee.gender', ['male', 'female']);
    v.oneOf(employee.maritalStatus, 'employee.maritalStatus', Object.keys(MARITAL_STATUS_LABELS));
    v.oneOf(employee.israeliResident, 'employee.israeliResident', [true, false]);
    v.oneOf(employee.kibbutzMember, 'employee.kibbutzMember', [
      'no',
      'income-transferred',
      'income-not-transferred',
    ]);
    if (employee.healthFund) {
      v.oneOf(employee.healthFund.member, 'employee.healthFund.member', [true, false]);
    }
  }
  for (const [i, child] of (data.children ?? []).entries()) {
    v.text(child.name, `children[${i}].name`, { required: false });
    v.israeliId(child.id, `children[${i}].id`, { required: false });
    v.date(child.birthDate, `children[${i}].birthDate`);
  }
  if (v.object(data.incomeFromThisEmployer, 'incomeFromThisEmployer')) {
    v.oneOf(
      data.incomeFromThisEmployer.type,
      'incomeFromThisEmployer.type',
      Object.keys(FORM_101_INCOME_TYPE_LABELS),
    );
    v.date(data.incomeFromThisEmployer.startDate, 'incomeFromThisEmployer.startDate', {
      required: false,
    });
  }
  if (v.object(data.otherIncome, 'otherIncome')) {
    v.oneOf(data.otherIncome.hasOtherIncome, 'otherIncome.hasOtherIncome', [true, false], {
      required: false,
    });
    for (const [i, type] of (data.otherIncome.types ?? []).entries()) {
      v.oneOf(type, `otherIncome.types[${i}]`, Object.keys(FORM_101_INCOME_TYPE_LABELS));
    }
  }
  if (data.spouse) {
    v.israeliId(data.spouse.id, 'spouse.id', { required: !data.spouse.passportNumber });
    v.text(data.spouse.firstName, 'spouse.firstName');
    v.text(data.spouse.lastName, 'spouse.lastName');
    v.date(data.spouse.birthDate, 'spouse.birthDate', { required: false });
    v.oneOf(data.spouse.income, 'spouse.income', ['none', 'work-pension-business', 'other']);
  }
  for (const [i, change] of (data.changes ?? []).entries()) {
    v.date(change.date, `changes[${i}].date`);
    v.text(change.details, `changes[${i}].details`);
  }
  const exemptions = data.exemptions;
  if (v.object(exemptions, 'exemptions')) {
    if (exemptions.eligibleTown) {
      v.text(exemptions.eligibleTown.town, 'exemptions.eligibleTown.town');
      v.date(exemptions.eligibleTown.residentSince, 'exemptions.eligibleTown.residentSince');
    }
    if (exemptions.newImmigrant) {
      v.oneOf(exemptions.newImmigrant.kind, 'exemptions.newImmigrant.kind', [
        'new-immigrant',
        'returning-resident',
      ]);
      v.date(exemptions.newImmigrant.arrivalDate, 'exemptions.newImmigrant.arrivalDate');
    }
    for (const key of ['childrenInCustody', 'childrenNotInCustody'] as const) {
      const counts = exemptions[key];
      if (!counts) continue;
      for (const countKey of COUNT_KEYS) {
        v.integer(counts[countKey], `exemptions.${key}.${countKey}`, { required: false, max: 30 });
      }
    }
    if (exemptions.childrenWithDisabilities) {
      v.integer(
        exemptions.childrenWithDisabilities.count,
        'exemptions.childrenWithDisabilities.count',
        { min: 1, max: 30 },
      );
    }
    if (exemptions.dischargedSoldier) {
      v.date(
        exemptions.dischargedSoldier.serviceStart,
        'exemptions.dischargedSoldier.serviceStart',
      );
      v.date(exemptions.dischargedSoldier.serviceEnd, 'exemptions.dischargedSoldier.serviceEnd');
    }
    if (exemptions.reserveCombatant) {
      v.integer(
        exemptions.reserveCombatant.reserveDaysPreviousYear,
        'exemptions.reserveCombatant.reserveDaysPreviousYear',
        { max: 366 },
      );
    }
  }
  if (data.taxCoordination?.kind === 'other-income') {
    if (data.taxCoordination.payers.length === 0)
      v.add('taxCoordination.payers', 'list at least one other payer');
    for (const [i, payer] of data.taxCoordination.payers.entries()) {
      v.text(payer.name, `taxCoordination.payers[${i}].name`);
      v.deductionFile(
        payer.deductionFileNumber,
        `taxCoordination.payers[${i}].deductionFileNumber`,
        { required: false },
      );
      v.amount(payer.monthlyIncome, `taxCoordination.payers[${i}].monthlyIncome`, {
        required: true,
      });
      v.amount(payer.taxWithheld, `taxCoordination.payers[${i}].taxWithheld`, { required: true });
    }
  }
  v.date(data.declaration?.date, 'declaration.date', { required: false });
  v.done();
}

function counts(c: Form101ChildCounts | undefined, withAge18: boolean): string {
  if (!c) return '';
  const parts = [
    ['שנולדו בשנת המס', c.bornInTaxYear],
    ['גיל 1-2', c.age1To2],
    ['גיל 3', c.age3],
    ['גיל 4-5', c.age4To5],
    ['גיל 6-17', c.age6To17],
    ...(withAge18 ? [['גיל 18', c.age18] as const] : []),
  ] as const;
  return parts.map(([label, value]) => `${label}: ${value ?? 0}`).join(' · ');
}

/** The health fund of section ב; nothing when it is not known. */
function healthFundText(fund: Form101Data['employee']['healthFund']): string | undefined {
  if (!fund) return undefined;
  if (!fund.member) return 'לא';
  return fund.name ? `כן – ${fund.name}` : 'כן';
}

/**
 * Renders Form 101 as a PDF: a pre-filled draft in our own layout. The employee checks it, copies it
 * to the Tax Authority's official form and signs that one.
 */
export async function renderForm101(
  data: Form101Data,
  options: { creationDate?: Date } = {},
): Promise<Uint8Array> {
  const doc = await buildForm101(data, options);
  return doc.finish(GENERATED_NOTE);
}

/** @internal Lays out Form 101; exported for tests. */
export async function buildForm101(
  data: Form101Data,
  options: { creationDate?: Date } = {},
): Promise<FormPdf> {
  validateForm101(data);
  const e = data.employee;
  const name = `${e.firstName} ${e.lastName}`;
  const doc = await FormPdf.create({
    title: `טופס 101 – ${data.taxYear} – ${name}`,
    subject: `Form 101 ${data.taxYear}`,
    keywords: ['101', String(data.taxYear), e.id],
    author: data.employer.name,
    creationDate: options.creationDate,
  });
  doc.setContinuationTitle(`טופס 101 לשנת המס ${data.taxYear} – ${name}`);
  doc.header({
    formNumber: '101',
    title: 'כרטיס עובד ובקשה להקלה ולתיאום מס',
    subtitle: `לשנת המס ${data.taxYear} · יש למלא עם תחילת העבודה, בתחילת כל שנת מס ובכל שינוי`,
    meta: [
      'טיוטה, לא הטופס הרשמי. הפרטים מולאו מראש לפי מערכת השכר, ויש לבדוק ולתקן כל פרט שאינו נכון.',
      'יש להעתיק את הפרטים לטופס 101 הרשמי של רשות המסים ולחתום על הטופס הרשמי.',
    ],
  });
  if (data.factsFromYear !== undefined) {
    doc.paragraph(
      `המצב המשפחתי, הילדים, ההכנסות האחרות והבקשות לזיכוי הם לפי הפרטים של שנת המס ${data.factsFromYear}, כי לשנת ${data.taxYear} אין עדיין פרטים במערכת. יש לבדוק שהם נכונים גם לשנת ${data.taxYear}, ולהוסיף בטופס הרשמי מה שחדש, כגון ימי מילואים או אישור תיאום מס.`,
      { bold: true },
    );
    doc.spacer(5);
  }

  doc.section('א', 'פרטי המעסיק');
  doc.fields([
    { label: 'שם', value: data.employer.name, width: 2 },
    { label: 'כתובת', value: formatAddress(data.employer.address), width: 2.4 },
    { label: 'מספר טלפון', value: data.employer.phone, width: 1.1, valueAlign: 'left' },
    {
      label: 'מספר תיק ניכויים',
      value: data.employer.deductionFileNumber,
      width: 1.2,
      valueAlign: 'left',
    },
  ]);
  doc.spacer(3);

  doc.section('ב', 'פרטי העובד/ת');
  doc.fields([
    { label: 'מספר זהות', value: e.id, valueAlign: 'left' },
    { label: 'שם משפחה', value: e.lastName },
    { label: 'שם פרטי', value: e.firstName },
    { label: 'תאריך לידה', value: date(e.birthDate), valueAlign: 'left' },
    { label: 'תאריך עלייה', value: date(e.aliyahDate), valueAlign: 'left' },
    { label: 'מספר דרכון (למי שאין ת"ז)', value: e.passportNumber, valueAlign: 'left' },
  ]);
  doc.fields([
    {
      label: 'רחוב / שכונה ומספר',
      value: [e.address?.street, e.address?.houseNumber].filter(Boolean).join(' '),
      width: 2.4,
    },
    { label: 'ישוב', value: e.address?.city, width: 1.4 },
    { label: 'מיקוד', value: e.address?.zipCode, valueAlign: 'left' },
    { label: 'מין', value: GENDER_LABELS[e.gender] },
    { label: 'מצב משפחתי', value: MARITAL_STATUS_LABELS[e.maritalStatus] },
  ]);
  doc.fields([
    { label: 'תושב/ת ישראל', value: e.israeliResident ? 'כן' : 'לא' },
    {
      label: 'חבר/ת קיבוץ או מושב שיתופי',
      value:
        e.kibbutzMember === 'no'
          ? 'לא'
          : e.kibbutzMember === 'income-transferred'
            ? 'כן – ההכנסה מועברת לקיבוץ'
            : 'כן – ההכנסה אינה מועברת',
      width: 1.8,
    },
    {
      label: 'חבר/ה בקופת חולים',
      value: healthFundText(e.healthFund),
      width: 1.6,
    },
    { label: 'דואר אלקטרוני', value: e.email, width: 1.7, valueAlign: 'left' },
    {
      label: 'טלפון / נייד',
      value: [e.phone, e.mobile].filter(Boolean).join(' / '),
      width: 1.3,
      valueAlign: 'left',
    },
  ]);
  doc.spacer(3);

  doc.section('ג', 'פרטים על ילדיי שטרם מלאו להם 19 שנה בשנת המס');
  doc.table(
    [
      { header: 'שם', width: 2.2 },
      { header: 'מספר זהות', width: 1.6, align: 'center' },
      { header: 'תאריך לידה', width: 1.4, align: 'center' },
      { header: 'בחזקתי', width: 1, align: 'center' },
      { header: 'מקבל/ת קצבת ילדים בגינו', width: 2, align: 'center' },
    ],
    (data.children ?? []).map(child => [
      child.name ?? '',
      child.id ?? '',
      date(child.birthDate),
      child.inCustody ? 'כן' : '',
      child.receivesChildAllowance ? 'כן' : '',
    ]),
    {
      emptyText: data.children
        ? 'אין ילדים לדיווח'
        : 'אין במערכת פרטי ילדים לשנת מס זו. אם יש ילדים, יש לרשום אותם בטופס הרשמי.',
    },
  );
  doc.spacer(3);

  doc.section('ד', 'פרטים על הכנסותיי ממעסיק זה');
  doc.checkboxes(
    (Object.keys(FORM_101_INCOME_TYPE_LABELS) as Form101IncomeType[]).map(type => ({
      label: FORM_101_INCOME_TYPE_LABELS[type],
      checked: data.incomeFromThisEmployer.type === type,
    })),
    { columns: 6 },
  );
  doc.fields(
    [{ label: 'תאריך תחילת העבודה בשנת המס', value: date(data.incomeFromThisEmployer.startDate) }],
    { height: 24 },
  );
  doc.spacer(3);

  doc.section('ה', 'פרטים על הכנסות אחרות');
  const { hasOtherIncome } = data.otherIncome;
  // the rest of the section is only for who has other income
  const other = hasOtherIncome ? data.otherIncome : {};
  doc.checkboxes(
    [
      { label: 'אין לי הכנסות אחרות לרבות מלגות', checked: hasOtherIncome === false },
      { label: 'יש לי הכנסות נוספות כמפורט להלן:', checked: hasOtherIncome === true },
    ],
    { columns: 2 },
  );
  if (hasOtherIncome !== false) {
    doc.checkboxes(
      (Object.keys(FORM_101_INCOME_TYPE_LABELS) as Form101IncomeType[]).map(type => ({
        label: FORM_101_INCOME_TYPE_LABELS[type],
        checked: !!other.types?.includes(type),
      })),
      { columns: 6 },
    );
  }
  doc.paragraph('למי שיש הכנסה אחרת:');
  doc.checkboxes(
    [
      {
        label: 'אבקש לקבל נקודות זיכוי ומדרגות מס כנגד הכנסתי זו',
        checked: other.creditPointsAgainst === 'this-employer',
      },
      {
        label: 'אני מקבל/ת נקודות זיכוי ומדרגות מס בהכנסה אחרת',
        checked: other.creditPointsAgainst === 'other-income',
      },
    ],
    { columns: 2 },
  );
  doc.checkboxes(
    [
      {
        label: 'אין מפרישים עבורי לקרן השתלמות בהכנסה האחרת, או שההפרשות מצורפות להכנסה האחרת',
        checked: !!other.noTrainingFundDepositsElsewhere,
      },
      {
        label:
          'אין מפרישים עבורי לקצבה, לאובדן כושר עבודה או לפיצויים בהכנסה האחרת, או שההפרשות מצורפות להכנסה האחרת',
        checked: !!other.noPensionDepositsElsewhere,
      },
    ],
    { columns: 1 },
  );
  doc.spacer(3);

  doc.section('ו', 'פרטים על בן/בת הזוג');
  const spouse = data.spouse;
  doc.fields([
    { label: 'מספר זהות', value: spouse?.id, valueAlign: 'left' },
    { label: 'שם משפחה', value: spouse?.lastName },
    { label: 'שם פרטי', value: spouse?.firstName },
    { label: 'תאריך לידה', value: date(spouse?.birthDate), valueAlign: 'left' },
    { label: 'תאריך עלייה', value: date(spouse?.aliyahDate), valueAlign: 'left' },
    { label: 'מספר דרכון', value: spouse?.passportNumber, valueAlign: 'left' },
  ]);
  doc.checkboxes(
    [
      { label: 'אין לבן/בת הזוג כל הכנסה', checked: spouse?.income === 'none' },
      {
        label: 'יש לבן/בת הזוג הכנסה מעבודה / קצבה / עסק',
        checked: spouse?.income === 'work-pension-business',
      },
      { label: 'יש לבן/בת הזוג הכנסה אחרת', checked: spouse?.income === 'other' },
    ],
    { columns: 3 },
  );
  doc.spacer(3);

  doc.section('ז', 'שינויים במהלך השנה');
  doc.table(
    [
      { header: 'תאריך השינוי', width: 1.2, align: 'center' },
      { header: 'פרטי השינוי', width: 4 },
      { header: 'תאריך ההודעה', width: 1.2, align: 'center' },
      { header: 'חתימת העובד/ת', width: 1.4 },
    ],
    (data.changes ?? []).map(change => [
      date(change.date),
      change.details,
      date(change.notificationDate),
      '',
    ]),
    { emptyText: 'אין שינויים' },
  );
  doc.spacer(3);

  const x = data.exemptions;
  doc.section('ח', 'אני מבקש/ת פטור או זיכוי ממס מהסיבות הבאות');
  const items: { label: string; checked: boolean }[] = [
    { label: '1. אני תושב/ת ישראל', checked: !!x.israeliResident },
    {
      label: `2. אני נכה 100% / עיוור/ת לצמיתות${x.disabledOrBlind?.receivesMonthlyAllowance ? ' – ומקבל/ת קצבה חודשית' : ''}`,
      checked: !!x.disabledOrBlind,
    },
    {
      label: `3. אני תושב/ת קבוע/ה בישוב מזכה${x.eligibleTown ? `: ${x.eligibleTown.town}, מתאריך ${date(x.eligibleTown.residentSince)} (טופס 1312א)` : ''}`,
      checked: !!x.eligibleTown,
    },
    {
      label: `4. ${x.newImmigrant?.kind === 'returning-resident' ? 'תושב/ת חוזר/ת' : 'עולה חדש/ה'}${x.newImmigrant ? ` מתאריך ${date(x.newImmigrant.arrivalDate)}${x.newImmigrant.noIncomeUntil ? `; לא הייתה לי הכנסה בישראל עד ${date(x.newImmigrant.noIncomeUntil)}` : ''}` : ''}`,
      checked: !!x.newImmigrant,
    },
    {
      label: '5. בגין בן/בת זוגי המתגורר/ת עימי ואין לו/לה הכנסות בשנת המס',
      checked: !!x.spouseWithoutIncome,
    },
    { label: '6. אני הורה במשפחה חד הורית', checked: !!x.singleParentFamily },
    {
      label: `7. בגין ילדיי שבחזקתי${x.childrenInCustody ? ` – ${counts(x.childrenInCustody, true)}` : ''}`,
      checked: !!x.childrenInCustody,
    },
    {
      label: `8. בגין ילדיי${x.childrenNotInCustody ? ` – ${counts(x.childrenNotInCustody, false)}` : ''}`,
      checked: !!x.childrenNotInCustody,
    },
    { label: '9. אני הורה יחיד לילדיי שבחזקתי', checked: !!x.soleParent },
    {
      label: '10. בגין ילדיי שאינם בחזקתי ואני משתתף/ת בכלכלתם',
      checked: !!x.supportingChildrenNotInCustody,
    },
    {
      label: `11. אני הורה לילד/ים עם מוגבלות${x.childrenWithDisabilities ? ` – ${x.childrenWithDisabilities.count} ילדים` : ''}`,
      checked: !!x.childrenWithDisabilities,
    },
    { label: '12. בגין מזונות לבן/בת זוגי לשעבר', checked: !!x.alimonyToFormerSpouse },
    { label: '13. מלאו לי או לבן/בת זוגי 16 שנה וטרם מלאו 18', checked: !!x.age16To18 },
    {
      label: `14. חייל/ת משוחרר/ת / שירות לאומי${x.dischargedSoldier ? `: מ-${date(x.dischargedSoldier.serviceStart)} עד ${date(x.dischargedSoldier.serviceEnd)}` : ''}`,
      checked: !!x.dischargedSoldier,
    },
    {
      label: `15. סיום ${x.academicDegree?.kind === 'internship' ? 'התמחות' : x.academicDegree?.kind === 'vocational' ? 'לימודי מקצוע' : 'לימודים לתואר אקדמי'}${x.academicDegree?.completionYear ? ` בשנת ${x.academicDegree.completionYear}` : ''} (טופס 119)`,
      checked: !!x.academicDegree,
    },
    {
      label: `16. לוחם/ת מילואים${x.reserveCombatant ? ` – ${x.reserveCombatant.reserveDaysPreviousYear} ימי מילואים בשנת המס הקודמת` : ''}`,
      checked: !!x.reserveCombatant,
    },
  ];
  doc.checkboxes(items, { columns: 1, rowHeight: 14 });
  doc.spacer(3);

  doc.section('ט', 'אני מבקש/ת תיאום מס מהסיבות הבאות');
  const coordination = data.taxCoordination ?? { kind: 'none' };
  doc.checkboxes(
    [
      {
        label: '1. לא היו לי הכנסות מתחילת שנת המס עד תחילת עבודתי אצל מעסיק זה',
        checked: coordination.kind === 'no-income-until-start',
      },
      {
        label: '2. יש לי הכנסות נוספות ממשכורת כמפורט להלן',
        checked: coordination.kind === 'other-income',
      },
      {
        label: '3. פקיד השומה אישר תיאום לפי אישור מצורף',
        checked: coordination.kind === 'assessing-officer-approval',
      },
    ],
    { columns: 1, rowHeight: 14 },
  );
  if (coordination.kind === 'other-income') {
    const types = { work: 'עבודה', pension: 'קצבה', scholarship: 'מלגה', other: 'אחר' } as const;
    doc.table(
      [
        { header: 'שם המעסיק / המשלם', width: 2.2 },
        { header: 'כתובת', width: 2 },
        { header: 'מספר תיק ניכויים', width: 1.4, align: 'center' },
        { header: 'סוג ההכנסה', width: 1, align: 'center' },
        { header: 'הכנסה חודשית', width: 1.3, align: 'left' },
        { header: 'המס שנוכה', width: 1.3, align: 'left' },
      ],
      coordination.payers.map(payer => [
        payer.name,
        payer.address ?? '',
        payer.deductionFileNumber ?? '',
        types[payer.incomeType],
        money(payer.monthlyIncome),
        money(payer.taxWithheld),
      ]),
    );
  }
  doc.spacer(3);

  doc.section('י', 'הצהרה');
  doc.paragraph(
    'אני מצהיר/ה כי הפרטים שמסרתי בטופס זה הינם מלאים ונכונים. ידוע לי שהשמטה או מסירת פרטים לא נכונים הינה עבירה על פקודת מס הכנסה. אני מתחייב/ת להודיע למעסיק על כל שינוי שיחול בפרטיי האישיים ובפרטים שלעיל תוך שבוע ימים מתאריך השינוי.',
  );
  doc.spacer(2);
  doc.signatures(['תאריך', 'חתימת המבקש/ת'], {
    values: [date(data.declaration?.date), 'יש לחתום על הטופס הרשמי'],
  });
  return doc;
}
