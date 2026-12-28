import {
  exactText,
  figureOf,
  fillVariables,
  hebrewLongDate,
  isNothing,
  paragraphsOf,
  textVariables,
  wholeText,
  type TextVariables,
  type ZeroText,
} from '../../financial-statements/helpers/statements-text.helper.js';
import {
  DEFAULT_LABELS,
  DEFAULT_TABLE_TITLE,
  LABEL_KEYS,
  type DocumentSettings,
  type LabelKey,
} from './settings.helper.js';
import { staleDatesIn } from './stale-dates.helper.js';

/**
 * The tax adjustment report (דוח התאמה למס) as the document that is signed and filed: the
 * accountant's covering letter on the first page, and on the second the table that takes the
 * profit of the profit and loss statement to the taxable income, with a line to sign under it.
 *
 * Pure: everything is computed from the input. The amounts are the tax report's own
 * (`loadAnnualTaxData`, the computation the tax report screen and the 6111 adjustment lines use);
 * nothing here adds an adjustment or changes one, and a check fails when the rows stop adding up
 * to the report's taxable income.
 */

/** A printed amount: the same shape the financial statements print. */
export type DocumentFigure = { exact: number; shown: number; text: string };

export type DocumentRowKind = 'opening' | 'heading' | 'item' | 'subtotal' | 'total' | 'split';

export type DocumentRow = {
  /** the row's key, the same every year */
  key: string;
  kind: DocumentRowKind;
  label: string;
  /** null for a heading */
  figure: DocumentFigure | null;
};

export type CheckStatus = 'PASS' | 'FAIL' | 'INFO';

export type DocumentCheck = {
  key: string;
  status: CheckStatus;
  /** one sentence */
  message: string;
  /** one sentence per thing at fault */
  details: string[];
};

export type DocumentModel = {
  version: 1;
  ownerId: string;
  year: number;
  /** yyyy-mm-dd */
  periodEnd: string;
  company: { name: string; registrationNumber: string | null };
  letter: {
    title: string;
    addressee: string[];
    paragraphs: string[];
    signerName: string;
    signerTitle: string;
    date: string | null;
  };
  table: {
    title: string;
    /** the line under the title that names the year */
    subtitle: string;
    /** the caption over the amounts column */
    currency: string;
    rows: DocumentRow[];
  };
  signature: { date: string | null; signatories: { name: string; title: string }[] };
  checks: DocumentCheck[];
};

/**
 * The tax report's amounts of the year, in shekels as the report holds them. An adjustment is
 * positive when it adds to the taxable income and negative when it is deducted from it.
 */
export type DocumentAmounts = {
  profitBeforeTax: number;
  researchAndDevelopmentAddBack: number;
  researchAndDevelopmentForTax: number;
  fines: number;
  untaxableGifts: number;
  businessTripsExcess: number;
  salaryExcess: number;
  reserves: number;
  nontaxableLinkage: number;
  securitiesFairValue: number;
  /** the income taxed at `taxRate` */
  taxableIncome: number;
  /** a fraction: 0.23 */
  taxRate: number;
  /** the income taxed apart, at `specialTaxRate` */
  specialTaxableIncome: number;
  specialTaxRate: number;
};

export type DocumentInput = {
  ownerId: string;
  year: number;
  settings: DocumentSettings;
  company: { name: string; registrationNumber: string | null };
  amounts: DocumentAmounts;
  /** what the tax report says makes the year's figures unreliable; whole sentences */
  warnings: readonly string[];
};

/** The adjustment rows in print order, each with the amount of the tax report it prints. */
const ADJUSTMENTS: ReadonlyArray<{ key: LabelKey; amount: (amounts: DocumentAmounts) => number }> =
  [
    { key: 'rndByRecords', amount: amounts => amounts.researchAndDevelopmentAddBack },
    { key: 'rndForTax', amount: amounts => amounts.researchAndDevelopmentForTax },
    { key: 'fines', amount: amounts => amounts.fines },
    { key: 'untaxableGifts', amount: amounts => amounts.untaxableGifts },
    { key: 'businessTripsExcess', amount: amounts => amounts.businessTripsExcess },
    { key: 'salaryExcess', amount: amounts => amounts.salaryExcess },
    { key: 'reserves', amount: amounts => amounts.reserves },
    { key: 'nontaxableLinkage', amount: amounts => amounts.nontaxableLinkage },
    { key: 'securitiesFairValue', amount: amounts => amounts.securitiesFairValue },
  ];

