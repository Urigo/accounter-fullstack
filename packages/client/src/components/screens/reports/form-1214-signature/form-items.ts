import { form1214Lines } from '../form-1214-report/form-layout.js';
import {
  BOOK_ANSWERED_DECLARATIONS,
  OPTIONAL_FLAG_DECLARATIONS,
  OPTIONAL_YES_NO_DECLARATIONS,
  REQUIRED_DECLARATIONS,
} from '../form-1214-report/profile-forms.js';
import type { FileField, FileRecord } from './file-values.js';

/**
 * Part א of the form (its first page): the 26 items in the form's order and wording, each with the
 * fields of record 1000 it prints. Official form text, so Hebrew in both interface languages.
 */

/** A tick box of an item: ticked when the field holds `value` */
export type ItemOption = { value: string; label: string };

export type ItemLine =
  /** One box before the text, ticked when the file marks the field */
  | { type: 'mark'; key: string; label: string; value?: string }
  /** The text, then a box for each answer */
  | { type: 'choice'; key: string; label: string; options: readonly ItemOption[] }
  /** The text, then what the file holds on a line */
  | { type: 'value'; key: string; label: string };

export type FormItem = { number?: number; lines: readonly ItemLine[] };

const WORDING: Record<string, string> = Object.fromEntries(
  [
    ...REQUIRED_DECLARATIONS,
    ...OPTIONAL_YES_NO_DECLARATIONS,
    ...BOOK_ANSWERED_DECLARATIONS,
    ...OPTIONAL_FLAG_DECLARATIONS,
  ].map(({ key, labelHe }) => [key, labelHe]),
);

const mark = (name: string, label = WORDING[name] ?? ''): ItemLine => ({
  type: 'mark',
  key: `declarations.${name}`,
  label,
});

const yesNo = (key: string, label: string, yes = 'כן'): ItemLine => ({
  type: 'choice',
  key,
  label,
  options: [
    { value: '1', label: yes },
    { value: '2', label: 'לא' },
  ],
});

const declaration = (name: string, yes?: string): ItemLine =>
  yesNo(`declarations.${name}`, WORDING[name] ?? '', yes);

const line = (key: string, label: string): ItemLine => ({ type: 'value', key, label });

/** The line above item 1; `threshold` is the turnover the year's form prints in it */
function form6111Item(threshold: number | null): FormItem {
  const amount = threshold === null ? 'הסכום הקובע' : `${threshold.toLocaleString('en-US')} ש"ח`;
  return {
    lines: [
      {
        type: 'choice',
        key: 'declarations.form6111Obligation',
        label: `המחזור מכלל העסקים הוא מעל ${amount} (ללא מע"מ)`,
        options: [
          { value: '1', label: 'חייב בטופס 6111' },
          { value: '2', label: 'לא חייב' },
        ],
      },
    ],
  };
}

/** Items 1 to 15, the form's right column */
function firstColumn(year: number, threshold: number | null): FormItem[] {
  return [
    form6111Item(threshold),
    { number: 1, lines: [mark('financialStatementsAttached')] },
    {
      number: 2,
      lines: [
        mark('familyCompany.isFamilyCompany', 'החברה היא חברה משפחתית לפי סעיף 64א לפקודה'),
        line('declarations.familyCompany.representativeFileNumber', 'מספר תיק הנישום המייצג'),
      ],
    },
    { number: 3, lines: [mark('isHouseCompany')] },
    { number: 4, lines: [declaration('fewMembersCompany62A')] },
    // the file takes this field from tax year 2025
    ...(year >= 2025
      ? [{ number: 5, lines: [declaration('undistributedProfitsSection6Applies')] }]
      : []),
    { number: 6, lines: [mark('form1343Attached')] },
    { number: 7, lines: [mark('form1344Attached')] },
    {
      number: 8,
      lines: [
        {
          type: 'mark',
          key: 'declarations.consolidatedReport',
          value: '1',
          label: 'דוח זה מאוחד לפי סעיף 23 לחוק עידוד תעשייה מסים',
        },
        {
          type: 'mark',
          key: 'declarations.consolidatedReport',
          value: '2',
          label: 'החברה מאחדת את הדו"ח עם חברת האם לפי סעיף 23 לחוק עידוד תעשייה מסים',
        },
      ],
    },
    {
      number: 9,
      lines: [
        mark('claimsCapitalInvestmentLawBenefits'),
        mark('preferredEnterprise', `א. ${WORDING['preferredEnterprise']}`),
        mark(
          'beneficiaryEnterprise.marked',
          'ב. במפעל מוטב יש לצרף טופסי 900 ו-901 בשנת הבחירה וטופס 901 בכל אחת משנות ההטבה',
        ),
        line(
          'declarations.beneficiaryEnterprise.noticeDate',
          'החברה (בתי מלון) מודיעה בזאת/הודיעה על שנת המס כשנת בחירה, בהתאם להוראות סעיף 51ד לחוק (מצ"ב טופס 900), ביום',
        ),
      ],
    },
    { number: 10, lines: [mark('dividendDistributed')] },
    {
      number: 11,
      lines: [
        mark('specialYear.marked', 'אושרה לחברה שנת מס מיוחדת'),
        line('declarations.specialYear.balanceSheetDate', 'תאריך המאזן'),
      ],
    },
    { number: 12, lines: [mark('foreignInvestors')] },
    { number: 13, lines: [mark('partnerInPartnership')] },
    { number: 14, lines: [mark('isKibbutz')] },
    { number: 15, lines: [declaration('hasTaxPlanningAction', 'כן, מצ"ב טופס 1213')] },
  ];
}

