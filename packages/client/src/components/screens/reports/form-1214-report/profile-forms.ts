import { z } from 'zod';
import {
  Report1214ConsolidatedReport,
  Report1214Form6111Obligation,
} from '../../../../gql/schema-types.js';
import type {
  Report1214CompanyOverridesInput,
  Report1214DeclarationsInput,
  Report1214PhoneInput,
  Report1214PreparerInput,
} from '../../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../../helpers/index.js';
import { t } from '../../../../i18n/index.js';

/**
 * Pure conversions between the form 1214 profile blocks (as the API reads them back) and the
 * state of the company, preparer and declarations editors, plus the editors' client-side checks.
 *
 * Text form state uses `''` for "not set"; on save every empty value becomes `null` (or is left out),
 * and a block with nothing set is sent as `null`, which clears it. Profile updates replace a whole
 * block, so each editor always sends its complete block.
 */

/**
 * Phone prefixes form 1214 allows. The server keeps the same list (`REPORT_1214_PHONE_PREFIXES` in
 * the report-1214 module) and rejects anything else.
 */
export const FORM_1214_PHONE_PREFIXES = [
  '02',
  '03',
  '04',
  '08',
  '09',
  '050',
  '052',
  '053',
  '054',
  '055',
  '057',
  '058',
  '059',
  '072',
  '073',
  '074',
  '076',
  '077',
] as const;

/** A phone as the API reads it back. */
type PhoneValue = { prefix: string; number: string } | null | undefined;

export type PhoneFormState = { prefix: string; number: string };

function text(value: string | null | undefined): string {
  return value ?? '';
}

/** Trimmed text, or `null` when empty. */
export function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed || null;
}

function phoneToForm(phone: PhoneValue): PhoneFormState {
  return { prefix: text(phone?.prefix), number: text(phone?.number) };
}

/** A phone with both parts empty → `null`; otherwise both parts (the server checks them). */
export function phoneFormToInput(phone: PhoneFormState): Report1214PhoneInput | null {
  const prefix = emptyToNull(phone.prefix);
  const number = emptyToNull(phone.number);
  if (prefix === null && number === null) {
    return null;
  }
  return { prefix: prefix ?? '', number: number ?? '' };
}

/** Removes the `null` members; `null` when nothing is left. */
function nullWhenEmpty<T extends object>(block: T): T | null {
  const entries = Object.entries(block).filter(([, value]) => value !== null);
  return entries.length === 0 ? null : (Object.fromEntries(entries) as T);
}

const phoneSchema = z
  .object({ prefix: z.string(), number: z.string() })
  .superRefine((phone, ctx) => {
    const prefix = phone.prefix.trim();
    const number = phone.number.trim();
    if (!prefix && !number) {
      return;
    }
    if (!(FORM_1214_PHONE_PREFIXES as readonly string[]).includes(prefix)) {
      ctx.addIssue({ code: 'custom', path: ['prefix'], message: t('Choose a prefix') });
    }
    if (!/^\d{7}$/.test(number)) {
      ctx.addIssue({ code: 'custom', path: ['number'], message: t('Exactly 7 digits') });
    }
  });

const optionalDigits = (max: number) =>
  z
    .string()
    .refine(value => value.trim() === '' || new RegExp(`^\\d{1,${max}}$`).test(value.trim()), {
      message: t('Up to {max} digits', { max }),
    });

const optionalText = z.string().max(200, { message: t('At most 200 characters') });

// ---------------------------------------------------------------------------------------------
// Company overrides
// ---------------------------------------------------------------------------------------------

/** The company overrides as the API reads them back. */
export type CompanyOverridesValue = {
  registeredName?: string | null;
  phone?: PhoneValue;
  fax?: PhoneValue;
  email?: string | null;
  occupationDescription?: string | null;
  mailingAddress?: string | null;
  businessAddress?: string | null;
  booksAddress?: string | null;
  withholdingFileNumber?: string | null;
};

