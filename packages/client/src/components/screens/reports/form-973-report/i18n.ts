import { useCallback } from 'react';
import type { ReportLang } from '../depreciation-report/i18n.js';

export type { ReportLang };

/**
 * Labels of the form 973 profile editor, in English and Hebrew, the way the depreciation report
 * keeps its own. Hebrew names the parts, rows and fields of form 973 as the form does (חלק ד,
 * שורה 21, שדה 5). `{name}` placeholders are filled by `t`.
 */
export const LABELS = {
  // Dialog
  dialogTitle: { en: 'Form 973 profile, {year}', he: 'פרופיל טופס 973 לשנת {year}' },
  dialogDescription: {
    en: 'What the books cannot supply. Each block you change is saved whole; blocks you leave alone are kept.',
    he: 'מה שאי אפשר להפיק מהספרים. כל חלק שתשנו נשמר במלואו; חלקים שלא תשנו נשארים כפי שהם.',
  },
  languageToggle: { en: 'Profile language', he: 'שפת הפרופיל' },
  formLabel: { en: 'Form 973 profile {year}', he: 'פרופיל טופס 973 לשנת {year}' },
  cancel: { en: 'Cancel', he: 'ביטול' },
  saveProfile: { en: 'Save profile', he: 'שמירת הפרופיל' },
  remove: { en: 'Remove', he: 'הסרה' },

  // Yes / no / not set
  yes: { en: 'Yes', he: 'כן' },
  no: { en: 'No', he: 'לא' },
  notSet: { en: 'Not set', he: 'לא נקבע' },
  inherit: { en: 'Inherit', he: 'בירושה' },

  // Block: group figures
  groupFiguresTitle: { en: 'Group figures', he: 'נתוני הקבוצה' },
  groupFiguresDescription: {
    en: 'Group revenue (field 6) and the whole group’s employees and salaries (Part E rows 32 and 34).',
    he: 'הכנסות הקבוצה (שדה 6), ומספר העובדים והשכר בקבוצה כולה (חלק ה, שורות 32 ו-34).',
  },
  groupRevenueBillions: { en: 'Group revenue (NIS billions)', he: 'הכנסות הקבוצה (מיליארדי ש"ח)' },
  groupRevenueBillionsHint: {
    en: '10 or more makes a special preferred technological enterprise',
    he: '10 ומעלה הופך אותו למפעל טכנולוגי מועדף מיוחד',
  },
  groupEmployees: { en: 'Group employees', he: 'עובדים בקבוצה' },
  groupSalaries: { en: 'Group salaries (NIS)', he: 'שכר בקבוצה (ש"ח)' },

  // Block: Part E baseline
  partEBaselineTitle: { en: 'Part E baseline', he: 'נתוני בסיס לחלק ה' },
  partEBaselineDescription: {
    en: 'The two-year average before the first benefit year, a fixed fact. A year without its own baseline uses the latest earlier one.',
    he: 'הממוצע של שתי השנים שלפני שנת ההטבה הראשונה, נתון קבוע. שנה בלי נתוני בסיס משלה משתמשת באלה של השנה הקודמת האחרונה שיש לה.',
  },
  baselineIsraelEmployees: { en: 'Employees in Israel', he: 'עובדים בישראל' },
  baselineGroupEmployees: { en: 'Employees in the group', he: 'עובדים בקבוצה' },
  baselineIsraelSalaries: { en: 'Salaries in Israel (NIS)', he: 'שכר בישראל (ש"ח)' },
  baselineGroupSalaries: { en: 'Salaries in the group (NIS)', he: 'שכר בקבוצה (ש"ח)' },
  inheritedBaseline: {
    en: 'This year has no baseline of its own. The figures below are inherited from {sourceYear} and follow any change made there. Saving this section stores all four figures for {year}, and for the years after it that inherit, in place of the {sourceYear} ones. To stop inheriting, clear the baseline in {sourceYear}.',
    he: 'לשנה זו אין נתוני בסיס משלה. הנתונים שלהלן עוברים בירושה מ-{sourceYear} ומתעדכנים בכל שינוי שנעשה שם. שמירת חלק זה שומרת את ארבעת הנתונים ל-{year}, ולשנים שאחריה שיורשות ממנה, במקום אלה של {sourceYear}. כדי להפסיק את הירושה, מחקו את נתוני הבסיס ב-{sourceYear}.',
  },

  // Block: competitive enterprise
  competitiveEnterpriseTitle: { en: 'Competitive enterprise (field 5)', he: 'מפעל תחרותי (שדה 5)' },
  competitiveEnterpriseDescription: {
    en: 'Tick one at most: the report raises an issue when both are yes. The direct answer replaces the one derived from the 901א tests.',
    he: 'סמנו אחד לכל היותר: הדוח מתריע כששניהם "כן". התשובה הישירה מחליפה את זו שנגזרת ממבחני טופס 901א.',
  },
  indirectCompetitive: { en: 'Indirect competitive enterprise', he: 'מפעל תחרותי עקיף' },
  directCompetitiveOverride: {
    en: 'Direct competitive enterprise (replaces the derived one)',
    he: 'מפעל תחרותי ישיר (מחליף את הנגזר)',
  },

  // Block: regulation 10
  regulation10Title: { en: 'Regulation 10 (field 7)', he: 'תקנה 10 (שדה 7)' },
  regulation10Description: {
    en: 'The transitional provision, which applied only to tax years up to 2021.',
    he: 'הוראת המעבר, שחלה רק על שנות מס עד 2021.',
  },
  regulation10Applied: { en: 'Regulation 10 applied', he: 'תקנה 10 חלה' },

  // Block: declaration
  declarationTitle: { en: 'Declaration', he: 'הצהרה' },
  declarationDescription: {
    en: 'Who signs the declaration, and the date. The signature and the stamp are by hand.',
    he: 'מי חותם על ההצהרה, ובאיזה תאריך. החתימה והחותמת בכתב יד.',
  },
  signerName: { en: 'Name', he: 'שם' },
  signerRole: { en: 'Role', he: 'תפקיד' },
  signedOn: { en: 'Date', he: 'תאריך' },

  // Block: Part F attribution
  partFInputsTitle: {
    en: 'Part F attribution (technological enterprise)',
    he: 'ייחוס בחלק ו (מפעל טכנולוגי)',
  },
  partFInputsDescription: {
    en: 'Income attributed to production (row 36) and to marketing (row 37), in NIS. Each reduces the income that row 35 takes the nexus ratio of. This year only: nothing is inherited from earlier years. Leave empty for none.',
    he: 'הכנסה המיוחסת לייצור (שורה 36) ולשיווק (שורה 37), בש"ח. כל אחת מקטינה את ההכנסה ששורה 35 מחילה עליה את יחס הנקסוס. לשנה זו בלבד: דבר אינו עובר בירושה משנים קודמות. השאירו ריק אם אין.',
  },
  productionAttribution: { en: 'Attributed to production (row 36)', he: 'מיוחס לייצור (שורה 36)' },
  productionAttributionHint: {
    en: 'Direct production costs plus 10%, or a transfer-pricing figure. Not the cost of sales',
    he: 'עלויות הייצור הישירות בתוספת 10%, או נתון ממחירי העברה. לא עלות המכר',
  },
  marketingAttribution: { en: 'Attributed to marketing (row 37)', he: 'מיוחס לשיווק (שורה 37)' },
  marketingAttributionHint: {
    en: 'A transfer-pricing figure; empty when none',
    he: 'נתון ממחירי העברה; ריק אם אין',
  },

  // Part D inputs
  partDInputsTitle: { en: 'Part D inputs', he: 'נתוני חלק ד' },
  partDInputsDescription: {
    en: 'R&D that the books cannot tell. Part D counts the R&D of every year since the asset’s development began, so each answer applies to the years after this one until a later year states its own.',
    he: 'מו"פ שאי אפשר ללמוד עליו מהספרים. חלק ד סופר את המו"פ של כל שנה מאז שהחל פיתוח הנכס, ולכן כל תשובה חלה גם על השנים שאחרי שנה זו, עד ששנה מאוחרת יותר קובעת תשובה משלה.',
  },
  unrelatedAbroad: {
    en: 'R&D by an unrelated party abroad is qualifying',
    he: 'מו"פ בחו"ל בידי צד שאינו קשור הוא מזכה',
  },
  unrelatedAbroadRemoves: {
    en: 'Saving as Inherit removes {year}’s answer: an earlier year’s applies again, or the default (yes).',
    he: 'שמירה כ"בירושה" מוחקת את התשובה של {year}: שוב חלה התשובה של שנה קודמת, או ברירת המחדל (כן).',
  },
  savedForYear: {
    en: 'Saved for {year} and for the years after it that inherit.',
    he: 'נשמר ל-{year} ולשנים שאחריה שיורשות ממנה.',
  },
  unrelatedAbroadDefault: {
    en: 'No year up to this one states it: R&D by an unrelated party abroad counts as qualifying (the default).',
    he: 'אף שנה עד שנה זו לא קבעה זאת: מו"פ בחו"ל בידי צד שאינו קשור נחשב מזכה (ברירת המחדל).',
  },
  unrelatedAbroadInForceYes: {
    en: 'In force: yes, from {year}.',
    he: 'בתוקף: כן, החל מ-{year}.',
  },
  unrelatedAbroadInForceNo: { en: 'In force: no, from {year}.', he: 'בתוקף: לא, החל מ-{year}.' },
  unrelatedAbroadInForceYesNoYear: { en: 'In force: yes.', he: 'בתוקף: כן.' },
  unrelatedAbroadInForceNoNoYear: { en: 'In force: no.', he: 'בתוקף: לא.' },
  knowledgeAcquisitions: { en: 'Knowledge acquisitions', he: 'רכישות ידע' },
  knowledgeAcquisitionsRow: { en: 'Knowledge acquisitions (row 21)', he: 'רכישות ידע (שורה 21)' },
  knowledgeAcquisitionsHint: {
    en: 'Acquisitions that were capitalised, so are not in the R&D ledger. The list is kept as a whole: a year that saves one replaces the earlier year’s list from then on.',
    he: 'רכישות שהוונו, ולכן אינן בפנקס המו"פ. הרשימה נשמרת כמכלול: שנה ששומרת רשימה מחליפה את רשימת השנה הקודמת מאותה שנה ואילך.',
  },
  modeNone: { en: 'None from this year on', he: 'אין, משנה זו ואילך' },
  modeList: { en: 'List', he: 'רשימה' },
  acquisitionsRemoves: {
    en: 'Saving as Inherit removes {year}’s list: the latest earlier year’s list applies again.',
    he: 'שמירה כ"בירושה" מוחקת את הרשימה של {year}: שוב חלה הרשימה של השנה הקודמת האחרונה.',
  },
  acquisitionsNoneFrom: {
    en: 'No acquisitions from {year} on. An earlier year’s list stops applying.',
    he: 'אין רכישות מ-{year} ואילך. רשימה של שנה קודמת מפסיקה לחול.',
  },
  acquisitionsNoYear: {
    en: 'No year up to this one lists acquisitions.',
    he: 'אף שנה עד שנה זו אינה מפרטת רכישות.',
  },
  acquisitionsInForceNone: {
    en: 'In force: no acquisitions, from {year}.',
    he: 'בתוקף: אין רכישות, החל מ-{year}.',
  },
  acquisitionsInForceOne: {
    en: 'In force: 1 acquisition, from {year}.',
    he: 'בתוקף: רכישה אחת, החל מ-{year}.',
  },
  acquisitionsInForceMany: {
    en: 'In force: {count} acquisitions, from {year}.',
    he: 'בתוקף: {count} רכישות, החל מ-{year}.',
  },
  acquisitionsPrefilled: {
    en: 'The list starts as the one in force (from {year}): edit it, or start empty.',
    he: 'הרשימה מתחילה מזו שבתוקף (מ-{year}): ערכו אותה, או התחילו מרשימה ריקה.',
  },
  acquisitionsPrefilledNoYear: {
    en: 'The list starts as the one in force: edit it, or start empty.',
    he: 'הרשימה מתחילה מזו שבתוקף: ערכו אותה, או התחילו מרשימה ריקה.',
  },
  acquisitionN: { en: 'Acquisition {n}', he: 'רכישה {n}' },
  acquisitionDescription: { en: 'Description', he: 'תיאור' },
  acquisitionYear: { en: 'Year of acquisition', he: 'שנת הרכישה' },
  acquisitionYearPlaceholder: { en: '{min} to {max}', he: '{min} עד {max}' },
  acquisitionAmount: { en: 'Amount (NIS)', he: 'סכום (ש"ח)' },
  acquisitionLocation: { en: 'Seller’s R&D done', he: 'המו"פ של המוכר בוצע' },
  inIsrael: { en: 'In Israel', he: 'בישראל' },
  abroad: { en: 'Abroad', he: 'בחו"ל' },
  acquisitionQualifying: {
    en: 'Qualifying (regulation 4 or 7 applies)',
    he: 'מזכה (חלה תקנה 4 או 7)',
  },
  removeAcquisition: { en: 'Remove acquisition {n}', he: 'הסרת רכישה {n}' },
  addAcquisition: { en: 'Add acquisition', he: 'הוספת רכישה' },
  toolsInIsrael: {
    en: 'R&D tools used in Israel (row 20)',
    he: 'כלי מו"פ שהשימוש בהם היה בישראל (שורה 20)',
  },
  toolsInIsraelGroup: { en: 'R&D tools used in Israel', he: 'כלי מו"פ שהשימוש בהם היה בישראל' },
  toolsInIsraelHint: {
    en: 'The tax categories of software, cloud services and other tools the company’s developers in Israel work with. Their R&D counts as the enterprise’s own R&D in Israel even when the vendor is abroad: the place of a tool is where it is used. Do not tick a category of subcontractors. Vendors that are related parties, or that have an R&D role of their own, are not affected. The list applies to all the R&D this year’s report counts, purchases of earlier years included, and to later years that inherit it; a year that saves a list replaces the earlier year’s list.',
    he: 'קטגוריות המס של תוכנות, שירותי ענן וכלים אחרים שהמפתחים של החברה בישראל עובדים איתם. המו"פ שלהן נחשב מו"פ של המפעל עצמו בישראל גם כשהספק בחו"ל: מקום ההוצאה על כלי הוא המקום שבו משתמשים בו. אל תסמנו קטגוריה של קבלני משנה. ספקים שהם צדדים קשורים, או שהוגדר להם תפקיד מו"פ משלהם, אינם מושפעים. הרשימה חלה על כל המו"פ שהדוח של שנה זו סופר, כולל רכישות של שנים קודמות, ועל שנים מאוחרות שיורשות אותה; שנה ששומרת רשימה מחליפה את רשימת השנה הקודמת.',
  },
  toolsRemoves: {
    en: 'Saving as Inherit removes {year}’s list: the latest earlier year’s list applies again.',
    he: 'שמירה כ"בירושה" מוחקת את הרשימה של {year}: שוב חלה הרשימה של השנה הקודמת האחרונה.',
  },
  toolsNoneFrom: {
    en: 'No tax category in the reports of {year} and later: a tool bought abroad counts as R&D abroad there, purchases of earlier years included. An earlier year’s list stops applying.',
    he: 'אין קטגוריות מס בדוחות של {year} ואילך: כלי שנרכש בחו"ל נחשב בהם מו"פ בחו"ל, כולל רכישות של שנים קודמות. רשימה של שנה קודמת מפסיקה לחול.',
  },
  toolsNoYear: {
    en: 'No year up to this one lists tax categories: a tool bought abroad counts as R&D abroad.',
    he: 'אף שנה עד שנה זו אינה מפרטת קטגוריות מס: כלי שנרכש בחו"ל נחשב מו"פ בחו"ל.',
  },
  toolsInForceNone: {
    en: 'In force: no tax category, from {year}.',
    he: 'בתוקף: אין קטגוריות מס, החל מ-{year}.',
  },
  toolsInForceOne: {
    en: 'In force: 1 tax category, from {year}.',
    he: 'בתוקף: קטגוריית מס אחת, החל מ-{year}.',
  },
  toolsInForceMany: {
    en: 'In force: {count} tax categories, from {year}.',
    he: 'בתוקף: {count} קטגוריות מס, החל מ-{year}.',
  },
  toolsNoCategories: {
    en: 'The books have no R&D tax category to choose from in the years Part D counts.',
    he: 'אין בספרים קטגוריית מס של מו"פ לבחירה בשנים שחלק ד סופר.',
  },
  toolsUnknownCategory: {
    en: 'Tax category with no R&D in the period ({id})',
    he: 'קטגוריית מס בלי מו"פ בתקופה ({id})',
  },
  startEmpty: { en: 'Start empty', he: 'התחלה מרשימה ריקה' },
  copyInForce: { en: 'Copy the list in force ({year})', he: 'העתקת הרשימה שבתוקף ({year})' },

  // Overrides that match no cell
  staleOverridesTitle: { en: 'Overrides that match no cell', he: 'דריסות שאינן תואמות אף תא' },
  staleOverridesDescription: {
    en: 'These were saved under a cell ID the form does not have, so they change nothing. Remove them.',
    he: 'אלה נשמרו תחת מזהה תא שאין בטופס, ולכן אינן משנות דבר. הסירו אותן.',
  },
  removeOverride: { en: 'Remove override {cellId}', he: 'הסרת הדריסה {cellId}' },

  // Errors
  errorPlainNumber: {
    en: 'Enter a plain number, like 1234.5',
    he: 'יש להזין מספר פשוט, כמו 1234.5',
  },
  errorNegative: { en: 'Must not be negative', he: 'לא יכול להיות שלילי' },
  errorPickDate: { en: 'Pick a date', he: 'בחרו תאריך' },
  errorAddAcquisition: {
    en: 'Add an acquisition, or choose "None from this year on"',
    he: 'הוסיפו רכישה, או בחרו "אין, משנה זו ואילך"',
  },
  errorPickToolsCategory: {
    en: 'Tick a tax category, or choose "None from this year on"',
    he: 'סמנו קטגוריית מס, או בחרו "אין, משנה זו ואילך"',
  },
  errorTooManyToolsCategories: {
    en: 'At most {max} tax categories',
    he: 'לכל היותר {max} קטגוריות מס',
  },
  errorTooManyAcquisitions: { en: 'At most {max} acquisitions', he: 'לכל היותר {max} רכישות' },
  errorAcquisitionYear: { en: 'A year from {min} to {max}', he: 'שנה מ-{min} עד {max}' },
} as const satisfies Record<string, { en: string; he: string }>;

export type LabelKey = keyof typeof LABELS;

export type LabelParams = Record<string, string | number>;

/** A label and the values of its placeholders, translated when it is shown */
export type Message = { key: LabelKey; params?: LabelParams };

export type TranslateFn = (key: LabelKey, params?: LabelParams) => string;

/** Looks up a label and fills its `{name}` placeholders; unknown placeholders are left as is */
export function t(lang: ReportLang, key: LabelKey, params?: LabelParams): string {
  const template: string = LABELS[key][lang];
  if (!params) {
    return template;
  }
  return template.replaceAll(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** A message in the given language */
export function translateMessage(lang: ReportLang, message: Message): string {
  return t(lang, message.key, message.params);
}

/** `t` bound to a language, stable for as long as the language is */
export function useProfileLabels(lang: ReportLang): TranslateFn {
  return useCallback<TranslateFn>((key, params) => t(lang, key, params), [lang]);
}
