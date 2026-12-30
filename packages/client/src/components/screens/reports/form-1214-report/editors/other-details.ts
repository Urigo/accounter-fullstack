import { z } from 'zod';
import type { Report1214ProfileInput } from '../../../../../gql/schema-types.js';
import { t } from '../../../../../i18n/index.js';
import {
  digitsDescription,
  numberToText,
  parsed,
  parseError,
  parseOptionalCount,
  parseOptionalDigits,
  parseOptionalNumber,
  type ParseResult,
} from './form-values.js';

/**
 * The smaller profile blocks ("other details"): each is a handful of plain fields, so they share
 * one editor driven by the field lists below, and one conversion each way.
 */

export type OtherDetailsBlockKey =
  | 'attachments'
  | 'bankAccount'
  | 'otherTaxableIncome'
  | 'capitalGainsSummary'
  | 'qualifyingCompany';

/**
 * How a field is edited: `count` a non-negative integer, `number` any number, `digits` a digit
 * string of `digits[0]`–`digits[1]` digits, `text` free text, `yesNo` yes / no / not set and
 * `flag` a checkbox (unchecked is stored as not set).
 */
export type OtherDetailsFieldKind = 'count' | 'number' | 'digits' | 'text' | 'yesNo' | 'flag';

export type OtherDetailsField = {
  /** The member of the block, dotted for a nested object (`reasons.other`). */
  path: string;
  /** The field's name in English, for messages and as the gloss of `labelHe`. */
  label: string;
  /** The wording of the printed form (or of the file's layout, for fields the form lacks). */
  labelHe: string;
  kind: OtherDetailsFieldKind;
  digits?: [number, number];
  /** A short hint under the field. */
  hint?: string;
};

export type OtherDetailsBlock = {
  key: OtherDetailsBlockKey;
  title: string;
  description: string;
  fields: OtherDetailsField[];
  /** Every field is required once any is filled in (the bank account). */
  allOrNothing?: boolean;
};

/**
 * Field texts by path. `yesNo` holds `yes` / `no` / ``; `flag` holds `true` / ``, or `false` for a
 * stored explicit false the user has not touched.
 */
export type OtherDetailsValues = Record<string, string>;

export const OTHER_DETAILS_BLOCKS: OtherDetailsBlock[] = [
  {
    key: 'attachments',
    title: t('Attachments'),
    description: t('Numbers of certificates attached to the report (fields 954-959).'),
    fields: [
      {
        path: 'donationReceiptsCount',
        labelHe: "מספר אישורים מצורפים - תרומות לפי ס' 46",
        label: t('Donation receipts (code 070)'),
        kind: 'count',
      },
      {
        path: 'withholdingCertificatesCount',
        labelHe: 'מספר אישורים מצורפים - מס הכנסה שנוכה במקור',
        label: t('Withholding certificates (code 010)'),
        kind: 'count',
      },
    ],
  },
  {
    key: 'bankAccount',
    title: t('Changed bank account'),
    description: t(
      'Fill in only when the bank account for refunds changed (codes 277, 278, 280). Clear all three fields to keep the account on file.',
    ),
    allOrNothing: true,
    fields: [
      { path: 'bank', labelHe: 'סמל בנק', label: t('Bank'), kind: 'digits', digits: [2, 2] },
      { path: 'branch', labelHe: 'סמל סניף', label: t('Branch'), kind: 'digits', digits: [3, 3] },
      {
        path: 'account',
        labelHe: 'מספר חשבון',
        label: t('Account'),
        kind: 'digits',
        digits: [1, 9],
      },
    ],
  },
  {
    key: 'otherTaxableIncome',
    title: t('Other taxable income'),
    description: t('Other taxable income in Israel and abroad (fields 887-953).'),
    fields: [
      { path: 'source', labelHe: 'מקור', label: t('Source'), kind: 'text' },
      { path: 'amount', labelHe: 'סכום', label: t('Amount'), kind: 'number' },
      {
        path: 'ratePercent',
        labelHe: 'שיעור (%)',
        label: t('Tax rate %'),
        kind: 'number',
        hint: t('Between 0 and 100, at most 2 decimals'),
      },
    ],
  },
  {
    key: 'capitalGainsSummary',
    title: t('Capital-gains appendices'),
    description: t(
      'Capital-gains appendices, and why any were not transmitted (fields 960-1017, 964-968).',
    ),
    fields: [
      {
        path: 'totalAppendicesCount',
        labelHe: 'מספר כולל של נספחים (ששודרו ולא שודרו)',
        label: t('Appendices'),
        kind: 'count',
      },
      {
        path: 'untransmittedCount',
        labelHe: 'מספר נספחי רווח הון שלא שודרו',
        label: t('Not transmitted'),
        kind: 'count',
      },
      {
        path: 'reasons.lossOrNoGain',
        labelHe: 'עסקת הפסד או שאין בה רווח',
        label: t('Loss or no gain'),
        kind: 'flag',
      },
      {
        path: 'reasons.overFiveImprovementBalances',
        labelHe: 'מעל 5 יתרות הוצאות השבחה',
        label: t('Over five improvement balances'),
        kind: 'flag',
      },
      {
        path: 'reasons.over14Appendices',
        labelHe: 'מעל 14 נספחים',
        label: t('Over 14 appendices'),
        kind: 'flag',
      },
      { path: 'reasons.other', labelHe: 'סיבה אחרת', label: t('Other reason'), kind: 'flag' },
      {
        path: 'reasons.otherText',
        labelHe: 'הסיבה שבגללה לא שודרו נספחי רווח הון',
        label: t('Other reason (text)'),
        kind: 'text',
      },
    ],
  },
  {
    key: 'qualifyingCompany',
    title: t('Qualifying company purchase'),
    description: t('Purchase of a qualifying company (part A of the form, fields 1065-1102).'),
    fields: [
      {
        path: 'purchased',
        labelHe: 'רכישה של "חברה מזכה" בהתאם לסעיף 5 לחוק לעידוד תעשייה עתירת ידע',
        label: t('Purchased a qualifying company'),
        kind: 'yesNo',
      },
      {
        path: 'israeliPurchaseAmount',
        labelHe: 'סכום הרכישה: בחברה ישראלית',
        label: t('Israeli purchase amount'),
        kind: 'number',
      },
      {
        path: 'foreignPurchaseAmount',
        labelHe: 'סכום הרכישה: בחברה זרה',
        label: t('Foreign purchase amount'),
        kind: 'number',
      },
      {
        path: 'amortizationClaimed',
        labelHe: 'החברה הפחיתה בגין רכישה של "חברה מזכה"',
        label: t('Amortization claimed'),
        kind: 'yesNo',
      },
      {
        path: 'amortizationAmount',
        labelHe: 'סכום ההפחתה',
        label: t('Amortization amount'),
        kind: 'number',
      },
    ],
  },
];

