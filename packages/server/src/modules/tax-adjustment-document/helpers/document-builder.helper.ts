import {
  exactText,
  figureOf,
  fillVariables,
  hebrewLongDate,
  isNothing,
  paragraphsOf,
  shownText,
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
 * nothing here changes one, and a check fails when the rows stop adding up to the report's taxable
 * income. The one adjustment the report's taxable income leaves out is the year's donations: they
 * are added back here, as form 6111 does on line 183, so the taxable income printed here is the
 * form's line 500 and not the tax report screen's.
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
  /**
   * The year's donations: the amount form 6111 adds back on line 183. The tax report collects it
   * and leaves it out of `taxableIncome`; a net refund is negative
   */
  donations: number;
  /** the income taxed at `taxRate`, before the donations are added back */
  taxableIncome: number;
  /** a fraction: 0.23 */
  taxRate: number;
  /** the income taxed apart, at `specialTaxRate` */
  specialTaxableIncome: number;
  specialTaxRate: number;
  /**
   * The realized result of securities sales, a part of `specialTaxableIncome`; negative is a
   * capital loss, which is offset against securities income only and otherwise carried forward
   */
  capitalResult: number;
};

export type DocumentInput = {
  ownerId: string;
  year: number;
  settings: DocumentSettings;
  company: { name: string; registrationNumber: string | null };
  amounts: DocumentAmounts;
  /** what the tax report says makes the year's figures unreliable; whole sentences */
  warnings: readonly string[];
  /**
   * The same two figures as form 6111 reports them for the year: line 100 (the profit) and line
   * 500 (the taxable income); null when the form could not be computed
   */
  form6111: { profit: number; taxableIncome: number } | null;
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
    { key: 'donations', amount: amounts => amounts.donations },
    { key: 'securitiesFairValue', amount: amounts => amounts.securitiesFairValue },
  ];

/** A row before it is rounded: its amount in shekels, as it prints (a deduction is positive). */
export type ExactRow = {
  key: string;
  kind: DocumentRowKind;
  label: string;
  amount: number | null;
};

const WHOLE = 1e-6;
const floorOf = (amount: number): number => Math.floor(amount + WHOLE);
const fractionOf = (amount: number): number => Math.max(0, amount - floorOf(amount));
const hasFraction = (amount: number): boolean => fractionOf(amount) > WHOLE;

/**
 * Whole shekels for amounts, adding up to `total`: each amount is rounded down (a negative one
 * away from zero), and the shekels left go one each to the amounts with the largest remainder, an earlier
 * row before a later one when two remainders are equal. An amount of whole shekels (zero too)
 * never takes one. Undefined when the total cannot be reached that way.
 */
function shareOut(total: number, amounts: readonly number[]): number[] | undefined {
  const shares = amounts.map(floorOf);
  const left = total - shares.reduce((sum, share) => sum + share, 0);
  const takers = amounts
    .map((amount, index) => ({ index, fraction: fractionOf(amount) }))
    .filter(({ index }) => hasFraction(amounts[index]!))
    .sort((first, second) => second.fraction - first.fraction || first.index - second.index);
  if (left < 0 || left > takers.length) {
    return undefined;
  }
  for (const { index } of takers.slice(0, left)) {
    shares[index]! += 1;
  }
  return shares;
}

export type PrintedRows = {
  rows: DocumentRow[];
  /**
   * Captions of the totals whose rows could not be made to add up to them; the rows then print
   * each rounded on its own
   */
  notAddingUp: string[];
};

/**
 * The printed figures of the rows, in whole shekels, so that every printed total equals the sum
 * of the printed figures that make it up. This is the one place the document rounds, so a shared
 * rule for printed documents can replace it.
 *
 * - The profit and the taxable income are each rounded on their own with `Math.round`, the
 *   rounding form 6111 uses: a half goes up, also below zero (-100.50 is -100). They never move
 *   to make the rows add up. Form 6111 can still show another shekel: its line 100 is the sum of
 *   its rounded profit and loss lines, and some of its adjustment lines are rounded apart. The
 *   `form-6111` check compares the two.
 * - The totals of the amounts added and deducted are whole shekels whose difference is exactly
 *   the printed taxable income less the printed profit. Each is its exact total rounded down or
 *   up; of the pairs that fit, the one nearest the exact totals is taken, and of two equally
 *   near, the one with the smaller total added.
 * - The rows of a group share out its printed total, and the parts of the split by tax rate share
 *   out the printed taxable income (`shareOut`).
 * - A row that prints as zero is left out, and a group left with no row is left out whole.
 *
 * When the exact amounts do not add up themselves (the tax report has an adjustment this table
 * does not print), or no whole shekels fit, each figure is rounded on its own and the totals that
 * do not add up are named.
 */