export const companyFormSchema = z.object({
  registeredName: optionalText,
  phone: phoneSchema,
  fax: phoneSchema,
  // Not checked as an address here: the report validation flags an email the form rejects
  email: optionalText,
  occupationDescription: optionalText,
  mailingAddress: optionalText,
  businessAddress: optionalText,
  booksAddress: optionalText,
  withholdingFileNumber: optionalDigits(9),
});

export type CompanyFormState = z.infer<typeof companyFormSchema>;

export function companyToForm(company: CompanyOverridesValue | null | undefined): CompanyFormState {
  return {
    registeredName: text(company?.registeredName),
    phone: phoneToForm(company?.phone),
    fax: phoneToForm(company?.fax),
    email: text(company?.email),
    occupationDescription: text(company?.occupationDescription),
    mailingAddress: text(company?.mailingAddress),
    businessAddress: text(company?.businessAddress),
    booksAddress: text(company?.booksAddress),
    withholdingFileNumber: text(company?.withholdingFileNumber),
  };
}

/** The whole `company` block to save; `null` (clear) when no override is set. */
export function companyFormToInput(form: CompanyFormState): Report1214CompanyOverridesInput | null {
  return nullWhenEmpty<Report1214CompanyOverridesInput>({
    registeredName: emptyToNull(form.registeredName),
    phone: phoneFormToInput(form.phone),
    fax: phoneFormToInput(form.fax),
    email: emptyToNull(form.email),
    occupationDescription: emptyToNull(form.occupationDescription),
    mailingAddress: emptyToNull(form.mailingAddress),
    businessAddress: emptyToNull(form.businessAddress),
    booksAddress: emptyToNull(form.booksAddress),
    withholdingFileNumber: emptyToNull(form.withholdingFileNumber),
  });
}

// ---------------------------------------------------------------------------------------------
// Preparer
// ---------------------------------------------------------------------------------------------

/** The preparer as the API reads it back. */
export type PreparerValue = {
  officeName?: string | null;
  contactName?: string | null;
  name?: string | null;
  profession?: string | null;
  licensedDealerNumber?: string | null;
  address?: string | null;
  phone?: PhoneValue;
};

export const preparerFormSchema = z.object({
  officeName: optionalText,
  contactName: optionalText,
  name: optionalText,
  profession: optionalText,
  licensedDealerNumber: optionalDigits(9),
  address: optionalText,
  phone: phoneSchema,
});

export type PreparerFormState = z.infer<typeof preparerFormSchema>;

export function preparerToForm(preparer: PreparerValue | null | undefined): PreparerFormState {
  return {
    officeName: text(preparer?.officeName),
    contactName: text(preparer?.contactName),
    name: text(preparer?.name),
    profession: text(preparer?.profession),
    licensedDealerNumber: text(preparer?.licensedDealerNumber),
    address: text(preparer?.address),
    phone: phoneToForm(preparer?.phone),
  };
}

/** The whole `preparer` block to save; `null` (clear) when every field is empty. */
export function preparerFormToInput(form: PreparerFormState): Report1214PreparerInput | null {
  return nullWhenEmpty<Report1214PreparerInput>({
    officeName: emptyToNull(form.officeName),
    contactName: emptyToNull(form.contactName),
    name: emptyToNull(form.name),
    profession: emptyToNull(form.profession),
    licensedDealerNumber: emptyToNull(form.licensedDealerNumber),
    address: emptyToNull(form.address),
    phone: phoneFormToInput(form.phone),
  });
}

// ---------------------------------------------------------------------------------------------
// Declarations
// ---------------------------------------------------------------------------------------------

/** A yes/no answer that may still be open. */
export type TriState = 'yes' | 'no' | '';

export function booleanToTriState(value: boolean | null | undefined): TriState {
  if (value == null) {
    return '';
  }
  return value ? 'yes' : 'no';
}

export function triStateToBoolean(value: TriState): boolean | null {
  if (value === '') {
    return null;
  }
  return value === 'yes';
}

/** `true` when type `T` is `never`; for compile-time coverage checks. */
type AssertNever<T extends never> = T;

