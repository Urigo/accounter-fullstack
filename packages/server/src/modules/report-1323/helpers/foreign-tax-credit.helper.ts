import type { SecuritiesIncomeKind } from '../../reports/helpers/securities-semi-annual-report.helper.js';
import type { calculateTaxAmounts } from '../../reports/helpers/tax.helper.js';
import { DIVIDEND_ROW, INTEREST_ROW } from './form-1323-cells.helper.js';
import type { ByCountry, Form1323 } from './form-1323.helper.js';
import type { Report1323Input } from './report-1323-input.helper.js';

/*
 * How the foreign tax of form 1323 meets the foreign tax credit of the tax computation
 * (`calculateTaxAmounts`). Both count the foreign tax withheld on dividends and interest, by the
 * bank's executions, and not the Israeli tax. Two things still set them apart. The computation also
 * counts records booked by hand on the withholding tax category. And it keeps a year whose ledger is
 * locked as it was reported, with all that is booked on that category credited as foreign tax:
 * Israeli tax and tax on redemptions included. Every difference is shown, with its cause.
 */

/** The part of the year's tax computation the form is compared with */
export type TaxComputation = Pick<
  Awaited<ReturnType<typeof calculateTaxAmounts>>,
  | 'securitiesIncomeForeignTax'
  | 'creditsAllWithheldTax'
  | 'foreignTaxCreditByTaxCategory'
  | 'capitalLossOffset'
>;

/** One kind of income, in whole shekels */
export type ForeignTaxCreditRow = {
  kind: SecuritiesIncomeKind;
  /** The gross income the form is computed from */
  income: number;
  /** The gross income the tax computation counts */
  incomeCounted: number;
  /** The tax the form states: field 404 or 403 */
  taxOnForm: number;
  /** The tax the tax computation takes as foreign */
  taxCounted: number;
  /** Israeli tax withheld on the same income, as far as the computation of a locked year counts it */
  israeliTax: number;
  /** Any other tax the computation counts: booked by hand, or of a redemption in a locked year */
  otherTax: number;
  /** The foreign tax of the year in the books, which the tax computation should count */
  taxInBooks: number;
  /** Unused credit of earlier years that a person typed on the form */
  carriedTax: number;
  /** Any other tax a person typed on the form beyond that of the books; negative for less */
  typedTax: number;
  /** The credit the tax computation gives */
  credited: number;
  /** The foreign tax of the books that is not credited this year */
  unused: number;
};

const whole = (amount: number) => Math.round(amount) || 0;
const sumOf = (amounts: ByCountry) =>
  [...amounts.values()].reduce((total, amount) => total + amount, 0);

export function compareForeignTaxCredit(
  form: Pick<Form1323, 'amounts'>,
  { books, israeliTax }: Pick<Report1323Input, 'books' | 'israeliTax'>,
  computation: TaxComputation,
): ForeignTaxCreditRow[] {
  const kinds = [
    {
      kind: 'DIVIDEND',
      field: DIVIDEND_ROW.tax,
      gross: sumOf(books.dividends.gross),
      foreignTax: sumOf(books.dividends.foreignTax),
    },
    {
      kind: 'INTEREST',
      field: INTEREST_ROW.tax,
      gross: sumOf(books.interest.gross),
      foreignTax: books.interest.foreignTax,
    },
  ] as const;
  return kinds.map(({ kind, field, gross, foreignTax }) => {
    const counted = computation.securitiesIncomeForeignTax.find(income => income.kind === kind);
    const credited = whole(
      computation.foreignTaxCreditByTaxCategory.find(
        credit => credit.taxCategoryId === counted?.withholdingTaxCategoryId,
      )?.amount ?? 0,
    );
    const onForm = form.amounts.find(amount => amount.field === field);
    const taxOnForm = onForm?.amount ?? 0;
    const taxInBooks = Math.max(0, whole(foreignTax));
    // a typed amount replaces the whole field, earlier years' credit included
    const carriedTax = onForm?.typed ? 0 : (onForm?.carried ?? 0);
    const taxCounted = counted?.foreignTax ?? 0;
    // only what the computation counts beyond the foreign tax can be Israeli tax it took as foreign
    const beyondForeignTax = taxCounted - foreignTax;
    const israeliTaxCounted = computation.creditsAllWithheldTax
      ? Math.max(0, Math.min(israeliTax[kind], beyondForeignTax))
      : 0;
    return {
      kind,
      income: whole(gross),
      incomeCounted: whole(counted?.income ?? 0),
      taxOnForm,
      taxCounted: whole(taxCounted),
      israeliTax: whole(israeliTaxCounted),
      otherTax: whole(beyondForeignTax - israeliTaxCounted),
      taxInBooks,
      carriedTax,
      typedTax: taxOnForm - taxInBooks - carriedTax,
      credited,
      unused: Math.max(0, taxInBooks - credited),
    };
  });
}

/**
 * Whether the tax computation counts other foreign tax than the books hold: a shekel apart is of
 * rounding. What a person typed on the form is no part of it: the computation cannot have it.
 */
export const taxDiffers = ({ taxInBooks, taxCounted }: ForeignTaxCreditRow) =>
  Math.abs(taxInBooks - taxCounted) > 1;

/** Whether a person typed tax that the tax computation does not have */
export const hasTypedTax = ({ carriedTax, typedTax }: ForeignTaxCreditRow) =>
  carriedTax !== 0 || typedTax !== 0;

export const incomeDiffers = ({ income, incomeCounted }: ForeignTaxCreditRow) =>
  Math.abs(income - incomeCounted) > 1;
