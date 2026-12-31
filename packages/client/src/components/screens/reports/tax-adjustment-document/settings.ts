import { t } from '../../../../i18n/index.js';

/**
 * The settings of a year's tax adjustment document as the server stores them
 * (`documentSettingsSchema` in the server's `tax-adjustment-document` module): the accountant's
 * covering letter, the captions of the table and who signs under it.
 */
export type DocumentSettings = {
  version: 1;
  letter: {
    title: string;
    addressee: string;
    body: string;
    signerName: string;
    signerTitle: string;
    date: string | null;
    reviewed: boolean;
  };
  table: { title: string; labels: Record<string, string | undefined> };
  signature: { date: string | null; signatories: { name: string; title: string }[] };
};

const isText = (value: unknown): value is string => typeof value === 'string';
const isDate = (value: unknown): value is string | null => value === null || isText(value);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The saved settings; null when there are none or they are not shaped as this screen expects. */
export function parseSettings(json: string | null | undefined): DocumentSettings | null {
  if (!json) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isObject(raw) || raw['version'] !== 1) {
    return null;
  }
  const { letter, table, signature } = raw;
  if (!isObject(letter) || !isObject(table) || !isObject(signature)) {
    return null;
  }
  const letterOk =
    isText(letter['title']) &&
    isText(letter['addressee']) &&
    isText(letter['body']) &&
    isText(letter['signerName']) &&
    isText(letter['signerTitle']) &&
    isDate(letter['date']) &&
    typeof letter['reviewed'] === 'boolean';
  const tableOk = isText(table['title']) && isObject(table['labels']);
  const { signatories } = signature;
  const signatureOk =
    isDate(signature['date']) &&
    Array.isArray(signatories) &&
    signatories.every(
      signatory => isObject(signatory) && isText(signatory['name']) && isText(signatory['title']),
    );
  return letterOk && tableOk && signatureOk ? (raw as DocumentSettings) : null;
}

/**
 * The settings with a part of the letter's text changed. The review was of the text as it was, so
 * a change to it takes the review mark off; the person ticks it again once they have read it.
 */
export function withLetterText(
  settings: DocumentSettings,
  change: Partial<Pick<DocumentSettings['letter'], 'title' | 'addressee' | 'body'>>,
): DocumentSettings {
  return { ...settings, letter: { ...settings.letter, ...change, reviewed: false } };
}

/**
 * The settings with a caption of the table replaced; an empty one goes back to the standard. The
 * captions print on the signed page, so a changed one is not reviewed.
 */
export function withLabel(
  settings: DocumentSettings,
  key: string,
  label: string,
): DocumentSettings {
  const labels = { ...settings.table.labels };
  if (label.trim() === '') {
    delete labels[key];
  } else {
    labels[key] = label;
  }
  return {
    ...settings,
    letter: { ...settings.letter, reviewed: false },
    table: { ...settings.table, labels },
  };
}

/** The settings with another title over the table, which is then not reviewed. */
export function withTableTitle(settings: DocumentSettings, title: string): DocumentSettings {
  return {
    ...settings,
    letter: { ...settings.letter, reviewed: false },
    table: { ...settings.table, title },
  };
}

/** The variables a text of the document may name, as the server fills them. */
export const TEXT_VARIABLES = [
  '{{company}}',
  '{{year}}',
  '{{periodEnd}}',
  '{{priorYear}}',
  '{{letterDate}}',
] as const;

/** What each caption of the table is, for the settings form. */
export function labelName(key: string): string {
  switch (key) {
    case 'profit':
      return t('Profit per the profit and loss statement');
    case 'profitWhenLoss':
      return t('The same line, in a year of loss');
    case 'addHeading':
      return t('The caption over the amounts added');
    case 'deductHeading':
      return t('The caption over the amounts deducted');
    case 'rndByRecords':
      return t('R&D Expenses By Records');
    case 'rndForTax':
      return t('R&D Expenses For Tax');
    case 'fines':
      return t('Fines');
    case 'untaxableGifts':
      return t('Untaxable Gifts');
    case 'businessTripsExcess':
      return t('Business Trips Excess Expenses');
    case 'salaryExcess':
      return t('Salary Excess Expenses');
    case 'reserves':
      return t('Reserves');
    case 'nontaxableLinkage':
      return t('Nontaxable Linkage');
    case 'donations':
      return t('Donations');
    case 'priorPeriodAdjustments':
      return t('Prior-period adjustments');
    case 'securitiesFairValue':
      return t('Securities fair value and currency revaluation (unrealized)');
    case 'addTotal':
      return t('The total of the amounts added');
    case 'deductTotal':
      return t('The total of the amounts deducted');
    case 'taxableIncome':
      return t('Taxable Income');
    case 'taxableIncomeWhenLoss':
      return t('Taxable income, in a year of loss');
    case 'splitHeading':
      return t('The caption over the split by tax rate');
    case 'incomeAtTaxRate':
      return t('Income at the tax rate ({{rate}} is the rate)');
    case 'incomeAtSpecialTaxRate':
      return t('Income at the special tax rate ({{rate}} is the rate)');
    case 'splitHeadingWhenLoss':
      return t('The caption over the split, in a year of loss');
    case 'basketsHeading':
      return t('The caption over the kinds of income, when one of them is a loss');
    case 'lossAtTaxRate':
      return t('Loss at the tax rate ({{rate}} is the rate)');
    case 'lossAtSpecialTaxRate':
      return t('Loss at the special tax rate ({{rate}} is the rate)');
    case 'capitalLoss':
      return t('Capital loss, after what was offset in the year');
    case 'businessLossCarried':
      return t('Business loss carried to the next years');
    case 'regularRateLossCarried':
      return t('Loss at the special tax rate carried to the next years');
    case 'capitalLossCarried':
      return t('Capital loss carried to the next years');
    case 'currency':
      return t('The currency, over the amounts');
    default:
      return key;
  }
}

/** The default name of the PDF: the browser names a printed page after its title */
export function documentFileName(year: number): string {
  return `tax-adjustment-report-${year}`;
}
