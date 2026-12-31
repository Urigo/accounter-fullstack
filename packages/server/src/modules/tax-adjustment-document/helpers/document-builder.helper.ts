import {
  exactText,
  figureOf,
  fillVariables,
  hebrewLongDate,
  isNothing,
  paragraphsOf,
  shownText,
  textVariables,
  wholeProfitOfShekels,
  wholeText,
  type TextVariables,
  type ZeroText,
} from '../../financial-statements/helpers/statements-text.helper.js';
import {
  wholeLoss,
  type Form1344Column,
  type Form1344ColumnResult,
} from '../../report-1344/domain/form-1344.js';
import type { TaxBasketKey } from '../../reports/helpers/tax.helper.js';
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

export type DocumentRowKind =
  | 'opening'
  | 'heading'
  | 'item'
  | 'subtotal'
  /** the taxable income or the loss for tax, of a year whose baskets may be one amount */
  | 'total'
  /** a part of `total`: a basket */
  | 'split'
  /** a basket that is a bottom line itself, in a year with no `total` */
  | 'basket'
  /** a loss carried to the next years; part of no sum */
  | 'carried';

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
  /** the amount form 6111 adds back on line 183; a net refund is negative */
  donations: number;
  /** expenses that belong to an earlier tax year, less income that does */
  priorPeriodAdjustments: number;
  /** the income outside the regular-rate sort codes */
  taxableIncome: number;
  /** the income under them, with the result of securities sales */
  specialTaxableIncome: number;
};

/**
 * A kind of income the tax is computed on apart (`TaxBasket` of the tax report): a loss of one is
 * set off against nothing of another. The baskets add up to the taxable income of `DocumentAmounts`.
 */
export type DocumentBasket = {
  basket: TaxBasketKey;
  /** negative in a loss */
  income: number;
  /** a fraction: 0.23 */
  rate: number;
  /** of `CAPITAL`: the part of the year's capital loss already set off, which `income` is after */
  offsetInYear?: number;
};

/** What the document is compared with on form 1344 of the year. */
export type DocumentForm1344 = {
  columns: readonly Pick<
    Form1344ColumnResult,
    'column' | 'field1214' | 'opening' | 'currentYear' | 'utilized' | 'carriedForward'
  >[];
  /** the column a loss of each basket goes to; null when the form has none for it */
  columnOf: Partial<Record<TaxBasketKey, Form1344Column | null>>;
  /** The books know of losses of earlier years, and row 1 of the form has none (`OPENING_MISSING`) */
  openingMissing: boolean;
};

export type DocumentInput = {
  ownerId: string;
  year: number;
  settings: DocumentSettings;
  company: { name: string; registrationNumber: string | null };
  amounts: DocumentAmounts;
  baskets: readonly DocumentBasket[];
  /** what the tax report says makes the year's figures unreliable; whole sentences */
  warnings: readonly string[];
  /**
   * The same two figures as form 6111 reports them for the year: line 100 (the profit) and line
   * 500 (the taxable income); null when the form could not be computed
   */
  form6111: { profit: number; taxableIncome: number } | null;
  /** null when the form could not be computed */
  form1344: DocumentForm1344 | null;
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
    { key: 'priorPeriodAdjustments', amount: amounts => amounts.priorPeriodAdjustments },
    { key: 'securitiesFairValue', amount: amounts => amounts.securitiesFairValue },
  ];

/** A row before it is rounded: its amount in shekels, as it prints (a deduction is positive). */
export type ExactRow = {
  key: string;
  kind: DocumentRowKind;
  label: string;
  amount: number | null;
  /** of a `split` or a `basket`: its own whole shekels, which a loss always prints */
  own?: number;
  /** of a `carried` row: the key of the loss it carries */
  of?: string;
};

/** The rows a basket prints on: the income or the loss, and what is carried forward of a loss. */
const BASKET_ROWS: Readonly<
  Record<TaxBasketKey, { key: LabelKey; income: LabelKey; loss: LabelKey; carried: LabelKey }>
