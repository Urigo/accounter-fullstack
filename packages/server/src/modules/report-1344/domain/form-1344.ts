import { wholeProfitOfShekels } from '../../financial-statements/helpers/statements-text.helper.js';
import type { TaxBasketKey } from '../../reports/helpers/tax.helper.js';

/**
 * Form 1344, the statement of losses carried forward ("הפסדים מועברים"), an appendix to the annual
 * return of a company (form 1214). The form has seven columns, one per kind of loss, and five rows:
 *
 * 1. losses carried from earlier years
 * 2. losses of the tax year
 * 3. losses that can be offset (1 + 2)
 * 4. losses offset in the tax year, in the tax adjustment report
 * 5. losses carried to the next year (3 - 4), which go to a field of form 1214 per column
 *
 * This file is pure: plain data in, the filled form and its issues out. What the books can say is
 * computed; what they cannot is typed, and a typed cell always wins over a computed one. Amounts
 * are whole shekels.
 *
 * TO CONFIRM WITH THE ACCOUNTANT (each cell can be typed over meanwhile):
 *
 * TODO(form 1344, Q1): the business loss of a year goes to the technology column (field 164) when a
 * technology regime is in force that year, and to the business column (086) otherwise.
 * TODO(form 1344, Q2): under two tax rates, the loss of the income taxed at the regular rate has no
 * column of its own, so it is reported as an issue and placed nowhere.
 * TODO(form 1344, Q3): the capital column (225) shows the year's whole loss on securities in row 2
 * and the part offset against the year's dividends and interest in row 4.
 * TODO(form 1344, Q4): in a year with a profit, row 4 is proposed as the carried loss up to the
 * income: a capital loss first, against the capital gain, then the business losses, each against
 * the income it is kept with in the tax computation.
 */

/** The form's columns, in its order (right to left on the paper). */
export const FORM_1344_COLUMNS = [
  'BUSINESS',
  'CAPITAL',
  'SECURITIES_UNTIL_2005',
  'REAL_SECURITIES',
  'BUILDING_RENTAL',
  'TECHNOLOGY_ENTERPRISE',
  'OTHER',
] as const;
export type Form1344Column = (typeof FORM_1344_COLUMNS)[number];

/** The rows a person can type (1, 2 and 4); rows 3 and 5 are always computed. */
export const FORM_1344_INPUT_ROWS = ['OPENING', 'CURRENT_YEAR', 'UTILIZED'] as const;
export type Form1344InputRow = (typeof FORM_1344_INPUT_ROWS)[number];

export type Form1344CellKey = `${Form1344Column}.${Form1344InputRow}`;

/** The typed cells: whole shekels, not negative. */
export type Form1344Amounts = Partial<Record<Form1344CellKey, number>>;

/** The form 1214 field row 5 of each column is copied to. */
export const FORM_1344_FIELDS_1214: Readonly<Record<Form1344Column, string>> = {
  BUSINESS: '086',
  CAPITAL: '225',
  SECURITIES_UNTIL_2005: '160',
  REAL_SECURITIES: '096',
  BUILDING_RENTAL: '126',
  TECHNOLOGY_ENTERPRISE: '164',
  OTHER: '065',
};

/** What the year's tax computation says that the form needs. */
export type Form1344Books = {
  /** A technology regime is in force in the tax year. */
  technologyEnterprise: boolean;
  /**
   * The taxable income of the year, negative in a loss. `ALL` when the year has one tax rate, else
   * the income at the preferred rate and the income at the regular rate, apart. Neither includes
   * the capital loss the year could not offset.
   */
  income: { all: number } | { preferredRate: number; regularRate: number };
  /** The year's realized result on securities: a gain, or a loss as a negative amount. */
  capitalResult: number;
  /** The part of the year's capital loss offset against its dividends and interest. */
  capitalLossOffset: number;
  /** The books carry a deferred tax asset into the year: an earlier year had a loss. */
  deferredTaxAssetCarriedIn: boolean;
  /** Row 5 of last year's form 1344, for the columns it can be relied on for (`form1344Carried`). */
  lastYearCarried: Form1344Carried;
  /**
   * The amounts typed on last year's form 1214, by field: what it carried to this year. Both are
   * offered for row 1, never filled in on their own, and form 1344 comes first: form 1214 copies it.
   */
  lastYear1214Amounts: Readonly<Partial<Record<string, number>>>;
  /** The amounts typed on this year's form 1214, by field, to compare with row 5. */
  form1214Amounts: Readonly<Partial<Record<string, number>>>;
};

/** Row 5 by column; only the columns `form1344Carried` takes. */
export type Form1344Carried = Readonly<Partial<Record<Form1344Column, number>>>;

