import { splitShekels } from '../../report-1322/helpers/form-1322.helper.js';
import {
  AMOUNT_FIELDS,
  amountCellId,
  CAPITAL_LOSS_FIELD,
  CARRIED_FIELDS,
  carriedCellId,
  COUNTRY_FIELDS,
  countryCellId,
  DIVIDEND_ROW,
  INCOME_ROWS,
  INTEREST_ROW,
  LOSS_FIELDS,
  OTHER_INCOME,
  OTHER_INCOME_DESCRIPTION_CELL,
  partsOfCellId,
  REFUND_AMOUNT,
  REFUND_DECLARED_CELL,
  TOTAL_INCOME,
  TOTAL_LOSS,
  TRADED_SECURITIES_ROW,
  UNKNOWN_COUNTRY,
  type Form1323Cells,
} from './form-1323-cells.helper.js';

/*
 * Form 1323 (נספח ד) of a company: its income from abroad and the foreign tax it paid on it. Pure;
 * what the books say is read by `report-1323-input.helper.ts`.
 *
 * Assumptions, until the accountant confirms them:
 * TODO(form 1323, Q10): field 426 is the dividends after the foreign tax withheld on them, as the
 * form says that the amount "in addition to the taxes paid abroad" joins code 155 of form 1214.
 * TODO(form 1323, Q11): field 423, interest, is before the foreign tax.
 * TODO(form 1323, Q12): the income is before the year's capital loss is offset against it and
 * before the securities' expenses, although note 2 says "after deductions and offsets".
 * TODO(form 1323, Q13): income from customers abroad for work done in Israel is not from abroad:
 * fields 420, 447 and the like, and the business turnover (494), stay empty until typed.
 * TODO(form 1323, Q14): dividends and interest are from abroad when the issuer is; sales are when
 * form 1322 reports them as of assets abroad.
 * TODO(form 1323, Q15): the capital loss from abroad (425) is of form 1322, and form 1344 has it in
 * its securities column too.
 * TODO(form 1323, Q17): the total income sums the rows the form says join form 1214. The dividend
 * of a foreign vocational company under section 75B1(f)(2), field 445, is not one of them.
 */

/** Exact shekels by country (alpha-2, or `UNKNOWN_COUNTRY`) */
export type ByCountry = ReadonlyMap<string, number>;

/** What the books say of a year's income from abroad, in shekels */
export type Form1323Books = {
  /** Gross, and the foreign tax withheld on it; Israeli tax is not in it */
  dividends: { gross: ByCountry; foreignTax: ByCountry };
  interest: { gross: ByCountry; foreignTax: number };
  /** The sales of forms 1322 of assets abroad: their fields 56 together, and their countries */
  sales: { total: number; turnover: ByCountry; foreignTax: number };
  /** The losses those forms carry forward */
  capitalLoss: number;
};

export type CountryAmount = {
  /** Alpha-2, or null when it is not known */
  country: string | null;
  cellId: string;
  amount: number;
  typed: boolean;
};

export type Form1323Amount = {
  /** The number printed beside the amount, or its name where the form prints none */
  field: string;
  /** Null when the form leaves it empty */
  amount: number | null;
  typed: boolean;
  /** What earlier years left, typed; null for none, and for a field they do not add to */
  carried: number | null;
  /** The parts by country, the largest first; empty for a field that is not split */
  countries: CountryAmount[];
};

export type Form1323 = {
  amounts: Form1323Amount[];
  otherIncomeDescription: string | null;
  /** Whether a refund of foreign tax was received; null until answered */
  refundDeclared: boolean | null;
};

/** The incomes the total of the form sums, besides those of its first part */
const OTHER_TOTALLED_FIELDS = [OTHER_INCOME, '443', '442', '436'];

const sumByCountry = (amounts: ByCountry) =>
  [...amounts.values()].reduce((total, amount) => total + amount, 0);

/**
 * Whole shekels by country that come to `total` exactly. A country whose income was reversed, and
 * so is negative, lowers the others: the form takes no negative amount.
 */
export function roundedByCountry(exact: ByCountry, total: number): Map<string, number> {
  const countries = [...exact].filter(([, amount]) => amount > 0);
  const sum = countries.reduce((all, [, amount]) => all + amount, 0);
  if (total <= 0) {
    return new Map();
  }
  if (countries.length === 0) {
    return new Map([[UNKNOWN_COUNTRY, total]]);
  }
  const parts = splitShekels(
    total,
    countries.map(([, amount]) => (amount * total) / sum),
  );
  return new Map(
    countries.flatMap(([country], index) =>
      parts[index]! > 0 ? [[country, parts[index]!] as const] : [],
    ),
  );
}

function lessByCountry(from: ByCountry, less: ByCountry): Map<string, number> {
  return new Map(
    [...from].map(([country, amount]) => [country, amount - (less.get(country) ?? 0)]),
  );
}

/**
 * What the books bring each field to, in whole shekels and before typed values. An income that was
 * reversed by more than was paid comes out negative here, and the form leaves the field empty.
 */