> = {
  ALL: {
    key: 'incomeAtTaxRate',
    income: 'incomeAtTaxRate',
    loss: 'lossAtTaxRate',
    carried: 'businessLossCarried',
  },
  PREFERRED_RATE: {
    key: 'incomeAtTaxRate',
    income: 'incomeAtTaxRate',
    loss: 'lossAtTaxRate',
    carried: 'businessLossCarried',
  },
  REGULAR_RATE: {
    key: 'incomeAtSpecialTaxRate',
    income: 'incomeAtSpecialTaxRate',
    loss: 'lossAtSpecialTaxRate',
    carried: 'regularRateLossCarried',
  },
  // always a loss: a capital gain is income at the regular rate
  CAPITAL: {
    key: 'capitalLoss',
    income: 'capitalLoss',
    loss: 'capitalLoss',
    carried: 'capitalLossCarried',
  },
};

/**
 * A basket in whole shekels, a loss as form 1344 rounds it: the capital loss there is row 2 less
 * row 4, each rounded on its own. So a capital loss of under half a shekel can be a whole shekel
 * (10.60 less 10.40 is 11 less 10). It is left so, and printed, because form 1344 carries it.
 */
export function wholeBasket({ income, offsetInYear = 0 }: DocumentBasket): number {
  return income < 0
    ? wholeLoss(offsetInYear) - wholeLoss(offsetInYear - income) || 0
    : wholeProfitOfShekels(income);
}

/**
 * The baskets that print, each with its whole shekels. One that rounds to zero (under half a
 * shekel, or half a shekel of loss) is no basket for the page: it has no row, and beside one other
 * basket it does not make the year one with two.
 */
const printedBaskets = (baskets: readonly DocumentBasket[]) =>
  baskets
    .map(basket => ({ ...basket, whole: wholeBasket(basket) }))
    .filter(({ whole }) => whole !== 0);

/**
 * The most shekels that rounding alone can put between the baskets, each rounded on its own, and
 * their sum rounded once: a shekel for every amount rounded but one. A basket that prints nothing
 * was rounded too, and a capital loss with an offset is two amounts (`wholeBasket`).
 */
function roundingAllowance(baskets: readonly DocumentBasket[]): number {
  const rounded = baskets
    .filter(({ income }) => !isNothing(income * 100))
    .reduce((count, { offsetInYear = 0 }) => count + (isNothing(offsetInYear * 100) ? 1 : 2), 0);
  return Math.max(0, rounded - 1);
}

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

/**
 * The printed figures of the rows, in whole shekels, so that every printed total equals the sum
 * of the printed figures that make it up. This is the one place the document rounds, so a shared
 * rule for printed documents can replace it.
 *
 * - The profit, and the taxable income of a year with no loss, are each rounded on their own
 *   (`wholeProfitOfShekels`), with the rounding the financial statements print a profit with and
 *   form 6111 rounds each amount with: a half goes up, also below zero (-100.50 is -100). They never
 *   move to make the rows add up. Form 6111 can still show another shekel, because it adds up
 *   amounts it rounded apart: its line 100 is the sum of its profit and loss lines, and some of its
 *   adjustments have lines of their own. The `form-6111` check compares the two.
 * - The totals of the amounts added and deducted are whole shekels whose difference is exactly
 *   the printed taxable income less the printed profit. Each is its exact total rounded down or
 *   up; of the pairs that fit, the one nearest the exact totals is taken, and of two equally
 *   near, the one with the smaller total added.
 * - The rows of a group share out its printed total, and the parts of the split by tax rate share
 *   out the printed taxable income (`shareOut`).
 * - A loss always prints as form 1344 rounds it (`ExactRow.own`), because it is carried on to later
 *   years. The baskets with a profit then share out what makes all of them the rounded taxable
 *   income, which is line 500 of form 6111. When they cannot, each basket prints its own whole
 *   shekels and the amounts added and deducted take the difference. When those cannot either, the
 *   baskets differ by the rounding from what the rows above them come to, and the `shown-sums`
 *   check says so. A printed total is always the sum of its printed parts.
 * - A loss carried forward prints the figure of the loss it carries.
 * - A row that prints as zero is left out, and a group left with no row is left out whole.
 *
 * When the exact amounts do not add up themselves (the tax report has an adjustment this table
 * does not print), or no whole shekels fit, the adjustments are each rounded on their own and the
 * `shown-sums` check names the totals that do not add up.
 */