export type Form1344CellSource = 'COMPUTED' | 'MANUAL' | 'EMPTY';

export type Form1344Cell = {
  /** What the form shows; `null` is an empty cell. */
  amount: number | null;
  /** What the books say, also when a typed amount replaces it; `null` when they say nothing. */
  computedAmount: number | null;
  /** An amount found elsewhere that a person may want to type; not on the form. */
  suggestedAmount: number | null;
  /** The form of last year the suggested amount is from. */
  suggestedFrom: Form1344SuggestionSource | null;
  source: Form1344CellSource;
};

export type Form1344SuggestionSource = 'FORM_1344' | 'FORM_1214';

export type Form1344ColumnResult = {
  column: Form1344Column;
  field1214: string;
  /** Row 1 */
  opening: Form1344Cell;
  /** Row 2 */
  currentYear: Form1344Cell;
  /** Row 3 = 1 + 2 */
  total: number | null;
  /** Row 4 */
  utilized: Form1344Cell;
  /** Row 5 = 3 - 4; `null` also when row 4 is more than row 3, as no loss is negative */
  carriedForward: number | null;
};

export type Form1344IssueCode =
  | 'UTILIZED_ABOVE_TOTAL'
  | 'FORM_1214_DIFFERS'
  | 'OTHER_LOSS_DETAILS_MISSING'
  | 'REGULAR_RATE_LOSS_NOT_PLACED'
  | 'OPENING_MISSING'
  | 'OPENING_NOT_CONFIRMED'
  | 'UTILIZATION_PROPOSED';

export type Form1344Issue = {
  code: Form1344IssueCode;
  severity: 'ERROR' | 'WARNING' | 'INFO';
  message: string;
  column: Form1344Column | null;
};

export type Form1344Result = {
  /** The year has a current or a carried loss, so the form has to be filed. */
  required: boolean;
  columns: Form1344ColumnResult[];
  issues: Form1344Issue[];
};

/**
 * A loss, given as a positive amount, in whole shekels. It is rounded as the negative profit it is,
 * the way form 6111 and the tax adjustment document round it: a loss of 100,000.50 is 100,000 on
 * all of them.
 */
export function wholeLoss(loss: number): number {
  return -wholeProfitOfShekels(-loss) || 0;
}

/** A positive whole loss, or `null`: the form leaves a cell with nothing to say empty. */
function positiveLossOrNull(loss: number): number | null {
  const whole = wholeLoss(loss);
  return whole > 0 ? whole : null;
}

type Suggestion = { amount: number; from: Form1344SuggestionSource };

/** What last year's forms offer for row 1 of a column: its form 1344 when it says, or its 1214. */
function openingSuggestion(books: Form1344Books, column: Form1344Column): Suggestion | null {
  const carried = books.lastYearCarried[column];
  const [amount, from] =
    carried === undefined
      ? [books.lastYear1214Amounts[FORM_1344_FIELDS_1214[column]] ?? 0, 'FORM_1214' as const]
      : [carried, 'FORM_1344' as const];
  const whole = positiveLossOrNull(amount);
  return whole === null ? null : { amount: whole, from };
}

function cellOf(
  typed: number | undefined,
  computedAmount: number | null,
  suggestion: Suggestion | null = null,
): Form1344Cell {
  const suggested = {
    suggestedAmount: suggestion?.amount ?? null,
    suggestedFrom: suggestion?.from ?? null,
  };
  if (typed !== undefined) {
    return { amount: typed, computedAmount, ...suggested, source: 'MANUAL' };
  }
  return {
    amount: computedAmount,
    computedAmount,
    ...suggested,
    source: computedAmount === null ? 'EMPTY' : 'COMPUTED',
  };
}

/**
 * The column a loss of a tax basket goes to; null when the form has none for it. The one place that
 * decides it, for the form and for whoever compares a loss with the form (questions Q1 and Q2 above).
 */
export function lossColumnOf(
  basket: TaxBasketKey,
  { technologyEnterprise }: Pick<Form1344Books, 'technologyEnterprise'>,
): Form1344Column | null {
  switch (basket) {
    case 'ALL':
    case 'PREFERRED_RATE':
      return businessLossColumn(technologyEnterprise);
    case 'CAPITAL':
      return 'CAPITAL';
    case 'REGULAR_RATE':
      return null;
  }
}

const businessLossColumn = (technologyEnterprise: boolean) =>
  technologyEnterprise ? 'TECHNOLOGY_ENTERPRISE' : 'BUSINESS';

/** Row 2 of each column the books know about. */
function currentYearLosses(books: Form1344Books): Partial<Record<Form1344Column, number>> {
  const { income } = books;
  const businessIncome = 'all' in income ? income.all : income.preferredRate;
  return {
    [businessLossColumn(books.technologyEnterprise)]: -businessIncome,
    CAPITAL: -books.capitalResult,
  };
}