function readPath(source: unknown, path: string): unknown {
  let value = source;
  for (const part of path.split('.')) {
    if (value == null || typeof value !== 'object') {
      return undefined;
    }
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

function writePath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let node = target;
  for (const part of parts.slice(0, -1)) {
    node[part] ??= {};
    node = node[part] as Record<string, unknown>;
  }
  node[parts.at(-1)!] = value;
}

function valueToText(kind: OtherDetailsFieldKind, value: unknown): string {
  if (value == null) {
    return '';
  }
  switch (kind) {
    case 'yesNo':
      return value === true ? 'yes' : value === false ? 'no' : '';
    case 'flag':
      // An explicit `false` (set through the API) is kept as it is while the box stays unmarked
      return value === true ? 'true' : value === false ? 'false' : '';
    case 'count':
    case 'number':
      return typeof value === 'number' ? numberToText(value) : '';
    default:
      return typeof value === 'string' ? value : '';
  }
}

/** The field texts of a stored block; `null` (nothing stored) gives blank fields. */
export function otherDetailsValuesFromBlock(
  block: OtherDetailsBlock,
  stored: object | null | undefined,
): OtherDetailsValues {
  return Object.fromEntries(
    block.fields.map(field => [field.path, valueToText(field.kind, readPath(stored, field.path))]),
  );
}

type FieldParse = { ok: true; value: unknown } | { ok: false; error: string };

function parseField(field: OtherDetailsField, text: string): FieldParse {
  const invalid = (error: string): FieldParse => ({ ok: false, error });
  switch (field.kind) {
    case 'count': {
      const value = parseOptionalCount(text);
      return value === undefined
        ? invalid(t('Enter a whole number, 0 or more'))
        : { ok: true, value };
    }
    case 'number': {
      const value = parseOptionalNumber(text);
      return value === undefined ? invalid(t('Enter a number')) : { ok: true, value };
    }
    case 'digits': {
      const [min, max] = field.digits ?? [1, 9];
      const value = parseOptionalDigits(text, min, max);
      return value === undefined
        ? invalid(t('Enter {digits}', { digits: digitsDescription(min, max) }))
        : { ok: true, value };
    }
    case 'yesNo':
      return { ok: true, value: text === 'yes' ? true : text === 'no' ? false : null };
    case 'flag':
      return { ok: true, value: text === 'true' ? true : text === 'false' ? false : null };
    default: {
      const trimmed = text.trim();
      return { ok: true, value: trimmed === '' ? null : trimmed };
    }
  }
}

/**
 * The errors of a block's fields, by path. In an all-or-nothing block (the bank account), the
 * blank fields are errors once any field is filled in.
 */
export function otherDetailsFieldErrors(
  block: OtherDetailsBlock,
  values: OtherDetailsValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  let setCount = 0;
  for (const field of block.fields) {
    const result = parseField(field, values[field.path] ?? '');
    if (!result.ok) {
      errors[field.path] = result.error;
    } else if (result.value != null) {
      setCount += 1;
    }
  }
  if (block.allOrNothing && setCount > 0) {
    for (const field of block.fields) {
      if (!(values[field.path] ?? '').trim() && !errors[field.path]) {
        errors[field.path] = t('Required with the rest of the {title}, or clear them all', {
          title: block.title.toLowerCase(),
        });
      }
    }
  }
  return errors;
}

/**
 * The whole block to save. Unset fields are left out; a block with nothing set is `null`, which
 * clears it.
 */
export function otherDetailsBlockToInput<K extends OtherDetailsBlockKey>(
  block: OtherDetailsBlock & { key: K },
  values: OtherDetailsValues,
): ParseResult<Report1214ProfileInput[K]> {
  const errors = otherDetailsFieldErrors(block, values);
  const invalidField = block.fields.find(field => errors[field.path]);
  if (invalidField) {
    return parseError(
      t('{title}: {label}: {error}', {
        title: block.title,
        label: invalidField.label,
        error: errors[invalidField.path],
      }),
    );
  }
  const input: Record<string, unknown> = {};
  for (const field of block.fields) {
    const result = parseField(field, values[field.path] ?? '');
    if (result.ok && result.value != null) {
      writePath(input, field.path, result.value);
    }
  }
  return parsed(Object.keys(input).length === 0 ? null : (input as Report1214ProfileInput[K]));
}

/** The form state of a block's react-hook-form editor: the field texts, in `block.fields` order. */
export type OtherDetailsFormState = { values: string[] };

export function otherDetailsFormFromBlock(
  block: OtherDetailsBlock,
  stored: object | null | undefined,
): OtherDetailsFormState {
  const values = otherDetailsValuesFromBlock(block, stored);
  return { values: block.fields.map(field => values[field.path] ?? '') };
}

export function otherDetailsValuesFromForm(
  block: OtherDetailsBlock,
  form: OtherDetailsFormState,
): OtherDetailsValues {
  return Object.fromEntries(
    block.fields.map((field, index) => [field.path, form.values[index] ?? '']),
  );
}

/** Validates a block's form with {@link otherDetailsFieldErrors}, each error on its field. */
export function otherDetailsFormSchema(block: OtherDetailsBlock) {
  return z.object({ values: z.array(z.string()) }).superRefine((form, ctx) => {
    const errors = otherDetailsFieldErrors(block, otherDetailsValuesFromForm(block, form));
    for (const [index, field] of block.fields.entries()) {
      const message = errors[field.path];
      if (message) {
        ctx.addIssue({ code: 'custom', path: ['values', index], message });
      }
    }
  });
}

/** The definition of a block, by its key. */
export function otherDetailsBlock<K extends OtherDetailsBlockKey>(
  key: K,
): OtherDetailsBlock & { key: K } {
  return OTHER_DETAILS_BLOCKS.find(block => block.key === key) as OtherDetailsBlock & { key: K };
}

/** Where a field's text is in the block's form state (`block.fields` order). */
export function otherDetailsFieldIndex(block: OtherDetailsBlock, path: string): number {
  return block.fields.findIndex(field => field.path === path);
}

/** The form state of a block that is edited inside another editor's form: its field texts. */
export const otherDetailsTextsSchema = z.array(z.string());

/**
 * Adds the errors of a block edited inside another editor's form to that form's refinement
 * context; `texts` are the block's field texts and `path` is where they are in the form.
 */
export function addOtherDetailsIssues(
  ctx: { addIssue: (issue: { code: 'custom'; path: PropertyKey[]; message: string }) => void },
  block: OtherDetailsBlock,
  texts: readonly string[],
  path: PropertyKey,
): void {
  const errors = otherDetailsFieldErrors(
    block,
    otherDetailsValuesFromForm(block, { values: [...texts] }),
  );
  for (const [index, field] of block.fields.entries()) {
    const message = errors[field.path];
    if (message) {
      ctx.addIssue({ code: 'custom', path: [path, index], message });
    }
  }
}

/**
 * The input of a block edited inside another editor's form: the block, `null` to clear it, or
 * `undefined` when the texts do not parse (the form's schema runs the same checks first).
 */
export function otherDetailsTextsToInput<K extends OtherDetailsBlockKey>(
  key: K,
  texts: readonly string[],
): Report1214ProfileInput[K] | undefined {
  const block = otherDetailsBlock(key);
  const input = otherDetailsBlockToInput(
    block,
    otherDetailsValuesFromForm(block, { values: [...texts] }),
  );
  return input.ok ? input.value : undefined;
}