export function printedRows(
  exact: readonly ExactRow[],
  /** the taxable income of all the baskets, those that print nothing included */
  exactTaxable: number,
): DocumentRow[] {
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
  const parts = exact.filter(row => row.kind === 'split' || row.kind === 'basket');

  const shown = new Map<string, number>();
  const onItsOwn = (rows: readonly ExactRow[]) => {
    for (const row of rows) {
      shown.set(row.key, wholeProfitOfShekels(amountOf(row)));
    }
  };

  const profit = opening ? wholeProfitOfShekels(amountOf(opening)) : 0;
  const taxable = wholeProfitOfShekels(exactTaxable);
  if (opening) {
    shown.set(opening.key, profit);
  }

  // The amounts added and deducted
  const sum = (rows: readonly ExactRow[]) => rows.reduce((all, row) => all + amountOf(row), 0);
  const [exactAdded, exactDeducted] = [sum(added), sum(deducted)];
  const exactAddsUp = isNothing(
    ((opening ? amountOf(opening) : 0) + exactAdded - exactDeducted - exactTaxable) * 100,
  );
  /** The amounts added and deducted in whole shekels, `net` apart; undefined when none fit */
  const adjustmentsFor = (net: number) =>
    [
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
              Math.abs(second.deductedTotal - exactDeducted)) ||
          first.addedTotal - second.addedTotal,
      )[0];

  // The figures the baskets may print, the preferred ones first
  const ownOf = (row: ExactRow): number => row.own ?? wholeProfitOfShekels(amountOf(row));
  const profits = parts.filter(row => ownOf(row) > 0);
  const lossTotal = parts.reduce((all, row) => all + Math.min(0, ownOf(row)), 0);
  const profitShares = shareOut(taxable - lossTotal, profits.map(amountOf));
  const partFigures = [
    // beside a loss, a basket is not rounded away: it is why the year has no total
    profitShares && (lossTotal === 0 || !profitShares.includes(0))
      ? parts.map(row => profitShares[profits.indexOf(row)] ?? ownOf(row))
      : undefined,
    parts.map(ownOf),
  ].filter(figures => figures !== undefined);
  // The last resort is a gap of rounding between the rows above the baskets and the baskets, the
  // smallest that lets the amounts added and deducted add up to their own totals
  const layouts = [0, 1, -1, 2, -2].flatMap(gap =>
    partFigures.map(figures => {
      // with no basket to print, the total stands alone
      const result = parts.length > 0 ? figures.reduce((all, one) => all + one, 0) : taxable;
      return {
        figures,
        result,
        fit: exactAddsUp ? adjustmentsFor(result + gap - profit) : undefined,
      };
    }),
  );
  const { figures, result, fit } = layouts.find(layout => layout.fit) ?? layouts[0]!;
  parts.forEach((row, index) => shown.set(row.key, figures[index]! || 0));
  if (total) {
    shown.set(total.key, result);
  }
  for (const row of exact) {
    if (row.kind === 'carried' && row.of) {
      shown.set(row.key, -(shown.get(row.of) ?? 0) || 0);
    }
  }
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
  }

  // What prints: no row of zero, no group without a row, no heading over nothing
  const rows: DocumentRow[] = [];
  const prints = (row: ExactRow): boolean => (shown.get(row.key) ?? 0) !== 0;
  const groups: Array<{ heading: ExactRow; body: ExactRow[] }> = [];
  for (const row of exact) {
    if (row.kind === 'heading') {
      groups.push({ heading: row, body: [] });
    } else if (row.kind !== 'opening' && row.kind !== 'total') {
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
    const zero: ZeroText =
      kind === 'opening' || kind === 'subtotal' || kind === 'total' ? '0' : '-';
    const figure = shown.get(key) ?? 0;
    rows.push({
      key,
      kind,
      label,
      figure: { exact: figureOf(amount * 100).exact, shown: figure, text: shownText(figure, zero) },
    });
  }
  return rows;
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
  // A total nets nothing when the year has one basket, or when every basket is a profit. Otherwise
  // each basket is a bottom line of its own, and no amount of all of them is printed.
  const baskets = printedBaskets(input.baskets);
  const apart = baskets.length > 1 && baskets.some(({ whole }) => whole < 0);
  const lossYear = baskets.some(({ whole }) => whole < 0);
  const basketCaption = ({ basket, rate, whole }: (typeof baskets)[number]): string =>
    label(BASKET_ROWS[basket][whole < 0 ? 'loss' : 'income'], { rate: rateText(rate) });
  if (!apart) {
    exact.push({
      key: 'taxableIncome',
      kind: 'total',
      label: label(lossYear ? 'taxableIncomeWhenLoss' : 'taxableIncome'),
      amount: taxableIncome,
    });
  }
  if (baskets.length > 0) {
    const key = apart ? 'basketsHeading' : 'splitHeading';
    exact.push({
      key,
      kind: 'heading',
      label: label(!apart && lossYear ? 'splitHeadingWhenLoss' : key),
      amount: null,
    });
  }
  for (const basket of baskets) {
    const { key, carried } = BASKET_ROWS[basket.basket];
    exact.push({
      key,
      kind: apart ? 'basket' : 'split',
      label: basketCaption(basket),
      amount: basket.income,
      own: basket.whole,
    });
    if (basket.whole < 0) {
      exact.push({
        key: carried,
        kind: 'carried',
        label: label(carried),
        amount: -basket.income,
        of: key,
      });
    }
  }
  const rows = printedRows(exact, taxableIncome);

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
      taxableIncome,
      lossPresentation: lossPresentationProblems(
        rows,
        baskets.map(basket => ({
          key: BASKET_ROWS[basket.basket].key,
          caption: basketCaption(basket),
          income: basket.income,
          whole: basket.whole,
        })),
      ),
    }),
  };
}