/** The yes/no and flag members of the declarations input. */
type BooleanDeclarationKey = {
  [K in keyof Report1214DeclarationsInput]-?: NonNullable<
    Report1214DeclarationsInput[K]
  > extends boolean
    ? K
    : never;
}[keyof Report1214DeclarationsInput];

type DeclarationField = {
  key: BooleanDeclarationKey;
  /** Field number(s) on the form (record 1000 positions). */
  field: string;
  label: string;
  /**
   * The wording printed on form 1214 itself (part A of the 2025 form), not the SHAAM layout's
   * field name. 833 and 1064 have no item on the printed form and keep the layout's `nameHe`.
   */
  labelHe: string;
};

/** The 7 yes/no declarations every report must answer. */
export const REQUIRED_DECLARATIONS = [
  {
    key: 'hasTaxPlanningAction',
    field: '878',
    label: t('The company took a tax planning action'),
    labelHe: 'קיימת פעולה שהיא תכנון מס החייב בדיווח מכוח סעיף 131(ז) לפקודה',
  },
  {
    key: 'hadRelatedPartyTransactions',
    field: '879',
    label: t('The company had transactions with related parties'),
    labelHe: 'לחברה היו עסקאות עם צדדים קשורים בחו"ל כמשמעותן בסעיף 85א',
  },
  {
    key: 'controlsBodyOfPersons',
    field: '880',
    label: t('The company controls a body of persons'),
    labelHe: 'החברה בעלת שליטה בחבר בני אדם תושב חוץ נסחר בחו"ל',
  },
  {
    key: 'holdsRightsInBodyOfPersons',
    field: '881',
    label: t('The company holds rights in a body of persons'),
    labelHe: 'החברה בעלת זכויות בחבר בני אדם תושב חוץ שאינו נסחר',
  },
  {
    key: 'appliesAccountingStandards',
    field: '882',
    label: t('The company applies accounting standards'),
    labelHe:
      'החברה ישמה בדוחותיה הכספיים תקני דיווח בינלאומיים (IFRS) ו/או תקני חשבונאות ישראלים המבוססים עליהם',
  },
  {
    key: 'directorsReceivedOpinion',
    field: '1029',
    label: t("Directors' declaration: the company received an opinion"),
    labelHe: 'החברה קיבלה "חוות דעת" חייבת בדיווח המאפשרת יתרון מס, כאמור בסעיף 131ד לפקודה',
  },
  {
    key: 'tookReportablePosition',
    field: '1030',
    label: t('The company took a reportable position'),
    labelHe:
      'החברה נקטה בעמדה חייבת בדיווח הכלולה ברשימה שפרסמה רשות המסים כאמור בסעיף 131ה לפקודה',
  },
] as const satisfies readonly DeclarationField[];

/** Optional declarations the form answers yes or no (blank when not answered). */
export const OPTIONAL_YES_NO_DECLARATIONS = [
  {
    key: 'requestsAdvancePayments',
    field: '883',
    label: t('The company requests advance payments'),
    labelHe: 'החברה דורשת מקדמות בגין הוצאות עודפות ששולמו בשנים קודמות וטרם קוזזו מהמס',
  },
  {
    key: 'hasBuildingIncome',
    field: '884',
    label: t('The company has income from a building'),
    labelHe: 'חברה שיש לה הכנסות מבנין לפי סעיף 8א(ג) לפקודה: דיווח על סיום בניית הפרוייקט',
  },
  {
    key: 'partOfMultinationalGroup',
    field: '1033',
    label: t('The company is part of a multinational group'),
    labelHe: 'החברה היא חלק מקבוצה רב לאומית כמשמעותה בסעיף 85א',
  },
  // A mark in tax year 2024 ("no" is written like blank); a required yes/no from tax year 2025
  {
    key: 'fewMembersCompany62A',
    field: '1032',
    label: t('Company of few members (section 62A); required from tax year 2025'),
    labelHe: 'החברה היא חברת מעטים שחל עליה סעיף 62א לפקודה',
  },
  // The form has this field from tax year 2025; the report of an earlier year leaves it out
  {
    key: 'undistributedProfitsSection6Applies',
    field: '1103',
    label: t(
      'Section 6 of the temporary order on undistributed profits applies to the company in the tax year (from tax year 2025)',
    ),
    labelHe: 'בשנת המס חל על החברה סעיף 6 להוראת השעה רווחים לא מחולקים',
  },
] as const satisfies readonly DeclarationField[];