/** A row before it is rounded: its amount in shekels, as it prints (a deduction is positive). */
type ExactRow = {
  key: string;
  kind: DocumentRowKind;
  label: string;
  amount: number | null;
};

/**
 * The printed figures of the rows: each amount rounded once, on its own, to whole shekels, half
 * away from zero, as the financial statements round (`figureOf`). This is the one place the
 * document rounds, so a rule that makes printed rows add up to their printed total can replace it.
 * A total prints a zero as 0, a row as a dash.
 */
export function printedRows(rows: readonly ExactRow[]): DocumentRow[] {
  return rows.map(({ key, kind, label, amount }) => {
    const zero: ZeroText = kind === 'item' || kind === 'split' ? '-' : '0';
    return { key, kind, label, figure: amount === null ? null : figureOf(amount * 100, zero) };
  });
}

/** A rate as it prints: 0.23 is "23", 0.075 is "7.5". */
export function rateText(rate: number): string {
  return String(Math.round(rate * 10_000) / 100);
}

type Texts = { model: DocumentModel['letter']; unresolved: string[] };

function letterOf(settings: DocumentSettings, variables: TextVariables): Texts {
  const unresolved: string[] = [];
  const fill = (text: string): string => {
    const filled = fillVariables(text, variables);
    for (const variable of filled.unresolved) {
      if (!unresolved.includes(variable)) {
        unresolved.push(variable);
      }
    }
    return filled.text;
  };
  const { letter } = settings;
  return {
    model: {
      title: fill(letter.title).trim(),
      addressee: fill(letter.addressee)
        .split(/\r?\n/)
        .map(written => written.trim())
        .filter(written => written.length > 0),
      paragraphs: paragraphsOf(fill(letter.body)),
      signerName: letter.signerName.trim(),
      signerTitle: letter.signerTitle.trim(),
      date: letter.date,
    },
    unresolved,
  };
}

/** The document of a year, with the checks that say whether it is ready to sign. */
export function buildDocument(input: DocumentInput): DocumentModel {
  const { ownerId, year, settings, company, amounts } = input;
  const periodEnd = `${year}-12-31`;
  const variables: TextVariables = {
    ...textVariables({ company: company.name, year, approvalDate: null }),
    letterDate: settings.letter.date ? hebrewLongDate(settings.letter.date) : null,
  };
  const caption = (key: LabelKey): string =>
    settings.table.labels[key]?.trim() || DEFAULT_LABELS[key];
  const unresolved: string[] = [];
  const filled = (text: string, extra: TextVariables = {}): string => {
    const result = fillVariables(text, { ...variables, ...extra });
    for (const variable of result.unresolved) {
      if (!unresolved.includes(variable)) {
        unresolved.push(variable);
      }
    }
    return result.text;
  };
  const label = (key: LabelKey, extra?: TextVariables): string => filled(caption(key), extra);

  // The table, in shekels. A row of nothing is not printed, and neither is an empty group.
  const adjustments = ADJUSTMENTS.map(({ key, amount }) => ({ key, amount: amount(amounts) }));
  const prints = (amount: number) => figureOf(amount * 100).shown !== 0;
  const added = adjustments.filter(({ amount }) => amount > 0);
  const deducted = adjustments.filter(({ amount }) => amount < 0);
  const addTotal = added.reduce((total, { amount }) => total + amount, 0);
  const deductTotal = deducted.reduce((total, { amount }) => total - amount, 0);
  // The report's own taxable income before it is split by rate (`TaxReportYear.adjustedProfit`)
  const taxableIncome = amounts.taxableIncome + amounts.specialTaxableIncome;

  const exact: ExactRow[] = [
    {
      key: 'profit',
      kind: 'opening',
      label: label(amounts.profitBeforeTax < 0 ? 'profitWhenLoss' : 'profit'),
      // a loss is named as one and keeps its sign, so the rows still add up as they print
      amount: amounts.profitBeforeTax,
    },
  ];
  const group = (
    heading: LabelKey,
    total: LabelKey,
    rows: typeof adjustments,
    sign: 1 | -1,
    sum: number,
  ) => {
    const printed = rows.filter(({ amount }) => prints(amount));
    if (printed.length === 0) {
      return;
    }
    exact.push({ key: heading, kind: 'heading', label: label(heading), amount: null });
    for (const { key, amount } of printed) {
      exact.push({ key, kind: 'item', label: label(key), amount: sign * amount });
    }
    exact.push({ key: total, kind: 'subtotal', label: label(total), amount: sum });
  };
  group('addHeading', 'addTotal', added, 1, addTotal);
  group('deductHeading', 'deductTotal', deducted, -1, deductTotal);
  exact.push({
    key: 'taxableIncome',
    kind: 'total',
    label: label(taxableIncome < 0 ? 'taxableIncomeWhenLoss' : 'taxableIncome'),
    amount: taxableIncome,
  });
  const split = [
    { key: 'incomeAtTaxRate' as const, amount: amounts.taxableIncome, rate: amounts.taxRate },
    {
      key: 'incomeAtSpecialTaxRate' as const,
      amount: amounts.specialTaxableIncome,
      rate: amounts.specialTaxRate,
    },
  ].filter(({ amount }) => prints(amount));
  if (split.length > 0) {
    exact.push({
      key: 'splitHeading',
      kind: 'heading',
      label: label('splitHeading'),
      amount: null,
    });
    for (const { key, amount, rate } of split) {
      exact.push({ key, kind: 'split', label: label(key, { rate: rateText(rate) }), amount });
    }
  }
  const rows = printedRows(exact);

  const letter = letterOf(settings, variables);
  const tableTitle = filled(settings.table.title.trim() || DEFAULT_TABLE_TITLE);
  const signatories = settings.signature.signatories
    .map(({ name, title }) => ({ name: name.trim(), title: title.trim() }))
    .filter(({ name, title }) => name || title);

  const model: Omit<DocumentModel, 'checks'> = {
    version: 1,
    ownerId,
    year,
    periodEnd,
    company,
    letter: letter.model,
    table: {
      title: tableTitle,
      subtitle: `לשנה שהסתיימה ביום ${hebrewLongDate(periodEnd)}`,
      currency: label('currency'),
      rows,
    },
    signature: { date: settings.signature.date, signatories },
  };

  return {
    ...model,
    checks: checksOf(input, model, {
      unresolved: [...new Set([...letter.unresolved, ...unresolved])],
      exactDifference: amounts.profitBeforeTax + addTotal - deductTotal - taxableIncome,
    }),
  };
}