function check(
  key: string,
  problems: string[],
  message: string,
  /** what is worth knowing though nothing has to be fixed; alone, it makes the check INFO */
  notes: string[] = [],
): DocumentCheck {
  const status = problems.length > 0 ? 'FAIL' : notes.length > 0 ? 'INFO' : 'PASS';
  return { key, status, message, details: [...problems, ...notes] };
}

/**
 * What is wrong with the way the printed rows present the baskets, each named by its caption: a
 * basket with no row of its own, or one that prints another amount or as the other of income and
 * loss, and a total that nets a loss against another basket. A shekel of an income is rounding; a
 * loss never moves.
 */
export function lossPresentationProblems(
  rows: readonly DocumentRow[],
  baskets: readonly { key: string; caption: string; income: number; whole: number }[],
): string[] {
  const problems: string[] = [];
  const total = rows.find(row => row.kind === 'total');
  if (total && baskets.length > 1 && baskets.some(({ whole }) => whole < 0)) {
    problems.push(
      `The total "${total.label}" of ${wholeText(total.figure?.shown ?? 0)} nets a loss against another kind of income or loss.`,
    );
  }
  for (const { key, caption, income, whole } of baskets) {
    const row = rows.find(
      candidate =>
        candidate.key === key && (candidate.kind === 'split' || candidate.kind === 'basket'),
    );
    const shown = row?.figure?.shown;
    if (row === undefined || shown === undefined) {
      if (whole === 1) {
        // a single shekel of income may round away when the rows cannot add up with it
        continue;
      }
      problems.push(`"${caption}" of ${exactText(income * 100)} has no row of its own.`);
    } else if (row.label !== caption) {
      problems.push(
        `The row of "${caption}", ${exactText(income * 100)}, is captioned "${row.label}".`,
      );
    } else if (Math.abs(shown - whole) > (whole < 0 ? 0 : 1)) {
      problems.push(
        `"${caption}" is ${exactText(income * 100)} in the tax report and ${wholeText(shown)} here.`,
      );
    }
  }
  return problems;
}

