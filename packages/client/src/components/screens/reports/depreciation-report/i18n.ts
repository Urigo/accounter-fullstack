import { useCallback } from 'react';
import { language } from '../../../../i18n/index.js';

/** UI language of the on-screen depreciation report */
export type ReportLang = 'en' | 'he';

export const REPORT_LANG_QUERY_PARAM = 'lang';

/** Reads a `lang` query param value; without one, the report is in the interface's language */
export function parseReportLang(value: string | null | undefined): ReportLang {
  return value === 'he' || value === 'en' ? value : language;
}

/**
 * Report labels. Hebrew column titles follow official form 1342 (יא) and the accountant's
 * working paper; columns the form doesn't have use standard Hebrew accounting terms.
 * `{name}` placeholders are filled by `t`.
 */
export const LABELS = {
  // Page
  pageTitle: { en: 'Depreciation Report', he: 'דוח פחת' },
  pageDescription: { en: 'Depreciation Report for {year}', he: 'דוח פחת לשנת {year}' },
  languageToggle: { en: 'Report language', he: 'שפת הדוח' },
  printForm1342: { en: 'Print form 1342 / PDF', he: 'הדפסת טופס 1342 / PDF' },
  exportForm1342Xlsx: { en: 'Export form 1342 (XLSX)', he: 'ייצוא טופס 1342 (XLSX)' },
  exportForm1342XlsxFailed: {
    en: 'Failed to export form 1342 (XLSX)',
    he: 'ייצוא טופס 1342 (XLSX) נכשל',
  },

  // Main table: group headers (form 1342 row 11)
  listOfAssetsAndCosts: { en: 'List of Assets and Costs', he: 'פרטי הנכסים ומחירם' },
  depreciation: { en: 'Depreciation', he: 'הפחת' },
  remaining: { en: 'Remaining', he: 'יתרה להפחתה' },

  // Main table: column headers (form 1342 row 13)
  assetsList: { en: 'Assets List and Descriptions', he: 'רשימת הנכסים ותיאורם' },
  purchaseDate: { en: 'Date of Purchase', he: 'תאריך הרכישה או השינוי' },
  activationDate: { en: 'Activation Date', he: 'תאריך הפעלת הנכס' },
  originalCost: { en: 'Original Cost', he: 'המחיר המקורי' },
  yearChanges: { en: 'Changes During the Year', he: 'שינויי השנה' },
  yearDisposals: { en: 'Disposals During the Year', he: 'גריעות השנה' },
  yearCostRefunds: { en: 'Cost Refunds During the Year', he: 'החזרי עלות השנה' },
  totalDepreciableAssets: { en: 'Total Depreciable Assets', he: 'סה"כ נכסים בני פחת' },
  statutoryRate: { en: 'Statutory Depreciation Rate', he: 'שיעור הפחת הקבוע עפ"י דין' },
  claimedRate: { en: 'Claimed Depreciation Rate', he: 'שיעור הפחת הנתבע' },
  yearClaimedDepreciation: { en: 'Depreciation Claimed This Year', he: 'הפחת הנתבע השנה' },
  pastYearsAccumulatedDepreciation: {
    en: 'Previous Tax Years Accumulated Depreciation',
    he: 'פחת נצבר בשנות מס קודמות',
  },
  disposalsDepreciation: { en: 'Depreciation of Disposals', he: 'פחת בגין גריעות' },
  depreciationCorrection: { en: 'Depreciation Correction', he: 'תיקון פחת' },
  totalDepreciation: { en: 'Total Depreciation', he: 'סה"כ פחת' },
  netBookValue: { en: 'Net Book Value', he: 'עלות מופחתת' },
  charge: { en: 'Charge', he: 'חיוב' },

  // Main table: rows
  category: { en: 'Category {n}', he: 'קבוצה {n}' },
  disposedOn: { en: 'Disposed', he: 'נגרע' },
  groupTotal: { en: 'Group Total', he: 'סה"כ לקבוצה' },
  overallTotal: { en: 'Overall Total', he: 'סה"כ כללי' },

  // Disposals and cost refunds tables
  disposalsTitle: { en: 'Disposals During the Year', he: 'גריעות השנה' },
  costRefundsTitle: { en: 'Cost Refunds During the Year', he: 'החזרי עלות השנה' },
  asset: { en: 'Asset', he: 'נכס' },
  disposalDate: { en: 'Disposal Date', he: 'תאריך הגריעה' },
  disposalType: { en: 'Type', he: 'סוג' },
  disposedCost: { en: 'Disposed Cost', he: 'עלות שנגרעה' },
  accumulatedDepreciation: { en: 'Accumulated Depreciation', he: 'פחת נצבר' },
  proceeds: { en: 'Proceeds', he: 'תמורה' },
  gainLoss: { en: 'Gain / (Loss)', he: 'רווח / (הפסד)' },
  refundDate: { en: 'Refund Date', he: 'תאריך ההחזר' },
  refundMode: { en: 'Mode', he: 'אופן התיקון' },
  costReduction: { en: 'Cost Reduction', he: 'הפחתת עלות' },
  total: { en: 'Total', he: 'סה"כ' },

  // Enum values
  disposalTypeSale: { en: 'Sale', he: 'מכירה' },
  disposalTypeCostRefund: { en: 'Cost refund', he: 'החזר עלות' },
  disposalTypeWriteOff: { en: 'Write-off', he: 'גריעה / השמדה' },
  refundModeFromActivation: { en: 'From activation', he: 'ממועד הפעלת הנכס' },
  refundModeFromRefundDate: { en: 'From refund date', he: 'ממועד ההחזר' },

  // Filters
  filterYear: { en: 'Year', he: 'שנת המס' },
  filterYearRequired: { en: 'Year is required', he: 'יש להזין שנת מס' },
  filterYearInvalid: {
    en: 'Enter a year from {min} to {max}',
    he: 'יש להזין שנת מס בין {min} ל-{max}',
  },
  filterOwner: { en: 'Owner', he: 'בעלים' },
  filterOwnerPlaceholder: { en: 'Select an owner', he: 'בחירת בעלים' },
  filterSubmit: { en: 'Filter', he: 'סינון' },
} as const satisfies Record<string, { en: string; he: string }>;

export type LabelKey = keyof typeof LABELS;

export type TranslateFn = (key: LabelKey, params?: Record<string, string | number>) => string;

/** Looks up a label and fills its `{name}` placeholders; unknown placeholders are left as is */
export function t(
  lang: ReportLang,
  key: LabelKey,
  params?: Record<string, string | number>,
): string {
  const template: string = LABELS[key][lang];
  if (!params) {
    return template;
  }
  return template.replaceAll(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** `t` bound to a language, stable for as long as the language is */
export function useReportLabels(lang: ReportLang): TranslateFn {
  return useCallback<TranslateFn>((key, params) => t(lang, key, params), [lang]);
}