/** Optional declarations the form only marks (checked = marked, unchecked = left blank). */
export const OPTIONAL_FLAG_DECLARATIONS = [
  {
    key: 'financialStatementsAttached',
    field: '835',
    label: t('Financial statements and reconciliation report attached'),
    labelHe: 'צורפו לדוח דוחות כספיים ודו"ח התאמה לצרכי מס ודוחות נוספים כנדרש בחוק ובתקנות',
  },
  {
    key: 'isHouseCompany',
    field: '846',
    label: t('House company'),
    labelHe: 'החברה היא "חברת בית" לפי סעיף 64 לפקודה. יש לצרף טופס 246/א',
  },
  {
    key: 'form1343Attached',
    field: '847',
    label: t('Form 1343 attached'),
    labelHe: 'הוגש טופס 1343 - ניכוי נוסף בשל פחת, בהתאם להוראות ממשיכות לחוק התיאומים',
  },
  {
    key: 'form1344Attached',
    field: '848',
    label: t('Form 1344 attached'),
    labelHe: 'הוגש טופס 1344 - הפסדים מועברים',
  },
  {
    key: 'claimsCapitalInvestmentLawBenefits',
    field: '849',
    label: t('Claims benefits under the Law for the Encouragement of Capital Investments'),
    labelHe:
      'נתבעות הטבות לפי חוק לעידוד השקעות הון, התשי"ט-1959, יש לצרף טפסים ואישורי ביצוע כנדרש בחוק',
  },
  {
    key: 'preferredEnterprise',
    field: '850',
    label: t('Preferred enterprise'),
    labelHe: 'במפעל מועדף/טכנולוגי, יש לצרף טופס 901א וכן טופס 973 בכל אחת משנות ההטבה',
  },
  {
    key: 'dividendDistributed',
    field: '862',
    label: t('Dividend distributed'),
    labelHe: 'חולק דיבידנד בשנת המס. יש למלא דוח על חלוקת דיבידנד על גבי טופס 1214ב',
  },
  {
    key: 'foreignInvestors',
    field: '874',
    label: t('Foreign investors'),
    labelHe: 'החברה היא חברת משקיעי חוץ המנהלת ספרים עפ"י התקנות הדולריות',
  },
  {
    key: 'partnerInPartnership',
    field: '876',
    label: t('The company is a partner in a partnership'),
    labelHe: 'התאגיד שותף בשותפות. יש לצרף טופס 1504',
  },
  {
    key: 'isKibbutz',
    field: '877',
    label: t('Kibbutz'),
    labelHe: 'קיבוץ - יש לצרף טופס 1228, קיבוץ מתחדש - יצרף בנוסף טופס 1229 ו-1229א',
  },
  {
    key: 'isTrustBeneficiary',
    field: '886',
    label: t('The company is a trust beneficiary'),
    labelHe:
      'החברה היא נהנה בנאמנות שממנה היו לה חלוקות (פטורות/חייבות) בשנת המס כהגדרתן בסעיף 75ג, הרשומות בדוח זה בשדה 271',
  },
  {
    key: 'nonDeductibleSalaryExpenses',
    field: '1031',
    label: t('There are salary expenses not allowed as a deduction'),
    labelHe: 'קיימות הוצאות שכר שלא מותרות בניכוי לפי סעיף 32(17) לפקודה, מצ"ב טופס 1347',
  },
  {
    key: 'noBankAccount',
    field: '1064',
    label: t('The company has no bank account'),
    labelHe: 'סימון – לא קיים חשבון בנק',
  },
  // 833 only forces "yes": a stored `false` reads back unchecked and is then left out, which lets
  // the report derive the answer from the appendices, as `false` would
  {
    key: 'hasCapitalGainsAppendix',
    field: '833',
    label: t(
      'Force "capital-gains appendix exists" (otherwise derived from the appendices and the untransmitted count)',
    ),
    labelHe: 'קיים נספח רווח הון',
  },
] as const satisfies readonly DeclarationField[];