export function printedRows(exact: readonly ExactRow[]): PrintedRows {
  const amountOf = (row: ExactRow): number => row.amount ?? 0;
  const opening = exact.find(row => row.kind === 'opening');
  const total = exact.find(row => row.kind === 'total');
  const subtotals = exact.filter(row => row.kind === 'subtotal');
  const itemsOf = (subtotal: ExactRow | undefined): ExactRow[] => {
    if (!subtotal) {
      return [];
    }
    const end = exact.indexOf(subtotal);
    const start = exact.findLastIndex((row, index) => index < end && row.kind === 'heading');
    return exact.slice(start + 1, end).filter(row => row.kind === 'item');
  };
  const [addTotal, deductTotal] = [
    subtotals.find(row => row.key === 'addTotal'),
    subtotals.find(row => row.key === 'deductTotal'),
  ];
  const added = itemsOf(addTotal);
  const deducted = itemsOf(deductTotal);
  const split = exact.filter(row => row.kind === 'split');

  const shown = new Map<string, number>();
  const notAddingUp: string[] = [];
  const whole = (amount: number): number => figureOf(amount * 100).shown;
  const onItsOwn = (rows: readonly ExactRow[]) => {
    for (const row of rows) {
      shown.set(row.key, whole(amountOf(row)));
    }
  };

  // `|| 0`: Math.round gives -0 for -0.4, which would print as a negative
  const asForm6111 = (amount: number): number => Math.round(amount) || 0;
  const profit = opening ? asForm6111(amountOf(opening)) : 0;
  const taxable = total ? asForm6111(amountOf(total)) : 0;
  if (opening) {
    shown.set(opening.key, profit);
  }
  if (total) {
    shown.set(total.key, taxable);
  }

  // The amounts added and deducted
  const sum = (rows: readonly ExactRow[]) => rows.reduce((all, row) => all + amountOf(row), 0);
  const [exactAdded, exactDeducted] = [sum(added), sum(deducted)];
  const net = taxable - profit;
  const exactAddsUp = isNothing(
    ((opening ? amountOf(opening) : 0) +
      exactAdded -
      exactDeducted -
      (total ? amountOf(total) : 0)) *
      100,
  );
  const fits = [
    floorOf(exactAdded),
    floorOf(exactAdded) + 1,
    floorOf(exactDeducted) + net,
    floorOf(exactDeducted) + 1 + net,
  ]
    .filter((candidate, index, all) => all.indexOf(candidate) === index)
    .map(addedTotal => ({
      addedTotal,
      deductedTotal: addedTotal - net,
      addedShares: shareOut(addedTotal, added.map(amountOf)),
      deductedShares: shareOut(addedTotal - net, deducted.map(amountOf)),
    }))
    .filter(fit => fit.addedShares && fit.deductedShares)
    .sort(
      (first, second) =>
        Math.abs(first.addedTotal - exactAdded) +
          Math.abs(first.deductedTotal - exactDeducted) -
          (Math.abs(second.addedTotal - exactAdded) +
            Math.abs(second.deductedTotal - exactDeducted)) || first.addedTotal - second.addedTotal,
    );
  const fit = exactAddsUp ? fits[0] : undefined;
  if (fit) {
    added.forEach((row, index) => shown.set(row.key, fit.addedShares![index]!));
    deducted.forEach((row, index) => shown.set(row.key, fit.deductedShares![index]!));
    if (addTotal) {
      shown.set(addTotal.key, fit.addedTotal);
    }
    if (deductTotal) {
      shown.set(deductTotal.key, fit.deductedTotal);
    }
  } else {
    onItsOwn([...added, ...deducted, ...subtotals]);
    if (exactAddsUp && total) {
      notAddingUp.push(total.label);
    }
  }

  // The split of the taxable income by tax rate. The parts keep their signs: rounding down takes
  // a negative part away from zero, and the shekels left go to the largest remainders as above.
  if (split.length > 0) {
    const sumsToTotal = total && isNothing((sum(split) - amountOf(total)) * 100);
    const shares = sumsToTotal ? shareOut(taxable, split.map(amountOf)) : undefined;
    if (shares) {
      split.forEach((row, index) => shown.set(row.key, shares[index]! || 0));
    } else {
      onItsOwn(split);
      const printed = split.reduce((all, row) => all + (shown.get(row.key) ?? 0), 0);
      if (printed !== taxable) {
        notAddingUp.push(exact.find(row => row.key === 'splitHeading')?.label ?? 'split');
      }
    }
  }

  // What prints: no row of zero, no group without a row, no heading over nothing
  const rows: DocumentRow[] = [];
  const prints = (row: ExactRow): boolean => (shown.get(row.key) ?? 0) !== 0;
  const groups: Array<{ heading: ExactRow; body: ExactRow[] }> = [];
  for (const row of exact) {
    if (row.kind === 'heading') {
      groups.push({ heading: row, body: [] });
    } else if (row.kind === 'item' || row.kind === 'subtotal' || row.kind === 'split') {
      groups.at(-1)?.body.push(row);
    }
  }
  const left = new Set<string>();
  for (const { heading, body } of groups) {
    const lines = body.filter(row => row.kind !== 'subtotal');
    if (!lines.some(prints)) {
      for (const row of [heading, ...body]) {
        left.add(row.key);
      }
    }
    for (const row of lines) {
      if (!prints(row)) {
        left.add(row.key);
      }
    }
  }
  for (const { key, kind, label, amount } of exact) {
    if (left.has(key)) {
      continue;
    }
    if (amount === null) {
      rows.push({ key, kind, label, figure: null });
      continue;
    }
    const zero: ZeroText = kind === 'item' || kind === 'split' ? '-' : '0';
    const figure = shown.get(key) ?? 0;
    rows.push({
      key,
      kind,
      label,
      figure: { exact: figureOf(amount * 100).exact, shown: figure, text: shownText(figure, zero) },
    });
  }
  return { rows, notAddingUp };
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

  // The table, in shekels: every row that has an amount. What prints is decided where it rounds.
  const adjustments = ADJUSTMENTS.map(({ key, amount }) => ({ key, amount: amount(amounts) }));
  const something = (amount: number) => !isNothing(amount * 100);
  const added = adjustments.filter(({ amount }) => amount > 0 && something(amount));
  const deducted = adjustments.filter(({ amount }) => amount < 0 && something(amount));
  const addTotal = added.reduce((total, { amount }) => total + amount, 0);
  const deductTotal = deducted.reduce((total, { amount }) => total - amount, 0);
  // The donations are income at the company's own rate, as in line 510 of form 6111
  const incomeAtTaxRate = amounts.taxableIncome + amounts.donations;
  // The report's own taxable income before it is split by rate (`TaxReportYear.adjustedProfit`),
  // with the donations added back
  const taxableIncome = incomeAtTaxRate + amounts.specialTaxableIncome;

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
    if (rows.length === 0) {
      return;
    }
    exact.push({ key: heading, kind: 'heading', label: label(heading), amount: null });
    for (const { key, amount } of rows) {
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
  // With one rate there is one part: two rows with the same caption would say nothing.
  const oneRate = amounts.taxRate === amounts.specialTaxRate;
  const split = (
    oneRate
      ? [{ key: 'incomeAtTaxRate' as const, amount: taxableIncome, rate: amounts.taxRate }]
      : [
          { key: 'incomeAtTaxRate' as const, amount: incomeAtTaxRate, rate: amounts.taxRate },
          {
            key: 'incomeAtSpecialTaxRate' as const,
            amount: amounts.specialTaxableIncome,
            rate: amounts.specialTaxRate,
          },
        ]
  ).filter(({ amount }) => something(amount));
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
  const { rows } = printedRows(exact);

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
    reviewProblems.push(
      `The covering letter and the captions of the table are not marked as reviewed for ${year}.`,
    );
  }
  const companyProblems: string[] = [];
  if (!model.company.name) {
    companyProblems.push('The company has no name to print.');
  }
  const reportWarnings = [...warnings];
  // The tax is not computed on the taxable income this page prints when a loss stands beside an
  // income it cannot be set off against: the page nets them, the tax computation does not.
  const lossProblems: string[] = [];
  const { amounts } = input;
  // in whole shekels, as the page prints: thirty agorot below zero is not a loss anyone reads
  const loss = (amount: number) => Math.round(amount) < 0;
  const income = (amount: number) => Math.round(amount) > 0;
  if (loss(amounts.capitalResult)) {
    lossProblems.push(
      `The year has a capital loss of ${exactText(-amounts.capitalResult * 100)}, which is set off against capital gains and securities income only.`,
    );
  }
  if (
    amounts.taxRate !== amounts.specialTaxRate &&
    ((loss(amounts.taxableIncome) && income(amounts.specialTaxableIncome)) ||
      (income(amounts.taxableIncome) && loss(amounts.specialTaxableIncome)))
  ) {
    lossProblems.push(
      `The income at one tax rate is a loss (${exactText(Math.min(amounts.taxableIncome, amounts.specialTaxableIncome) * 100)}) while the income at the other is a profit (${exactText(Math.max(amounts.taxableIncome, amounts.specialTaxableIncome) * 100)}).`,
    );
  }
  // Form 6111 is filed beside this page. It rounds its lines its own way (line 100 is the sum of
  // its rounded profit and loss lines, some adjustments have lines of their own), so the two can
  // differ by a shekel or more, and only a comparison says so.
  const form6111Problems: string[] = [];
  const shownOf = (key: string) =>
    model.table.rows.find(row => row.key === key)?.figure?.shown ?? 0;
  if (input.form6111) {
    if (shownOf('profit') !== input.form6111.profit) {
      form6111Problems.push(
        `The profit printed here is ${exactText(shownOf('profit') * 100)} and line 100 of form 6111 is ${exactText(input.form6111.profit * 100)}.`,
      );
    }
    if (shownOf('taxableIncome') !== input.form6111.taxableIncome) {
      form6111Problems.push(
        `The taxable income printed here is ${exactText(shownOf('taxableIncome') * 100)} and line 500 of form 6111 is ${exactText(input.form6111.taxableIncome * 100)}.`,
      );
    }
  } else {
    form6111Problems.push(
      'Form 6111 could not be computed for the year, so the figures printed here were not compared with it.',
    );
  }
  // The tax report's taxable income leaves the donations out; in a year that has any, the check
  // says that they were added to it
  const withDonations = !isNothing(amounts.donations * 100);
  const totalProblems: string[] = [];
  if (!isNothing(found.exactDifference * 100)) {
    totalProblems.push(
      withDonations
        ? `The profit with the adjustments printed here differs from the tax report's taxable income with the donations added back by ${exactText(found.exactDifference * 100)}: the tax report has an adjustment this document does not print.`
        : `The profit with the adjustments printed here differs from the tax report's taxable income by ${exactText(found.exactDifference * 100)}: the tax report has an adjustment this document does not print.`,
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
          ? 'A person has not reviewed the texts of the document for this year.'
          : 'The texts of the document are marked as reviewed for this year.',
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
      'loss-presentation',
      lossProblems,
      said(
        lossProblems.length > 0
          ? 'The taxable income printed here nets a loss against income the tax is not computed together with; the accountant has to decide how the losses are presented on this page.'
          : 'No loss stands beside income it cannot be set off against.',
      ),
    ),
    check(
      'form-6111',
      form6111Problems,
      said(
        form6111Problems.length > 0
          ? 'The profit or the taxable income printed here is not what form 6111 reports for the year.'
          : 'The profit and the taxable income printed here are the ones form 6111 reports.',
      ),
    ),
    check(
      'adds-up',
      totalProblems,
      withDonations
        ? said(
            totalProblems.length > 0
              ? 'The rows of the table do not add up to the tax report’s taxable income with the donations added back.'
              : 'The profit with the adjustments comes to the tax report’s taxable income with the donations added back.',
          )
        : said(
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
          ? 'Some printed figures do not add up to their printed total.'
          : 'The printed figures add up to their printed totals.',
      ),
    ),
  ];
}
