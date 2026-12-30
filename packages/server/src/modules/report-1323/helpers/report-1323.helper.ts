import type { Report1322Company } from '../../report-1322/helpers/report-1322.helper.js';
import {
  changeTypedCells,
  type CellChange,
  type TypedCell,
} from '../../reports/helpers/typed-cells.helper.js';
import {
  compareForeignTaxCredit,
  hasTypedTax,
  incomeDiffers,
  taxDiffers,
  type ForeignTaxCreditRow,
  type TaxComputation,
} from './foreign-tax-credit.helper.js';
import {
  CAPITAL_LOSS_FIELD,
  cellKind,
  DIVIDEND_ROW,
  Form1323Cells,
  INTEREST_ROW,
  OTHER_INCOME,
  REFUND_AMOUNT,
  TAXED_ROWS,
  TOTAL_LOSS,
  TRADED_SECURITIES_ROW,
} from './form-1323-cells.helper.js';
import {
  amountOfForm,
  amountsOfBooks,
  buildForm1323,
  hasContent,
  type Form1323,
} from './form-1323.helper.js';
import type { Report1323Input } from './report-1323-input.helper.js';
import {
  describeBooksDifference,
  describeChange,
  describeCountryCount,
  describeIncomeDifference,
  describeNegative,
  describeSalesDifference,
  describeTaxAlone,
  describeUnknownCell,
  describeUnknownCountry,
  describeUnusedCredit,
  taxDifferenceDetails,
  typedTaxDetails,
} from './report-1323-words.helper.js';

/** Form 1323 of a year, and what a person has to look at before it is filed */

/** The typed values of a year by cell id, each with what it was typed over */
export type Report1323Cells = Record<string, TypedCell>;

export type Report1323Check = {
  key: string;
  status: 'PASS' | 'FAIL' | 'INFO';
  message: string;
  details: string[];
};

export type Report1323Model = {
  version: 1;
  ownerId: string;
  year: number;
  company: Report1322Company;
  taxRate: number | null;
  form: Form1323;
  /** Whether there is anything from abroad to state; a company with nothing files no form 1323 */
  hasContent: boolean;
  /** Null when the tax computation of the year could not be read, or was not asked for */
  foreignTaxCredit: ForeignTaxCreditRow[] | null;
  /** The typed values whose cell now comes to something else than when they were typed */
  changedCells: { cellId: string; value: string }[];
  /** The typed values that nothing uses */
  unusedCells: string[];
  checks: Report1323Check[];
};

/** The tax computation of the year, or why there is none to compare with */
export type TaxComputationRead = TaxComputation | 'UNAVAILABLE' | 'NOT_READ';

/** The Tax Authority's file takes up to this many countries for an amount */
const MAX_COUNTRIES = 10;
const MAX_TYPED_CELLS = 1000;

/** The stored values with a change made to them; refuses a cell or a value the form doesn't have */
export function applyReport1323Change(
  stored: Report1323Cells,
  cells: readonly CellChange[],
  { books }: Pick<Report1323Input, 'books'>,
): Report1323Cells {
  return changeTypedCells({
    stored,
    cells,
    kindOf: cellKind,
    describeUnknownCell,
    limit: {
      count: MAX_TYPED_CELLS,
      message: `A year of form 1323 takes up to ${MAX_TYPED_CELLS} typed values`,
    },
    compute: values => {
      const typed = new Form1323Cells(values);
      buildForm1323(books, typed);
      return typed;
    },
  });
}

export function buildReport1323(params: {
  ownerId: string;
  year: number;
  company: Report1322Company;
  taxRate: number | null;
  cells: Report1323Cells;
  input: Report1323Input;
  taxComputation: TaxComputationRead;
}): Report1323Model {
  const { ownerId, year, company, taxRate, input, taxComputation } = params;
  const cells = new Form1323Cells(params.cells);
  const form = buildForm1323(input.books, cells);
  const foreignTaxCredit =
    typeof taxComputation === 'string'
      ? null
      : compareForeignTaxCredit(form, input, taxComputation);
  return {
    version: 1,
    ownerId,
    year,
    company,
    taxRate,
    form,
    hasContent: hasContent(form),
    foreignTaxCredit,
    changedCells: cells.changedCells().map(({ cellId, typed }) => ({ cellId, value: typed.value })),
    unusedCells: cells.unusedCellIds(),
    checks: checksOf({ input, form, cells, taxComputation, foreignTaxCredit }),
  };
}