export type RequiredDeclarationKey = (typeof REQUIRED_DECLARATIONS)[number]['key'];
export type OptionalYesNoDeclarationKey = (typeof OPTIONAL_YES_NO_DECLARATIONS)[number]['key'];
export type FlagDeclarationKey = (typeof OPTIONAL_FLAG_DECLARATIONS)[number]['key'];
export type TriStateKey = RequiredDeclarationKey | OptionalYesNoDeclarationKey;

/**
 * Every member of the declarations input has a control: the catalogues above, plus the selects,
 * the nested toggles and the reportable positions. A new input member fails to compile here.
 */
export type _DeclarationsInputCovered = AssertNever<
  Exclude<
    keyof Report1214DeclarationsInput,
    | TriStateKey
    | FlagDeclarationKey
    | 'reportablePositions'
    | 'form6111Obligation'
    | 'form6111TurnoverThreshold'
    | 'consolidatedReport'
    | 'familyCompany'
    | 'beneficiaryEnterprise'
    | 'specialYear'
  >
>;

const TRI_STATE_KEYS = [
  ...REQUIRED_DECLARATIONS.map(item => item.key),
  ...OPTIONAL_YES_NO_DECLARATIONS.map(item => item.key),
] as [TriStateKey, ...TriStateKey[]];
const FLAG_KEYS = OPTIONAL_FLAG_DECLARATIONS.map(item => item.key) as [
  FlagDeclarationKey,
  ...FlagDeclarationKey[],
];

/**
 * The unanswered 834: the report sets it from the turnover (code 094) against the year's
 * threshold, and an answer here overrides that.
 */
export const FORM_6111_OBLIGATION_UNSET_LABEL = t('Not answered: follow the turnover (094)');

/** Reportable positions the form has room for; more can be saved, the report validation flags it. */
export const FORM_1214_MAX_REPORTABLE_POSITIONS = 5;

/** The declarations as the API reads them back. */
export type DeclarationsValue = Partial<
  Record<TriStateKey | FlagDeclarationKey, boolean | null>
> & {
  reportablePositions?: readonly number[] | null;
  form6111Obligation?: Report1214Form6111Obligation | null;
  /** The turnover above which form 6111 is due, as stored for the profile's year. */
  form6111TurnoverThreshold?: number | null;
  consolidatedReport?: Report1214ConsolidatedReport | null;
  familyCompany?: { representativeFileNumber: string } | null;
  beneficiaryEnterprise?: { noticeDate: TimelessDateString } | null;
  specialYear?: { balanceSheetDate: TimelessDateString } | null;
};

const triStateSchema = z.enum(['yes', 'no', '']);
const dateSchema = z.string();

