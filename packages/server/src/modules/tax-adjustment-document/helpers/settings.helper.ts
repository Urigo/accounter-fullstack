import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { TIMELESS_DATE_REGEX } from '../../../shared/constants.js';

/**
 * The settings of a year's tax adjustment document: what the tax report does not say. The
 * accountant's covering letter, the captions of the table and who signs. Stored as they are
 * saved, one value per business and year, and validated here on every save. Built like the
 * settings of the financial statements (`financial-statements/helpers/settings.helper.ts`).
 */

/** A line of text that prints as it is, such as a name or a title */
const line = z.string().max(300);
/** The free text of the letter */
const body = z.string().max(20_000);
const date = z.string().regex(TIMELESS_DATE_REGEX, 'Date must be in format yyyy-mm-dd').nullable();

/**
 * The captions of the table a person may word differently, by key. The amounts are never part of
 * the settings: only what a row is called.
 */
export const LABEL_KEYS = [
  'profit',
  'profitWhenLoss',
  'addHeading',
  'deductHeading',
  'rndByRecords',
  'rndForTax',
  'fines',
  'untaxableGifts',
  'businessTripsExcess',
  'salaryExcess',
  'reserves',
  'nontaxableLinkage',
  'donations',
  'priorPeriodAdjustments',
  'securitiesFairValue',
  'addTotal',
  'deductTotal',
  'taxableIncome',
  'taxableIncomeWhenLoss',
  'splitHeading',
  'incomeAtTaxRate',
  'incomeAtSpecialTaxRate',
  'splitHeadingWhenLoss',
  'basketsHeading',
  'lossAtTaxRate',
  'lossAtSpecialTaxRate',
  'capitalLoss',
  'businessLossCarried',
  'regularRateLossCarried',
  'capitalLossCarried',
  'currency',
] as const;
export type LabelKey = (typeof LABEL_KEYS)[number];

/**
 * The standard Hebrew captions, the same in both interface languages, like the tax forms. The rows
 * of the income or loss at a tax rate may name the rate as `{{rate}}`.
 */
export const DEFAULT_LABELS: Readonly<Record<LabelKey, string>> = {
  profit: 'רווח לפי דוח רווח והפסד',
  profitWhenLoss: 'הפסד לפי דוח רווח והפסד',
  addHeading: 'הוסף:',
  deductHeading: 'הפחת:',
  rndByRecords: 'הוצאות מחקר ופיתוח שנרשמו בספרים',
  rndForTax: 'הוצאות מחקר ופיתוח המותרות בניכוי השנה',
  fines: 'קנסות',
  untaxableGifts: 'מתנות שאינן מותרות בניכוי',
  businessTripsExcess: 'הוצאות עודפות בגין נסיעות לחוץ לארץ',
  salaryExcess: 'הוצאות שכר עודפות',
  reserves: 'שינוי בהפרשות לחופשה ולהבראה',
  nontaxableLinkage: 'הפרשי הצמדה וריבית שאינם מוכרים',
  donations: 'הוצאות בגין תרומות',
  priorPeriodAdjustments: 'התאמות בגין שנים קודמות',
  securitiesFairValue: 'שערוך ניירות ערך שטרם מומש',
  addTotal: 'סך הכול הוסף',
  deductTotal: 'סך הכול הפחת',
  taxableIncome: 'הכנסה חייבת',
  taxableIncomeWhenLoss: 'הפסד לצורכי מס',
  splitHeading: 'ההכנסה החייבת מורכבת מ:',
  incomeAtTaxRate: 'הכנסה חייבת בשיעור מס של {{rate}}%',
  incomeAtSpecialTaxRate: 'הכנסה חייבת בשיעור מס של {{rate}}%',
  splitHeadingWhenLoss: 'ההפסד לצורכי מס מורכב מ:',
  basketsHeading: 'התוצאה לצורכי מס לפי סוגי הכנסה:',
  lossAtTaxRate: 'הפסד לצורכי מס בשיעור מס של {{rate}}%',
  lossAtSpecialTaxRate: 'הפסד לצורכי מס בשיעור מס של {{rate}}%',
  capitalLoss: 'הפסד לצורכי מס: הפסד הון לאחר קיזוז בשנה',
  businessLossCarried: 'הפסד עסקי מועבר לשנים הבאות',
  regularRateLossCarried: 'הפסד בשיעור המס הרגיל מועבר לשנים הבאות',
  capitalLossCarried: 'הפסד הון מועבר לשנים הבאות',
  currency: 'ש"ח',
};

/** The caption of the table when the settings give none; may name `{{year}}`. */
export const DEFAULT_TABLE_TITLE = 'דוח התאמה לצורכי מס';

const labels = z
  .object(
    Object.fromEntries(LABEL_KEYS.map(key => [key, line.optional()])) as Record<
      LabelKey,
      z.ZodOptional<typeof line>
    >,
  )
  .strict();

const signatory = z.object({ name: line, title: line }).strict();

export const documentSettingsSchema = z
  .object({
    version: z.literal(1),
    letter: z
      .object({
        title: line,
        /** who the letter is to; each line prints on its own */
        addressee: z.string().max(1000),
        body,
        signerName: line,
        signerTitle: line,
        date,
        /** a person read the text for this year */
        reviewed: z.boolean(),
      })
      .strict(),
    table: z
      .object({
        /** empty: the standard caption */
        title: line,
        /** captions that replace the standard ones; one left out or empty prints the standard */
        labels,
      })
      .strict(),
    signature: z.object({ date, signatories: z.array(signatory).max(6) }).strict(),
  })
  .strict();