export function amountsOfBooks(books: Form1323Books): Map<string, number> {
  const whole = (amount: number) => Math.round(amount) || 0;
  const dividendTax = whole(sumByCountry(books.dividends.foreignTax));
  return new Map([
    [INTEREST_ROW.income, whole(sumByCountry(books.interest.gross))],
    [INTEREST_ROW.tax, whole(books.interest.foreignTax)],
    // both rounded first, so that the two fields come to the gross dividends
    [DIVIDEND_ROW.income, whole(sumByCountry(books.dividends.gross)) - dividendTax],
    [DIVIDEND_ROW.tax, dividendTax],
    [TRADED_SECURITIES_ROW.income, whole(books.sales.total)],
    [TRADED_SECURITIES_ROW.tax, whole(books.sales.foreignTax)],
    [CAPITAL_LOSS_FIELD, whole(books.capitalLoss)],
  ]);
}

export function buildForm1323(books: Form1323Books, cells: Form1323Cells): Form1323 {
  const booksAmounts = amountsOfBooks(books);
  const ofBooks = (field: string) => booksAmounts.get(field) ?? 0;
  /** The fields the books fill, before typed values */
  const booksByCountry = new Map<string, Map<string, number>>([
    [INTEREST_ROW.income, roundedByCountry(books.interest.gross, ofBooks(INTEREST_ROW.income))],
    [
      DIVIDEND_ROW.income,
      roundedByCountry(
        lessByCountry(books.dividends.gross, books.dividends.foreignTax),
        ofBooks(DIVIDEND_ROW.income),
      ),
    ],
    [
      TRADED_SECURITIES_ROW.income,
      roundedByCountry(books.sales.turnover, ofBooks(TRADED_SECURITIES_ROW.income)),
    ],
  ]);

  const typedCountries = Map.groupBy(
    cells
      .cellIds()
      .map(partsOfCellId)
      .filter(({ scope }) => scope === 'country'),
    ({ field }) => field,
  );
  const amounts = new Map<string, Form1323Amount>();
  const amountOf = (field: string) => amounts.get(field)?.amount ?? null;

  for (const field of COUNTRY_FIELDS) {
    const computed = booksByCountry.get(field) ?? new Map<string, number>();
    const ofField = new Set([
      ...computed.keys(),
      ...(typedCountries.get(field) ?? []).map(({ country }) => country),
    ]);
    const countries = [...ofField].flatMap((country): CountryAmount[] => {
      const cellId = countryCellId(field, country);
      const computedPart = computed.get(country) ?? null;
      if (booksByCountry.has(field)) {
        cells.noteComputed(cellId, computedPart);
      }
      const typed = cells.number(cellId);
      const amount = typed ?? computedPart;
      return amount == null
        ? []
        : [
            {
              country: country === UNKNOWN_COUNTRY ? null : country,
              cellId,
              amount,
              typed: typed != null,
            },
          ];
    });
    amounts.set(field, {
      field,
      amount:
        countries.length === 0 ? null : countries.reduce((total, { amount }) => total + amount, 0),
      typed: countries.some(({ typed }) => typed),
      carried: null,
      countries: countries.sort((a, b) => b.amount - a.amount || a.cellId.localeCompare(b.cellId)),
    });
  }

  /** Adds a field that is not split by country. `computed` is null for one only a person fills */
  const addAmount = (field: string, computed: number | null) => {
    const carried = CARRIED_FIELDS.includes(field) ? cells.number(carriedCellId(field)) : null;
    // a form leaves out what there is none of
    const ofYear = Math.max(0, Math.round(computed ?? 0));
    const whole = ofYear + (carried ?? 0) || null;
    const cellId = amountCellId(field);
    cells.noteComputed(cellId, whole);
    const typed = cells.number(cellId);
    amounts.set(field, {
      field,
      amount: typed ?? whole,
      typed: typed != null,
      carried,
      countries: [],
    });
  };
  const totals = new Set([TOTAL_INCOME, TOTAL_LOSS, '419']);
  for (const field of AMOUNT_FIELDS.filter(candidate => !totals.has(candidate))) {
    addAmount(field, booksAmounts.get(field) ?? null);
  }
  // the form's own formula: the foreign tax on the dividend (412), by the part of it that was
  // taxed in earlier years as a notional dividend (417 of 416)
  const paidDividend = amountOf('416') ?? 0;
  addAmount(
    '419',
    paidDividend > 0
      ? ((amountOf('412') ?? 0) * Math.min(amountOf('417') ?? 0, paidDividend)) / paidDividend
      : null,
  );
  const sumOf = (fields: readonly string[]) =>
    fields.reduce((total, field) => total + (amountOf(field) ?? 0), 0);
  addAmount(TOTAL_INCOME, sumOf([...INCOME_ROWS.map(row => row.income), ...OTHER_TOTALLED_FIELDS]));
  addAmount(TOTAL_LOSS, sumOf(LOSS_FIELDS));

  const refundDeclared = cells.boolean(REFUND_DECLARED_CELL);
  return {
    amounts: [...amounts.values()],
    otherIncomeDescription: cells.text(OTHER_INCOME_DESCRIPTION_CELL),
    refundDeclared,
  };
}

export const amountOfForm = (
  { amounts }: Pick<Form1323, 'amounts'>,
  field: string,
): number | null => amounts.find(candidate => candidate.field === field)?.amount ?? null;

/** Whether the form says anything but the answer about refunds */
export const hasContent = ({ amounts }: Pick<Form1323, 'amounts'>): boolean =>
  amounts.some(({ field, amount }) => field !== REFUND_AMOUNT && (amount ?? 0) > 0);