export const declarationsFormSchema = z
  .object({
    answers: z.record(z.enum(TRI_STATE_KEYS), triStateSchema),
    flags: z.record(z.enum(FLAG_KEYS), z.boolean()),
    form6111Obligation: z.union([z.enum(Report1214Form6111Obligation), z.literal('')]),
    form6111TurnoverThreshold: z.string(),
    consolidatedReport: z.union([z.enum(Report1214ConsolidatedReport), z.literal('')]),
    isFamilyCompany: z.boolean(),
    representativeFileNumber: z.string(),
    isBeneficiaryEnterprise: z.boolean(),
    beneficiaryNoticeDate: dateSchema,
    isSpecialYear: z.boolean(),
    specialYearBalanceSheetDate: dateSchema,
    reportablePositions: z.array(z.object({ value: z.string() })),
  })
  .superRefine((form, ctx) => {
    if (form.isFamilyCompany && !/^\d{1,9}$/.test(form.representativeFileNumber.trim())) {
      ctx.addIssue({
        code: 'custom',
        path: ['representativeFileNumber'],
        message: t('1 to 9 digits'),
      });
    }
    if (form.form6111TurnoverThreshold.trim() && thresholdFromForm(form) === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['form6111TurnoverThreshold'],
        message: t('A whole amount in shekels, such as 256,410'),
      });
    }
    if (form.isBeneficiaryEnterprise && !isIsoDate(form.beneficiaryNoticeDate)) {
      ctx.addIssue({ code: 'custom', path: ['beneficiaryNoticeDate'], message: t('Pick a date') });
    }
    if (form.isSpecialYear && !isIsoDate(form.specialYearBalanceSheetDate)) {
      ctx.addIssue({
        code: 'custom',
        path: ['specialYearBalanceSheetDate'],
        message: t('Pick a date'),
      });
    }
    // The positions are shown, saved and checked only while 1030 is answered yes
    const positions = form.answers.tookReportablePosition === 'yes' ? form.reportablePositions : [];
    for (const [index, position] of positions.entries()) {
      const value = position.value.trim();
      if (value === '') {
        continue;
      }
      const number = Number(value);
      if (!/^\d+$/.test(value) || number < 1 || number > 999) {
        ctx.addIssue({
          code: 'custom',
          path: ['reportablePositions', index, 'value'],
          message: t('A whole number from 1 to 999'),
        });
      }
    }
  });

export type DeclarationsFormState = z.infer<typeof declarationsFormSchema>;

/** The typed threshold as a number (thousands separators allowed); `undefined` when it is not one. */
function thresholdFromForm(form: { form6111TurnoverThreshold: string }): number | undefined {
  const digits = form.form6111TurnoverThreshold.trim().replaceAll(',', '');
  const amount = Number(digits);
  return /^\d{1,9}$/.test(digits) && amount >= 1 && amount <= 100_000_000 ? amount : undefined;
}