/** The losses printed here against form 1344: what has to be fixed, and what is only to be known. */
function form1344Findings(
  rows: readonly DocumentRow[],
  baskets: ReturnType<typeof printedBaskets>,
  form: DocumentForm1344 | null,
): { problems: string[]; infoIssues: string[] } {
  const problems: string[] = [];
  const infoIssues: string[] = [];
  const losses = baskets.filter(({ whole }) => whole < 0);
  if (!form) {
    problems.push(
      'Form 1344 could not be computed for the year, so the losses printed here were not compared with it.',
    );
    // with no loss printed there is nothing to compare, so it holds nothing up
    if (losses.length === 0) {
      return { problems: [], infoIssues: problems };
    }
    return { problems, infoIssues };
  }
  const shownOf = (key: string) => rows.find(row => row.key === key)?.figure?.shown ?? 0;
  /** The loss of the year as the form has it: row 4 of a capital loss is its offset in the year */
  const ofYear = ({ column, currentYear, utilized }: DocumentForm1344['columns'][number]) =>
    (currentYear.amount ?? 0) - (column === 'CAPITAL' ? (utilized.amount ?? 0) : 0);

  const compared = new Set<Form1344Column>();
  let unplaced = 0;
  const openingIssues: string[] = [];
  if (form.openingMissing) {
    openingIssues.push(
      'The books carry a deferred tax asset from earlier loss years, but no losses of earlier years are entered on form 1344 (row 1). Type them there, or 0 when there are none.',
    );
  }
  // the loss carried forward printed here would leave them out; with no loss, nothing does
  if (losses.length > 0) {
    problems.push(...openingIssues);
  } else {
    infoIssues.push(...openingIssues);
  }
  for (const { basket, whole } of losses) {
    const { key, carried } = BASKET_ROWS[basket];
    const printed = -shownOf(key);
    const column = form.columns.find(candidate => candidate.column === form.columnOf[basket]);
    if (!column) {
      unplaced = -whole;
      problems.push(
        `Form 1344 has no column for the loss of ${wholeText(printed)} taxed at the regular rate: ask the accountant where it goes.`,
      );
      continue;
    }
    compared.add(column.column);
    const { field1214, opening, carriedForward } = column;
    const loss = ofYear(column);
    if (loss !== printed) {
      problems.push(
        `The loss of the year printed here is ${wholeText(printed)} and column ${field1214} of form 1344 has ${wholeText(loss)}.`,
      );
    }
    if ((opening.amount ?? 0) > 0) {
      problems.push(
        `Column ${field1214} of form 1344 has ${wholeText(opening.amount ?? 0)} of losses of earlier years, which are not in the loss carried forward printed here (${wholeText(shownOf(carried))}).`,
      );
    } else if (carriedForward === null) {
      problems.push(
        `Column ${field1214} of form 1344 has an error, so the loss carried forward printed here was not compared with it.`,
      );
    } else if (carriedForward !== loss) {
      problems.push(
        `The loss carried forward printed here is ${wholeText(shownOf(carried))} and row 5 of column ${field1214} of form 1344 is ${wholeText(carriedForward)}.`,
      );
    }
    // Nobody confirmed row 1 (`UNCONFIRMED` of `form1344ColumnStatus`): a final copy would carry this
    // year's loss alone while there may be earlier ones
    if (opening.source !== 'MANUAL') {
      problems.push(
        `Losses of earlier years (row 1) are not entered in column ${field1214} of form 1344, so the loss carried forward printed here is of this year alone. Type them there, or 0 when there are none.`,
      );
    }
  }
  for (const column of form.columns) {
    if (compared.has(column.column)) {
      continue;
    }
    const loss = ofYear(column);
    // a loss at the regular rate that a person placed in a column is reported above
    if (loss > 0 && loss !== unplaced) {
      problems.push(
        `Column ${column.field1214} of form 1344 has a loss of the year of ${wholeText(loss)}, which is not printed here.`,
      );
    }
    if ((column.opening.amount ?? 0) > 0) {
      infoIssues.push(
        `Column ${column.field1214} of form 1344 has ${wholeText(column.opening.amount ?? 0)} of losses of earlier years, which this document does not show.`,
      );
    }
  }
  return { problems, infoIssues };
}

