import {
  AccountingMethod,
  AccountingSystem,
  AuditOpinionType,
  BusinessType,
  CurrencyType,
  IfrsReportingOption,
  ReportingMethod,
} from '../../../../gql/schema-types.js';

export const getBusinessTypeText = (type?: BusinessType | null) => {
  switch (type) {
    case BusinessType.Industrial:
      return 'תעשייתי';
    case BusinessType.Commercial:
      return 'מסחרי';
    case BusinessType.Service:
      return 'נותני שירותים';
    case BusinessType.Multiple:
      return 'הדיווח כולל יותר מעסק אחד';
    case BusinessType.Combination:
      return 'שילוב';
    default:
      return '';
  }
};

export const getReportingMethodText = (method: ReportingMethod) => {
  switch (method) {
    case ReportingMethod.Cash:
      return 'מזומן';
    case ReportingMethod.Accrual:
      return 'מצטבר';
    case ReportingMethod.DollarRegulations:
      return 'לפי תקנות דולריות';
    default:
      return '';
  }
};

export const getCurrencyTypeText = (type: CurrencyType) => {
  switch (type) {
    case CurrencyType.Shekels:
      return 'שקלים';
    case CurrencyType.Dollars:
      return 'דולרים';
    default:
      return '';
  }
};

export const getAccountingMethodText = (method: AccountingMethod) => {
  switch (method) {
    case AccountingMethod.DoubleEntry:
      return 'כפולה';
    case AccountingMethod.SingleEntry:
      return 'חד-צידית';
    default:
      return '';
  }
};

export const getAccountingSystemText = (system: AccountingSystem) => {
  switch (system) {
    case AccountingSystem.Computerized:
      return 'ממוחשב';
    case AccountingSystem.Manual:
      return 'ידני';
    default:
      return '';
  }
};

export const getIfrsReportingOptionText = (option?: IfrsReportingOption | null) => {
  switch (option) {
    case IfrsReportingOption.Option_1:
      return 'חלופה 1 בהוראת ביצוע 7/2010';
    case IfrsReportingOption.Option_2Adjustments:
      return 'חלופה 2 בהוראת ביצוע 7/2010 (עם התאמות חשבונאיות)';
    case IfrsReportingOption.Option_3Adjustments:
      return 'חלופה 3 בהוראת ביצוע 7/2010 (עם התאמות חשבונאיות)';
    case IfrsReportingOption.None:
      return 'אין יישום תקני חשבונאות';
    default:
      return '';
  }
};

export const getAuditOpinionTypeText = (type?: AuditOpinionType | null) => {
  switch (type) {
    case AuditOpinionType.Unqualified:
      return 'נוסח אחיד (בלתי מסוייג)';
    case AuditOpinionType.UnqualifiedWithGoingConcern:
      return 'בנוסח אחיד עם הפניית תשומת לב להערת עסק חי';
    case AuditOpinionType.UnqualifiedWithOtherEmphases:
      return 'בנוסח אחיד עם הפניית תשומת לב אחרת';
    case AuditOpinionType.Qualified:
      return 'הסתייגות';
    case AuditOpinionType.Adverse:
      return 'שלילית';
    case AuditOpinionType.Disclaimer:
      return 'המנעות';
    case AuditOpinionType.None:
      return 'אין חוות דעת';
    default:
      return '';
  }
};

/**
 * The values the SHAAM file carries where the form's answer is "no": a software registration number
 * of all nines, and the year 9999 for a business that does not apply IFRS. The server sends them
 * as the header's values, so the screen reads each as "not set".
 */
const NO_SOFTWARE_REGISTRATION_NUMBER = '99999999';
const NO_IFRS_IMPLEMENTATION_YEAR = '9999';

/** The software registration number, or none when the header carries the file's "no" value */
export const softwareRegistrationNumberOf = (value?: string | null): string | null =>
  value && value !== NO_SOFTWARE_REGISTRATION_NUMBER ? value : null;

/** The IFRS implementation year, or none when the header carries the file's "no" value */
export const ifrsImplementationYearOf = (value?: string | null): string | null =>
  value && value !== NO_IFRS_IMPLEMENTATION_YEAR ? value : null;

/** An answer to one of the form's choice questions: its number in the SHAAM file and its text */
export type ChoiceOption<T extends string> = { value: T; code: number; text: string };

const options = <T extends string>(
  getText: (value: T) => string,
  codes: readonly (readonly [T, number])[],
): ChoiceOption<T>[] => codes.map(([value, code]) => ({ value, code, text: getText(value) }));

/**
 * The answers of each choice question, in the order form 6111 prints them. `code` is the number
 * the SHAAM file carries. It is the number the paper form prints too, except for a report of more
 * than one business, which the paper numbers 99 and the file 4.
 */
export const BUSINESS_TYPE_OPTIONS = options<BusinessType>(getBusinessTypeText, [
  [BusinessType.Industrial, 1],
  [BusinessType.Commercial, 2],
  [BusinessType.Service, 3],
  [BusinessType.Multiple, 4],
  // not on the paper form: shown only when it is the business's value
  [BusinessType.Combination, 99],
]);

export const REPORTING_METHOD_OPTIONS = options<ReportingMethod>(getReportingMethodText, [
  [ReportingMethod.Cash, 1],
  [ReportingMethod.Accrual, 2],
  [ReportingMethod.DollarRegulations, 9],
]);

export const CURRENCY_TYPE_OPTIONS: ChoiceOption<CurrencyType>[] = [
  { value: CurrencyType.Shekels, code: 1, text: 'הסכומים בשקלים' },
  { value: CurrencyType.Dollars, code: 2, text: 'הסכומים בדולרים' },
];

export const ACCOUNTING_METHOD_OPTIONS = options<AccountingMethod>(getAccountingMethodText, [
  [AccountingMethod.SingleEntry, 1],
  [AccountingMethod.DoubleEntry, 2],
]);

export const ACCOUNTING_SYSTEM_OPTIONS = options<AccountingSystem>(getAccountingSystemText, [
  [AccountingSystem.Manual, 1],
  [AccountingSystem.Computerized, 2],
]);

export const IFRS_REPORTING_OPTIONS = options<IfrsReportingOption>(getIfrsReportingOptionText, [
  [IfrsReportingOption.Option_1, 1],
  [IfrsReportingOption.Option_2Adjustments, 2],
  [IfrsReportingOption.Option_3Adjustments, 3],
  [IfrsReportingOption.None, 9],
]);

export const AUDIT_OPINION_OPTIONS = options<AuditOpinionType>(getAuditOpinionTypeText, [
  [AuditOpinionType.Unqualified, 1],
  [AuditOpinionType.UnqualifiedWithGoingConcern, 2],
  [AuditOpinionType.UnqualifiedWithOtherEmphases, 3],
  [AuditOpinionType.Qualified, 4],
  [AuditOpinionType.Adverse, 5],
  [AuditOpinionType.Disclaimer, 6],
  [AuditOpinionType.None, 9],
]);

/** An answer as a select lists it: its number and its text, e.g. `2 - מצטבר` */
export const choiceOptionLabel = (option: { code: number; text: string }): string =>
  `${option.code} - ${option.text}`;