/**
 * Row 4 of the columns the books know about, from the losses each could use (row 3). The order
 * follows the deferred tax asset (`computeDeferredTax`): a capital loss against the capital gain,
 * then each business loss against the income it is kept with. What one loss used is not there for
 * the next one. A typed row 4 counts as used.
 */
function utilizedLosses(
  books: Form1344Books,
  totals: Readonly<Record<Form1344Column, number | null>>,
  typed: Form1344Amounts,
): Partial<Record<Form1344Column, number>> {
  const { income, technologyEnterprise } = books;
  const separate = 'all' in income ? null : income;
  // the capital gain is part of the regular-rate income, or of the single one
  const left = {
    gainPool: Math.max(0, wholeProfitOfShekels('all' in income ? income.all : income.regularRate)),
    preferred: Math.max(0, wholeProfitOfShekels(separate?.preferredRate ?? 0)),
  };
  const result: Partial<Record<Form1344Column, number>> = {};
  const use = (column: Form1344Column, pool: keyof typeof left, upTo = Infinity) => {
    const total = totals[column];
    if (total === null) {
      return;
    }
    const proposed = Math.min(total, left[pool], upTo);
    result[column] = proposed;
    left[pool] = Math.max(0, left[pool] - (typed[`${column}.UTILIZED`] ?? proposed));
  };

  if (books.capitalResult < 0) {
    if (totals.CAPITAL !== null) {
      // row 2 may be typed lower than the books' loss, and no more than row 3 can be offset
      result.CAPITAL = Math.min(totals.CAPITAL, wholeLoss(books.capitalLossOffset));
    }
  } else {
    use('CAPITAL', 'gainPool', wholeProfitOfShekels(books.capitalResult));
  }

  const main = businessLossColumn(technologyEnterprise);
  if (separate) {
    use(main, 'preferred');
    if (technologyEnterprise) {
      use('BUSINESS', 'gainPool');
    }
  } else {
    use(main, 'gainPool');
    use(technologyEnterprise ? 'BUSINESS' : 'TECHNOLOGY_ENTERPRISE', 'gainPool');
  }
  return result;
}

/** Fills the form from the books and the typed cells. */
export function computeForm1344(
  books: Form1344Books,
  typed: Form1344Amounts,
  otherLossDetails: string | null,
): Form1344Result {
  const losses = currentYearLosses(books);
  const upper = FORM_1344_COLUMNS.map(column => {
    const opening = cellOf(typed[`${column}.OPENING`], null, openingSuggestion(books, column));
    const currentYear = cellOf(
      typed[`${column}.CURRENT_YEAR`],
      positiveLossOrNull(losses[column] ?? 0),
    );
    const total =
      opening.amount === null && currentYear.amount === null
        ? null
        : (opening.amount ?? 0) + (currentYear.amount ?? 0);
    return { column, opening, currentYear, total };
  });

  const totals = Object.fromEntries(upper.map(({ column, total }) => [column, total])) as Record<
    Form1344Column,
    number | null
  >;
  const utilizedByColumn = utilizedLosses(books, totals, typed);
  const columns = upper.map(({ column, opening, currentYear, total }): Form1344ColumnResult => {
    const utilized = cellOf(typed[`${column}.UTILIZED`], utilizedByColumn[column] ?? null);
    return {
      column,
      field1214: FORM_1344_FIELDS_1214[column],
      opening,
      currentYear,
      total,
      utilized,
      carriedForward:
        total === null || (utilized.amount ?? 0) > total ? null : total - (utilized.amount ?? 0),
    };
  });

  const required = columns.some(({ total }) => total !== null && total > 0);
  return {
    required,
    columns,
    issues: form1344Issues(books, { required, columns }, otherLossDetails),
  };
}

/**
 * How far row 5 of a column can be relied on by another form:
 * - `ERROR`: the column has an error, so it is not to be filed.
 * - `EMPTY`: there is nothing in the column.
 * - `UNCONFIRMED`: nobody typed row 1, so losses of earlier years may be missing from row 5. The
 *   books do not know them; a typed 0 says there are none.
 * - `CONFIRMED`: row 5 is the loss to carry, 0 included.
 */
export type Form1344ColumnStatus = 'ERROR' | 'EMPTY' | 'UNCONFIRMED' | 'CONFIRMED';

export function form1344ColumnStatus(
  { issues }: Pick<Form1344Result, 'issues'>,
  { column, opening, carriedForward }: Form1344ColumnResult,
): Form1344ColumnStatus {
  if (issues.some(issue => issue.severity === 'ERROR' && issue.column === column)) {
    return 'ERROR';
  }
  if (carriedForward === null) {
    return 'EMPTY';
  }
  return opening.source === 'MANUAL' ? 'CONFIRMED' : 'UNCONFIRMED';
}