function checksOf(
  input: DocumentInput,
  model: Omit<DocumentModel, 'checks'>,
  found: {
    unresolved: string[];
    exactDifference: number;
    taxableIncome: number;
    lossPresentation: string[];
  },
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
  const sumInfoIssues: string[] = [];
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
  const comesTo =
    (figure('profit') ?? 0) + (figure('addTotal') ?? 0) - (figure('deductTotal') ?? 0);
  const sumOf = (kind: DocumentRowKind) =>
    model.table.rows
      .filter(row => row.kind === kind)
      .reduce((sum, row) => sum + (row.figure?.shown ?? 0), 0);
  const apart = model.table.rows.some(row => row.kind === 'basket');
  const isRounding = (gap: number) => Math.abs(gap) <= roundingAllowance(input.baskets);
  const compareBaskets = (name: string, printed: number | null) => {
    if (
      printed !== null &&
      comesTo !== printed &&
      isRounding(comesTo - printed) &&
      isNothing(found.exactDifference * 100)
    ) {
      sumInfoIssues.push(
        `The printed rows come to ${wholeText(comesTo)} and the incomes and losses under them to ${wholeText(printed)}: a difference of rounding, as each loss is printed as form 1344 has it.`,
      );
    } else {
      compare(name, comesTo, printed);
    }
  };
  if (apart) {
    compareBaskets(labelOf('basketsHeading'), sumOf('basket'));
  } else {
    compareBaskets(labelOf('taxableIncome'), figure('taxableIncome'));
    if (model.table.rows.some(row => row.kind === 'split')) {
      compare(labelOf('splitHeading'), sumOf('split'), figure('taxableIncome'));
    }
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
  const lossProblems = found.lossPresentation;
  const form1344 = form1344Findings(
    model.table.rows,
    printedBaskets(input.baskets),
    input.form1344,
  );
  // Form 6111 is filed beside this page. It rounds its lines its own way (line 100 is the sum of
  // its rounded profit and loss lines, some adjustments have lines of their own), so the two can
  // differ by a shekel or more, and only a comparison says so.
  const form6111Problems: string[] = [];
  const form6111InfoIssues: string[] = [];
  const shownOf = (key: string) =>
    model.table.rows.find(row => row.key === key)?.figure?.shown ?? 0;
  if (input.form6111) {
    if (shownOf('profit') !== input.form6111.profit) {
      form6111Problems.push(
        `The profit printed here is ${exactText(shownOf('profit') * 100)} and line 100 of form 6111 is ${exactText(input.form6111.profit * 100)}.`,
      );
    }
    // line 500 is one amount of all the baskets, so the baskets are compared with it together
    const taxable = apart ? sumOf('basket') : shownOf('taxableIncome');
    const line500 = input.form6111.taxableIncome;
    if (taxable !== line500) {
      if (wholeProfitOfShekels(found.taxableIncome) === line500 && isRounding(taxable - line500)) {
        form6111InfoIssues.push(
          `The incomes and losses printed here come to ${wholeText(taxable)} and line 500 of form 6111 is ${wholeText(line500)}: a difference of rounding, as each loss is rounded on its own.`,
        );
      } else if (apart) {
        form6111Problems.push(
          `The incomes and losses printed here come to ${exactText(taxable * 100)} and line 500 of form 6111 is ${exactText(line500 * 100)}.`,
        );
      } else {
        form6111Problems.push(
          `The taxable income printed here is ${exactText(taxable * 100)} and line 500 of form 6111 is ${exactText(line500 * 100)}.`,
        );
      }
    }
  } else {
    form6111Problems.push(
      'Form 6111 could not be computed for the year, so the figures printed here were not compared with it.',
    );
  }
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
          ? 'The kinds of income and loss are not each printed apart.'
          : 'Each kind of income or loss is printed apart, and no total nets a loss against another.',
      ),
    ),
    check(
      'form-1344',
      form1344.problems,
      said(
        form1344.problems.length > 0
          ? 'A loss printed here differs from form 1344 of the year, or the form is not complete.'
          : 'No loss printed here differs from form 1344.',
      ),
      form1344.infoIssues,
    ),
    check(
      'form-6111',
      form6111Problems,
      said(
        form6111Problems.length > 0
          ? 'The profit or the taxable income printed here is not what form 6111 reports for the year.'
          : 'The profit and the taxable income printed here are the ones form 6111 reports.',
      ),
      form6111InfoIssues,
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
          ? 'Some printed figures do not add up to their printed total.'
          : sumInfoIssues.length > 0
            ? 'The printed figures add up to their printed totals, apart from a difference of rounding.'
            : 'The printed figures add up to their printed totals.',
      ),
      sumInfoIssues,
    ),
  ];
}