export type DocumentSettings = z.infer<typeof documentSettingsSchema>;

export type SettingsValidation =
  { settings: DocumentSettings; errors: [] } | { settings: null; errors: [string, ...string[]] };

/** The settings as stored, or one sentence per problem, each naming where it is. */
export function validateDocumentSettings(raw: unknown): SettingsValidation {
  const parsed = documentSettingsSchema.safeParse(raw);
  if (parsed.success) {
    return { settings: parsed.data, errors: [] };
  }
  const errors = parsed.error.issues.map(issue => {
    const path = issue.path.join('.');
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  return { settings: null, errors: errors as [string, ...string[]] };
}

/**
 * What a business with no earlier year starts from: a neutral letter that names the company, the
 * year and the period's end through variables, to be replaced by the accountant's own wording. It
 * is not reviewed, and nobody signs it yet.
 */
export function starterDocumentSettings(): DocumentSettings {
  return {
    version: 1,
    letter: {
      title: 'דוח התאמה לצורכי מס לשנת המס {{year}}',
      addressee: 'לכבוד\n{{company}}',
      body: [
        'לבקשתכם, בדקנו את דוח ההתאמה לצורכי מס המצורף של {{company}} (להלן: "החברה") לשנה שהסתיימה ביום {{periodEnd}}, המתאים את הרווח של החברה לפי דוח רווח והפסד לרווח המוצהר לצורכי מס הכנסה.',
        'בדיקתנו כללה את ההוצאות המפורטות בתקנות מס הכנסה בדבר ניכוי הוצאות מסוימות ואת החישובים הנדרשים לפי הסעיפים הרלוונטיים בפקודת מס הכנסה, בהיקף שסוכם בין רשות המסים לבין לשכת רואי החשבון.',
        'לדעתנו, בכפוף לאמור בפסקה הקודמת, ההתאמה נערכה בהתאם להוראות פקודת מס הכנסה.',
      ].join('\n\n'),
      signerName: '',
      signerTitle: '',
      date: null,
      reviewed: false,
    },
    table: { title: '', labels: {} },
    signature: { date: null, signatories: [] },
  };
}

/**
 * A year's settings as another year starts from them: the text, the captions and who signs are
 * copied; the review is not (it was of the text for that year), and neither are the two dates.
 */
export function settingsForAnotherYear(source: DocumentSettings): DocumentSettings {
  const copy = structuredClone(source);
  return {
    ...copy,
    letter: { ...copy.letter, date: null, reviewed: false },
    signature: { ...copy.signature, date: null },
  };
}

/** What a review of the letter covers: what the letter says. */
/**
 * Every text of the document a person typed: the letter, and the title and captions of the table.
 * All of it prints on pages that are signed, so one review covers all of it.
 */
const typedTexts = ({ letter, table }: DocumentSettings) => ({
  title: letter.title,
  addressee: letter.addressee,
  body: letter.body,
  tableTitle: table.title,
  labels: table.labels,
});

/** Who stands behind the document, and when. */
const signing = ({ letter, signature }: DocumentSettings) => ({
  signerName: letter.signerName,
  signerTitle: letter.signerTitle,
  date: letter.date,
  signature,
});

const NO_SIGNING = {
  signerName: '',
  signerTitle: '',
  date: null,
  signature: { date: null, signatories: [] },
};

/**
 * The settings to store when an AI agent saves `sent` over `stored` (null: the year has none), or
 * one sentence for each thing it may not change. An agent may word the letter and the captions.
 * What says that a person stands behind the document stays a person's:
 *
 * - whether the texts are reviewed (`letter.reviewed`: one mark for the letter and for the title
 *   and captions of the table, which all print on signed pages). When an agent changed any of
 *   them the settings are stored as not reviewed, whatever was sent: the review was of the texts
 *   as they were;
 * - who signs the letter and when (`letter.signerName`, `letter.signerTitle`, `letter.date`);
 * - who signs under the table and when (`signature`).
 *
 * The settings are saved whole, so an agent sends these as well, as they are stored.
 */
export function settingsAnAgentMaySave(
  sent: DocumentSettings,
  stored: DocumentSettings | null,
): SettingsValidation {
  const errors: string[] = [];
  let reviewed = sent.letter.reviewed;
  const textChanged = !stored || !isDeepStrictEqual(typedTexts(sent), typedTexts(stored));
  if (textChanged) {
    if (sent.letter.reviewed && !stored?.letter.reviewed) {
      errors.push(
        'An AI agent cannot mark the covering letter of the tax adjustment document as reviewed (letter.reviewed): send it with reviewed false. A person marks the letter as reviewed.',
      );
    }
    reviewed = false;
  } else if (sent.letter.reviewed !== stored.letter.reviewed) {
    errors.push(
      'An AI agent cannot change whether the covering letter of the tax adjustment document is reviewed (letter.reviewed): send it as it is stored. A person marks the letter as reviewed.',
    );
  }
  if (!isDeepStrictEqual(signing(sent), stored ? signing(stored) : NO_SIGNING)) {
    errors.push(
      'An AI agent cannot change who signs the tax adjustment document or when (letter.signerName, letter.signerTitle, letter.date and signature): send them as they are stored. A person sets who signs and when.',
    );
  }
  if (errors.length > 0) {
    return { settings: null, errors: errors as [string, ...string[]] };
  }
  return { settings: { ...sent, letter: { ...sent.letter, reviewed } }, errors: [] };
}