/** Items 16 to 26, the form's left column */
const SECOND_COLUMN: readonly FormItem[] = [
  { number: 16, lines: [declaration('hadRelatedPartyTransactions', 'כן, מצ"ב טופס 1385')] },
  { number: 17, lines: [declaration('partOfMultinationalGroup', 'כן, מצ"ב טופס 1585')] },
  { number: 18, lines: [declaration('directorsReceivedOpinion', 'כן, מצ"ב טופס 1345')] },
  { number: 19, lines: [declaration('tookReportablePosition', 'כן, מצ"ב טופס 1346')] },
  {
    number: 20,
    lines: [
      declaration('controlsBodyOfPersons', 'כן, מצ"ב טופס 150'),
      declaration('holdsRightsInBodyOfPersons', 'כן, מצ"ב טופס 150'),
    ],
  },
  { number: 21, lines: [declaration('appliesAccountingStandards')] },
  { number: 22, lines: [declaration('requestsAdvancePayments', 'כן, מצ"ב טופס 1227')] },
  { number: 23, lines: [declaration('hasBuildingIncome', 'כן, מצ"ב טופס 702')] },
  { number: 24, lines: [mark('isTrustBeneficiary')] },
  { number: 25, lines: [mark('nonDeductibleSalaryExpenses')] },
  {
    number: 26,
    lines: [
      yesNo(
        'qualifyingCompany.purchased',
        'החברה ביצעה בשנת המס רכישה של "חברה מזכה" בהתאם לסעיף 5 לחוק לעידוד תעשייה עתירת ידע',
        'כן, מצ"ב טופס 992',
      ),
      line('qualifyingCompany.israeliPurchaseAmount', 'סכום הרכישה בחברה ישראלית'),
      line('qualifyingCompany.foreignPurchaseAmount', 'סכום הרכישה בחברה זרה'),
      yesNo(
        'qualifyingCompany.amortizationClaimed',
        'החברה הפחיתה בגין רכישה של "חברה מזכה"',
        'כן, מצ"ב טופס 992',
      ),
      line('qualifyingCompany.amortizationAmount', 'סכום ההפחתה'),
    ],
  },
];

export function form1214PartA(
  year: number,
  threshold: number | null,
): readonly [readonly FormItem[], readonly FormItem[]] {
  return [firstColumn(year, threshold), SECOND_COLUMN];
}

/** Fields of record 1000 the sheets print outside part א */
const PLACED_FIELDS: ReadonlySet<string> = new Set([
  'taxYear',
  'company.fileNumber',
  'company.registeredName',
  'company.withholdingFileNumber',
  'company.vatFileNumber',
  'company.occupationDescription',
  'company.mailingAddress',
  'company.businessAddress',
  'company.booksAddress',
  'company.email',
  'company.phone.prefix',
  'company.phone.number',
  'company.fax.prefix',
  'company.fax.number',
  'preparer.officeName',
  'preparer.contactName',
  'preparer.name',
  'preparer.profession',
  'preparer.licensedDealerNumber',
  'preparer.address',
  'preparer.phone.prefix',
  'preparer.phone.number',
  'otherTaxableIncome.source',
  'otherTaxableIncome.amount',
  'otherTaxableIncome.ratePercent',
  'attachments.donationReceiptsCount',
  'attachments.withholdingCertificatesCount',
  'declarations.reportablePositions[0]',
  'declarations.reportablePositions[1]',
  'declarations.reportablePositions[2]',
  'declarations.reportablePositions[3]',
  'declarations.reportablePositions[4]',
]);

/** The company's bank account, in part ב */
export const BANK_ACCOUNT_CODE = '277';
export const BANK_BRANCH_CODE = '278';

/** Whether an item of part א shows this value: a value with no box of its own is not shown there */
function isInPartA(items: readonly FormItem[], field: FileField): boolean {
  return items
    .flatMap(item => item.lines)
    .some(entry => {
      if (entry.key !== field.key) {
        return false;
      }
      switch (entry.type) {
        case 'mark':
          return field.value === (entry.value ?? '1');
        case 'choice':
          return entry.options.some(option => option.value === field.value);
        default:
          return true;
      }
    });
}

/**
 * What the file's main record carries that the paper form has no place for. The sheets print it in
 * a section of its own, so that nothing transmitted is missing from the signed form.
 */
export function valuesNotOnForm(
  record: FileRecord,
  year: number,
): { fields: FileField[]; codes: string[] } {
  const items = form1214PartA(year, null).flat();
  const formCodes = new Set([
    BANK_ACCOUNT_CODE,
    BANK_BRANCH_CODE,
    ...form1214Lines(year).map(entry => entry.code),
  ]);
  return {
    fields: record.fields.filter(
      field => field.value != null && !PLACED_FIELDS.has(field.key) && !isInPartA(items, field),
    ),
    codes: record.codes.map(entry => entry.code).filter(code => !formCodes.has(code)),
  };
}