function check(
  key: string,
  problems: string[],
  message: string,
  failStatus: CheckStatus = 'FAIL',
): DocumentCheck {
  return { key, status: problems.length > 0 ? failStatus : 'PASS', message, details: problems };
}

function checksOf(
  input: DocumentInput,
  model: Omit<DocumentModel, 'checks'>,
  found: { unresolved: string[]; exactDifference: number },
): DocumentCheck[] {
  const { year, settings, warnings } = input;
  const { letter, signature } = settings;

  const textProblems: string[] = [];
  if (model.letter.paragraphs.length === 0) {
    textProblems.push('The covering letter has no text.');
  }
  for (const variable of found.unresolved) {
    textProblems.push(`The document uses ${variable}, which has no value.`);
  }

  // Every text a person typed, as typed: a variable follows the year, a typed date does not.
  const typed = [
    letter.title,
    letter.addressee,
    letter.body,
    settings.table.title,
    ...LABEL_KEYS.map(key => settings.table.labels[key] ?? ''),
  ].join('\n');
  const staleProblems: string[] = [];
  for (const written of staleDatesIn(typed, year)) {
    staleProblems.push(
      `The text names "${written}", which is not of the report's year ${year}; write {{year}} or {{periodEnd}} instead, so the text follows the year.`,
    );
  }

  const signingProblems: string[] = [];
  if (!model.letter.signerName) {
    signingProblems.push('The name of who signs the covering letter is missing.');
  }
  if (!model.letter.signerTitle) {
    signingProblems.push('The title of who signs the covering letter is missing.');
  }
  if (!letter.date) {
    signingProblems.push('The date of the covering letter is missing.');
  } else if (letter.date <= model.periodEnd) {
    signingProblems.push(
      `The date of the covering letter (${letter.date}) is not after the end of the year it reports on (${model.periodEnd}).`,
    );
  }
  if (!signature.date) {
    signingProblems.push('The date of the signature under the table is missing.');
  } else if (signature.date <= model.periodEnd) {
    signingProblems.push(
      `The date of the signature under the table (${signature.date}) is not after the end of the year it reports on (${model.periodEnd}).`,
    );
  }
  if (model.signature.signatories.length === 0) {
    signingProblems.push('Nobody is set to sign under the table.');
  }
  for (const { name, title } of model.signature.signatories) {
    if (!name) {
      signingProblems.push(`A signatory with the role "${title}" has no name.`);
    } else if (!title) {
      signingProblems.push(`The signatory "${name}" has no role.`);
    }
  }

  const figure = (key: string): number | null =>
    model.table.rows.find(row => row.key === key)?.figure?.shown ?? null;
  const itemsBetween = (heading: string, total: string): number => {
    const from = model.table.rows.findIndex(row => row.key === heading);
    const to = model.table.rows.findIndex(row => row.key === total);
    return model.table.rows
      .slice(from + 1, to)
      .reduce((sum, row) => sum + (row.figure?.shown ?? 0), 0);
  };
  const sumProblems: string[] = [];
  const compare = (name: string, parts: number, printed: number | null) => {
    if (printed !== null && parts !== printed) {
      sumProblems.push(
        `"${name}": the printed rows add up to ${wholeText(parts)} and the printed figure is ${wholeText(printed)}, a difference of ${wholeText(Math.abs(parts - printed))}.`,
      );
    }
  };
  const labelOf = (key: string) => model.table.rows.find(row => row.key === key)?.label ?? key;
  if (figure('addTotal') !== null) {
    compare(labelOf('addTotal'), itemsBetween('addHeading', 'addTotal'), figure('addTotal'));
  }
  if (figure('deductTotal') !== null) {
    compare(
      labelOf('deductTotal'),
      itemsBetween('deductHeading', 'deductTotal'),
      figure('deductTotal'),
    );
  }
  compare(
    labelOf('taxableIncome'),
    (figure('profit') ?? 0) + (figure('addTotal') ?? 0) - (figure('deductTotal') ?? 0),
    figure('taxableIncome'),
  );
  if (model.table.rows.some(row => row.kind === 'split')) {
    compare(
      labelOf('splitHeading'),
      model.table.rows
        .filter(row => row.kind === 'split')
        .reduce((sum, row) => sum + (row.figure?.shown ?? 0), 0),
      figure('taxableIncome'),
    );
  }

  const reviewProblems: string[] = [];
  if (!letter.reviewed) {
    reviewProblems.push(`The covering letter is not marked as reviewed for ${year}.`);
  }
  const companyProblems: string[] = [];
  if (!model.company.name) {
    companyProblems.push('The company has no name to print.');
  }
  const reportWarnings = [...warnings];
  const totalProblems: string[] = [];
  if (!isNothing(found.exactDifference * 100)) {
    totalProblems.push(
      `The profit with the adjustments printed here differs from the tax report's taxable income by ${exactText(found.exactDifference * 100)}: the tax report has an adjustment this document does not print.`,
    );
  }
  // Each sentence is written whole next to its `message`, where the client's Hebrew test reads it
  const said = (message: string) => message;

  return [
    check(
      'letter-reviewed',
      reviewProblems,
      said(
        reviewProblems.length > 0
          ? 'A person has not reviewed the covering letter for this year.'
          : 'The covering letter is marked as reviewed for this year.',
      ),
    ),
    check(
      'letter-text',
      textProblems,
      said(
        textProblems.length > 0
          ? 'The texts of the document are not ready to print.'
          : 'The covering letter has a text and every variable has a value.',
      ),
    ),
    check(
      'stale-dates',
      staleProblems,
      said(
        staleProblems.length > 0
          ? 'The texts name a year or a date that is not of the report.'
          : 'No text names a year or a date other than the report’s.',
      ),
    ),
    check(
      'signing',
      signingProblems,
      said(
        signingProblems.length > 0
          ? 'Who signs the document, or when, is missing.'
          : 'The signer of the letter, the signatories of the table and both dates are set.',
      ),
    ),
    check(
      'company',
      companyProblems,
      said(
        companyProblems.length > 0
          ? 'The company’s name is missing.'
          : 'The company’s name is set.',
      ),
    ),
    check(
      'report-warnings',
      reportWarnings,
      said(
        reportWarnings.length > 0
          ? 'The tax report warns that the year’s figures may be wrong.'
          : 'The tax report has no warnings for the year.',
      ),
    ),
    check(
      'adds-up',
      totalProblems,
      said(
        totalProblems.length > 0
          ? 'The rows of the table do not add up to the tax report’s taxable income.'
          : 'The profit with the adjustments comes to the tax report’s taxable income.',
      ),
    ),
    check(
      'shown-sums',
      sumProblems,
      said(
        sumProblems.length > 0
          ? 'Some figures, rounded to whole shekels, do not add up to their rounded total.'
          : 'The printed figures add up to their printed totals.',
      ),
      'INFO',
    ),
  ];
}