/** Row 5 of the `CONFIRMED` columns: what form 1214 and next year's form may take over. */
export function form1344Carried(form: Form1344Result): Form1344Carried {
  return Object.fromEntries(
    form.columns.flatMap(result =>
      form1344ColumnStatus(form, result) === 'CONFIRMED'
        ? [[result.column, result.carriedForward]]
        : [],
    ),
  );
}

/**
 * The loss a field of form 1214 set by hand is compared with, or `null` when there is nothing to
 * compare: the form has no loss at all, or row 5 cannot be computed. A column left empty beside
 * others with losses carries 0.
 */
export function form1344CarriedToCompare(
  { required }: Pick<Form1344Result, 'required'>,
  { carriedForward, total, utilized }: Form1344ColumnResult,
): number | null {
  if (carriedForward !== null) {
    return carriedForward;
  }
  return required && total === null && utilized.amount === null ? 0 : null;
}

function form1344Issues(
  books: Form1344Books,
  form: Pick<Form1344Result, 'required' | 'columns'>,
  otherLossDetails: string | null,
): Form1344Issue[] {
  const { columns } = form;
  const issues: Form1344Issue[] = [];

  for (const { column, field1214, total, utilized } of columns) {
    if ((utilized.amount ?? 0) > (total ?? 0)) {
      issues.push({
        code: 'UTILIZED_ABOVE_TOTAL',
        severity: 'ERROR',
        message: `Column ${field1214}: the losses offset this year (row 4) are more than the losses that can be offset (row 3)`,
        column,
      });
    }
    if (column === 'OTHER' && (total ?? 0) > 0 && !otherLossDetails) {
      issues.push({
        code: 'OTHER_LOSS_DETAILS_MISSING',
        severity: 'ERROR',
        message: 'Column 065: the form asks to specify what the other loss is',
        column,
      });
    }
  }

  // After the errors: a column with one is corrected before it is compared with form 1214
  for (const result of columns) {
    const { column, field1214, total } = result;
    const status = form1344ColumnStatus({ issues }, result);
    const on1214 = books.form1214Amounts[field1214];
    const carried = form1344CarriedToCompare(form, result);
    const differs = on1214 !== undefined && carried !== null && on1214 !== carried;
    if (status === 'UNCONFIRMED' && (differs || (total ?? 0) > 0)) {
      issues.push({
        code: 'OPENING_NOT_CONFIRMED',
        severity: 'WARNING',
        message:
          on1214 === undefined
            ? `Column ${field1214}: losses of earlier years (row 1) are not entered, so form 1214 is not filled from this column. Type them, or 0 when there are none`
            : `Column ${field1214}: form 1214 has ${on1214} set by hand in this field, but losses of earlier years (row 1) are not entered here, so the two forms cannot be compared. Type them, or 0 when there are none`,
        column,
      });
    } else if (status !== 'ERROR' && differs) {
      issues.push({
        code: 'FORM_1214_DIFFERS',
        severity: 'WARNING',
        message: `Column ${field1214}: form 1214 has ${on1214} set by hand in this field, while this form carries ${carried} to the next year (row 5). Correct one of them`,
        column,
      });
    }
  }

  const regularRateLoss =
    'all' in books.income ? null : positiveLossOrNull(-books.income.regularRate);
  if (regularRateLoss !== null) {
    issues.push({
      code: 'REGULAR_RATE_LOSS_NOT_PLACED',
      severity: 'WARNING',
      message: `The income taxed at the regular rate has a loss of ${regularRateLoss} shekels, which no column of the form is meant for: ask the accountant where it goes and type it there`,
      column: null,
    });
  }

  const openingTyped = columns.some(({ opening }) => opening.source === 'MANUAL');
  if (books.deferredTaxAssetCarriedIn && !openingTyped) {
    issues.push({
      code: 'OPENING_MISSING',
      severity: 'WARNING',
      message:
        'The books carry a deferred tax asset from earlier loss years, but no losses of earlier years are entered (row 1)',
      column: null,
    });
  }

  for (const { column, field1214, utilized, opening } of columns) {
    if (utilized.source === 'COMPUTED' && (utilized.amount ?? 0) > 0 && (opening.amount ?? 0) > 0) {
      issues.push({
        code: 'UTILIZATION_PROPOSED',
        severity: 'WARNING',
        message: `Column ${field1214}: the losses offset this year (row 4) are proposed from the year's income, so confirm them with the accountant`,
        column,
      });
    }
  }
  return issues;
}