/** The check every form has until the accountant answers; form 1214 warns for as long as it is there */
export const ACCOUNTANT_ANSWERS_CHECK = 'accountant-answers';

type Outcomes = { pass: { message: string }; fail: { message: string } };

/** A check that fails, or tells, when anything is listed */
const listCheck = (
  key: string,
  details: string[],
  outcomes: Outcomes,
  status: 'FAIL' | 'INFO' = 'FAIL',
): Report1323Check =>
  details.length === 0
    ? { key, status: 'PASS', message: outcomes.pass.message, details }
    : { key, status, message: outcomes.fail.message, details };

const outcomeCheck = (
  key: string,
  passes: boolean,
  outcomes: Outcomes,
  status: 'FAIL' | 'INFO' = 'FAIL',
): Report1323Check => ({
  key,
  status: passes ? 'PASS' : status,
  message: passes ? outcomes.pass.message : outcomes.fail.message,
  details: [],
});

function checksOf(params: {
  input: Report1323Input;
  form: Form1323;
  cells: Form1323Cells;
  taxComputation: TaxComputationRead;
  foreignTaxCredit: ForeignTaxCreditRow[] | null;
}): Report1323Check[] {
  const { input, form, cells, taxComputation, foreignTaxCredit } = params;
  const amountOf = (field: string) => amountOfForm(form, field) ?? 0;

  const salesOf1322 = Math.round(input.books.sales.total);
  const lossOf1322 = Math.round(input.books.capitalLoss);
  const sales = amountOf(TRADED_SECURITIES_ROW.income);
  const lossField = form.amounts.find(({ field }) => field === CAPITAL_LOSS_FIELD);
  const lossOfYear = (lossField?.amount ?? 0) - (lossField?.carried ?? 0);
  const differencesFrom1322 = [
    ...(sales === salesOf1322
      ? []
      : [describeSalesDifference(TRADED_SECURITIES_ROW.income, sales, salesOf1322)]),
    ...(lossOfYear === lossOf1322
      ? []
      : [describeSalesDifference(CAPITAL_LOSS_FIELD, lossOfYear, lossOf1322)]),
  ];

  const isTyped = (field: string) =>
    form.amounts.some(amount => amount.field === field && amount.typed);
  const ofBooks = amountsOfBooks(input.books);
  // typing by country can add to the income of the books, or lose some of it
  const differencesFromBooks = [DIVIDEND_ROW.income, INTEREST_ROW.income]
    .map(field => ({ field, onForm: amountOf(field), inBooks: ofBooks.get(field) ?? 0 }))
    .filter(({ field, onForm, inBooks }) => isTyped(field) && onForm !== inBooks)
    .map(({ field, onForm, inBooks }) => describeBooksDifference(field, onForm, inBooks));
  // the form takes no negative amount: unless one is typed, the field is left empty
  const negativeInBooks = [...ofBooks]
    .filter(([field, inBooks]) => inBooks < 0 && !isTyped(field))
    .map(([field, inBooks]) => describeNegative(field, inBooks));

  const unknownCountries = form.amounts.flatMap(({ field, countries }) =>
    countries
      .filter(({ country, amount }) => country == null && amount > 0)
      .map(({ amount }) => ({ field, amount })),
  );
  // the Tax Authority's file takes an unknown country for sales of traded securities only
  const listUnknown = (forSales: boolean) =>
    unknownCountries
      .filter(({ field }) => (field === TRADED_SECURITIES_ROW.income) === forSales)
      .map(({ field, amount }) => describeUnknownCountry(field, amount));
  const controlledDividend = form.amounts.find(({ field }) => field === '442')?.amount;

  return [
    {
      key: ACCOUNTANT_ANSWERS_CHECK,
      status: 'INFO',
      message:
        'These figures wait for the accountant to confirm how dividends, interest, losses and foreign tax are stated. Do not file them before that',
      details: [],
    },
    {
      key: 'typed-by-hand',
      status: 'INFO',
      message:
        "Only securities are read from the books. Type any other income from abroad, such as interest from a foreign bank or business abroad, and earlier years' unused credit and losses",
      details: [],
    },
    listCheck('income-read', input.incomeIssues, {
      pass: { message: "Nothing shows that the year's dividends and interest are incomplete" },
      fail: { message: 'The dividends and interest of the year may not be complete' },
    }),
    listCheck('forms-1322', input.failedChecks1322, {
      pass: {
        message: 'Forms 1322, which the sales and the capital loss come from, pass their checks',
      },
      fail: {
        message:
          'Fields 439, 429 and 425 come from forms 1322, and these checks of those forms fail',
      },
    }),
    listCheck('matches-1322', differencesFrom1322, {
      pass: {
        message: 'The sales (439) and the capital loss of the year (425) are those of forms 1322',
      },
      fail: { message: 'A typed value differs from forms 1322 of assets abroad' },
    }),
    listCheck(
      'matches-books',
      differencesFromBooks,
      {
        pass: { message: 'The dividends (426) and the interest (423) come to those of the books' },
        fail: {
          message:
            'The typed dividends or interest do not come to those of the books. That is right only if there was other income, such as interest from a foreign bank',
        },
      },
      'INFO',
    ),
    listCheck('negative-in-books', negativeInBooks, {
      pass: { message: 'No income or tax from abroad is below zero in the books' },
      fail: {
        message:
          'These amounts are below zero in the books, for example because income of an earlier year was reversed. The form takes no negative amount and leaves them out: ask the accountant how to state them, and type the amounts',
      },
    }),
    ...foreignTaxChecks(taxComputation, foreignTaxCredit),
    listCheck('sales-tax-converted', input.unconvertedTaxSales, {
      pass: { message: 'All the foreign tax withheld on sales could be converted to shekels' },
      fail: {
        message:
          'The foreign tax withheld on these sales has no exchange rate, so field 429 leaves it out. Bring in the rate, or type the field',
      },
    }),
    listCheck(
      'sales-tax-elsewhere',
      input.taxedSalesElsewhere,
      {
        pass: { message: 'No foreign tax was withheld on a sale that this form leaves out' },
        fail: {
          message:
            'Foreign tax was withheld on these sales, which are not on a form 1322 of assets abroad, so field 429 leaves it out',
        },
      },
      'INFO',
    ),
    listCheck('country-known', listUnknown(false), {
      pass: { message: 'The country of every income is known' },
      fail: {
        message:
          'The bank does not give the country of some income. Type the amounts by country, and 0 for the part with no country',
      },
    }),
    listCheck(
      'sales-country-known',
      listUnknown(true),
      {
        pass: { message: 'The country of every sale is known' },
        fail: {
          message:
            'The bank does not give the country of some sales. The Tax Authority accepts sales with no country',
        },
      },
      'INFO',
    ),
    listCheck(
      'country-count',
      form.amounts
        .map(({ field, countries }) => ({
          field,
          count: countries.filter(({ amount }) => amount > 0).length,
        }))
        .filter(({ count }) => count > MAX_COUNTRIES)
        .map(({ field, count }) => describeCountryCount(field, count)),
      {
        pass: { message: 'No income is from more than 10 countries' },
        fail: {
          message:
            'The Tax Authority takes up to 10 countries for an income. Join the smallest ones',
        },
      },
    ),
    listCheck(
      'tax-with-income',
      TAXED_ROWS.filter(({ income, tax }) => amountOf(tax) > 0 && amountOf(income) === 0).map(
        ({ income, tax }) => describeTaxAlone(tax, income),
      ),
      {
        pass: { message: 'All the foreign tax is beside the income it was paid on' },
        fail: { message: 'Some foreign tax has no income beside it' },
      },
    ),
    outcomeCheck('other-income', amountOf(OTHER_INCOME) === 0 || !!form.otherIncomeDescription, {
      pass: { message: 'Other income, if there is any, is described' },
      fail: { message: 'Other income is stated and not described. The form asks what it is' },
    }),
    outcomeCheck('controlled-dividend', amountOf('416') === 0 || controlledDividend != null, {
      pass: { message: 'The net dividend of a controlled foreign company is stated where needed' },
      fail: {
        message:
          'A dividend from a controlled foreign company (416) is stated without its net amount (442). Type it, or 0 when nothing of it is taxed',
      },
    }),
    refundCheck(form),
    outcomeCheck(
      'loss-on-1344',
      amountOf(TOTAL_LOSS) === 0,
      {
        pass: { message: 'There is no loss from abroad to carry forward' },
        fail: {
          message:
            'The loss from abroad goes to code 299 of form 1214. The securities losses of form 1344 (code 225) can include the same loss: the accountant has to say whether it is stated in both',
        },
      },
      'INFO',
    ),
    listCheck(
      'changed-values',
      cells.changedCells().map(change => describeChange(change)),
      {
        pass: { message: 'No typed value covers a figure that has changed since it was typed' },
        fail: {
          message:
            'The figures under these typed values have changed since they were typed. The typed values are still used. Keep them only if they are still right, or go back to the computed ones',
        },
      },
    ),
    listCheck('unused-values', cells.unusedCellIds(), {
      pass: { message: 'Every typed value is used' },
      fail: { message: 'Some typed values belong to no cell of the form, so they are not used' },
    }),
  ];
}