function isIsoDate(value: string): value is TimelessDateString {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

/**
 * What the business's tax incentive regimes of the year say about item 9 (`declarationDefaults`
 * of the report): the report answers "yes" where the profile leaves the declaration unset.
 */
export type RegimeDeclarationDefaults = {
  readonly claimsCapitalInvestmentLawBenefits: boolean;
  readonly preferredEnterprise: boolean;
};

/**
 * The flags of item 9 the report marks from the tax incentive regimes: the profile stores no
 * answer and the regimes say yes. As in the report, a stored "no" to 849 leaves 850 unanswered.
 */
export function regimeDefaultedFlags(
  declarations: DeclarationsValue | null | undefined,
  regimeDefaults: RegimeDeclarationDefaults | null | undefined,
): ReadonlySet<FlagDeclarationKey> {
  const defaulted = new Set<FlagDeclarationKey>();
  if (!regimeDefaults) {
    return defaulted;
  }
  const unset = (key: FlagDeclarationKey): boolean => typeof declarations?.[key] !== 'boolean';
  if (
    regimeDefaults.claimsCapitalInvestmentLawBenefits &&
    unset('claimsCapitalInvestmentLawBenefits')
  ) {
    defaulted.add('claimsCapitalInvestmentLawBenefits');
  }
  if (
    regimeDefaults.preferredEnterprise &&
    unset('preferredEnterprise') &&
    declarations?.claimsCapitalInvestmentLawBenefits !== false
  ) {
    defaulted.add('preferredEnterprise');
  }
  return defaulted;
}

export function declarationsToForm(
  declarations: DeclarationsValue | null | undefined,
  /** Flags the report marks from the tax incentive regimes show as marked while unset. */
  regimeDefaults?: RegimeDeclarationDefaults | null,
): DeclarationsFormState {
  const defaulted = regimeDefaultedFlags(declarations, regimeDefaults);
  return {
    answers: Object.fromEntries(
      TRI_STATE_KEYS.map(key => [key, booleanToTriState(declarations?.[key])]),
    ) as Record<TriStateKey, TriState>,
    flags: Object.fromEntries(
      FLAG_KEYS.map(key => [key, declarations?.[key] === true || defaulted.has(key)]),
    ) as Record<FlagDeclarationKey, boolean>,
    form6111Obligation: declarations?.form6111Obligation ?? '',
    form6111TurnoverThreshold:
      declarations?.form6111TurnoverThreshold == null
        ? ''
        : String(declarations.form6111TurnoverThreshold),
    consolidatedReport: declarations?.consolidatedReport ?? '',
    isFamilyCompany: !!declarations?.familyCompany,
    representativeFileNumber: text(declarations?.familyCompany?.representativeFileNumber),
    isBeneficiaryEnterprise: !!declarations?.beneficiaryEnterprise,
    beneficiaryNoticeDate: text(declarations?.beneficiaryEnterprise?.noticeDate),
    isSpecialYear: !!declarations?.specialYear,
    specialYearBalanceSheetDate: text(declarations?.specialYear?.balanceSheetDate),
    reportablePositions: (declarations?.reportablePositions ?? []).map(position => ({
      value: String(position),
    })),
  };
}

/** The filled-in reportable positions, as numbers (blank rows dropped). */
export function reportablePositionsFromForm(
  positions: DeclarationsFormState['reportablePositions'],
): number[] {
  return positions
    .map(position => position.value.trim())
    .filter(value => value !== '')
    .map(Number);
}

/**
 * The whole `declarations` block to save; `null` (clear) when nothing is answered. A flag that is
 * not marked and an unanswered yes/no are left out; a nested object is sent only while its toggle
 * is on. The reportable positions are sent only while 1030 (`tookReportablePosition`) is answered
 * yes; otherwise they are left out, which clears any stored ones.
 *
 * A flag the report marks from the tax incentive regimes (`regimeDefaults`) is left out while it
 * stays marked, so it keeps following the regimes; unmarked, it is saved as an explicit `false`,
 * the only answer that stops the report from marking it again.
 */
export function declarationsFormToInput(
  form: DeclarationsFormState,
  /**
   * The stored block. A flag stored as an explicit `false` (set through the API) that is still not
   * marked stays `false`: left out, the report could fill it in again from a default.
   */
  stored?: DeclarationsValue | null,
  regimeDefaults?: RegimeDeclarationDefaults | null,
): Report1214DeclarationsInput | null {
  const defaulted = regimeDefaultedFlags(stored, regimeDefaults);
  const input: Report1214DeclarationsInput = {};
  for (const key of TRI_STATE_KEYS) {
    const value = triStateToBoolean(form.answers[key] ?? '');
    if (value !== null) {
      input[key] = value;
    }
  }
  for (const key of FLAG_KEYS) {
    if (form.flags[key]) {
      if (!defaulted.has(key)) {
        input[key] = true;
      }
    } else if (stored?.[key] === false || defaulted.has(key)) {
      input[key] = false;
    }
  }
  if (form.form6111Obligation) {
    input.form6111Obligation = form.form6111Obligation;
  }
  const threshold = thresholdFromForm(form);
  if (threshold !== undefined) {
    input.form6111TurnoverThreshold = threshold;
  }
  if (form.consolidatedReport) {
    input.consolidatedReport = form.consolidatedReport;
  }
  if (form.isFamilyCompany) {
    input.familyCompany = { representativeFileNumber: form.representativeFileNumber.trim() };
  }
  if (form.isBeneficiaryEnterprise && isIsoDate(form.beneficiaryNoticeDate)) {
    input.beneficiaryEnterprise = {
      noticeDate: form.beneficiaryNoticeDate.trim() as TimelessDateString,
    };
  }
  if (form.isSpecialYear && isIsoDate(form.specialYearBalanceSheetDate)) {
    input.specialYear = {
      balanceSheetDate: form.specialYearBalanceSheetDate.trim() as TimelessDateString,
    };
  }
  const positions =
    form.answers.tookReportablePosition === 'yes'
      ? reportablePositionsFromForm(form.reportablePositions)
      : [];
  if (positions.length > 0) {
    input.reportablePositions = positions;
  }
  return Object.keys(input).length === 0 ? null : input;
}