function refundCheck(form: Form1323): Report1323Check {
  const pass = { message: 'The declaration about refunds of foreign tax is complete' };
  if (hasContent(form) && form.refundDeclared == null) {
    return outcomeCheck('refund-declaration', false, {
      pass,
      fail: {
        message:
          'The declaration does not say whether the company received a refund of foreign tax. Answer it',
      },
    });
  }
  return outcomeCheck(
    'refund-declaration',
    form.refundDeclared !== true || (amountOfForm(form, REFUND_AMOUNT) ?? 0) > 0,
    {
      pass,
      fail: { message: 'A refund of foreign tax is declared without its amount' },
    },
  );
}

/** The form against the tax computation of the year, so that the two never differ silently */
function foreignTaxChecks(
  taxComputation: TaxComputationRead,
  rows: ForeignTaxCreditRow[] | null,
): Report1323Check[] {
  if (taxComputation === 'NOT_READ') {
    return [];
  }
  if (taxComputation === 'UNAVAILABLE' || !rows) {
    return [
      {
        key: 'foreign-tax-credit',
        status: 'FAIL',
        message:
          'The tax computation of the year could not be read, so nothing shows that its foreign tax credit agrees with this form',
        details: [],
      },
    ];
  }
  return [
    listCheck('foreign-tax-credit', rows.filter(taxDiffers).flatMap(taxDifferenceDetails), {
      pass: { message: 'The foreign tax of the books is the one the tax computation credits from' },
      fail: {
        message:
          'The foreign tax of the books is not the one the tax computation credits from, so the tax of the year may be wrong',
      },
    }),
    listCheck(
      'typed-foreign-tax',
      rows.filter(hasTypedTax).flatMap(typedTaxDetails),
      {
        pass: { message: 'No foreign tax was typed that the tax computation does not have' },
        fail: {
          message:
            'The tax computation credits only foreign tax in the books, so it does not have what was typed here. Decide with the accountant how it is credited',
        },
      },
      'INFO',
    ),
    listCheck(
      'foreign-income-counted',
      rows.filter(incomeDiffers).map(row => describeIncomeDifference(row)),
      {
        pass: { message: 'The dividends and interest are those the tax computation counts' },
        fail: {
          message:
            'The tax computation counts other dividends or interest. It counts only income on sort codes taxed at the regular rate',
        },
      },
    ),
    listCheck(
      'unused-credit',
      rows.filter(row => row.unused > 1).map(row => describeUnusedCredit(row)),
      {
        pass: { message: 'All the foreign tax on dividends and interest is credited this year' },
        fail: {
          message:
            'Some foreign tax is more than the Israeli tax on the income. The unused credit can be carried to the next five years: note it for the form of the next year',
        },
      },
      'INFO',
    ),
    outcomeCheck(
      'capital-loss-offset',
      Math.round(taxComputation.capitalLossOffset) === 0,
      {
        pass: { message: 'No capital loss was offset against dividends or interest' },
        fail: {
          message: `The tax computation offsets a capital loss of ${Math.round(taxComputation.capitalLossOffset)} against dividends and interest. This form states them before the offset: the accountant has to say whether it should be after`,
        },
      },
      'INFO',
    ),
  ];
}
