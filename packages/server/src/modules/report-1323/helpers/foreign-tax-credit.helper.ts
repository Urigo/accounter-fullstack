import type { SecuritiesIncomeKind } from '../../reports/helpers/securities-semi-annual-report.helper.js';
import type { calculateTaxAmounts } from '../../reports/helpers/tax.helper.js';
import { DIVIDEND_ROW, INTEREST_ROW } from './form-1323-cells.helper.js';
import { amountOfForm, type ByCountry, type Form1323 } from './form-1323.helper.js';
import type { Report1323Input } from './report-1323-input.helper.js';

/*
 * How the foreign tax of form 1323 meets the foreign tax credit of the tax computation
 * (`calculateTaxAmounts`). The two read the books in different ways: the form splits the tax
 * withheld on each payment into foreign and Israeli, and the computation takes all that is booked
 * on the withholding tax category as foreign. The computation is not changed here; every
 * difference is shown, with its cause.
 */

/** The part of the year's tax computation the form is compared with */
export type TaxComputation = Pick<
  Awaited<ReturnType<typeof calculateTaxAmounts>>,
  'securitiesIncomeForeignTax' | 'foreignTaxCreditByTaxCategory' | 'capitalLossOffset'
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
  /** Israeli tax withheld on the same income, as far as the tax computation takes it as foreign */
  israeliTax: number;
  /** Tax on the same tax category that is of no dividend or interest: of a redemption, say */
  otherTax: number;
  /** What a person typed on the form beyond the foreign tax of the books, earlier years' included */
  typedTax: number;
  /** The credit the tax computation gives */
  credited: number;
  /** The tax of the form that is not credited this year */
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
    const taxOnForm = amountOfForm(form, field) ?? 0;
    const taxCounted = counted?.foreignTax ?? 0;
    // only what the computation counts beyond the foreign tax can be Israeli tax it took as foreign
    const beyondForeignTax = taxCounted - foreignTax;
    const israeliTaxCounted = Math.max(0, Math.min(israeliTax[kind], beyondForeignTax));
    return {
      kind,
      income: whole(gross),
      incomeCounted: whole(counted?.income ?? 0),
      taxOnForm,
      taxCounted: whole(taxCounted),
      israeliTax: whole(israeliTaxCounted),
      otherTax: whole(beyondForeignTax - israeliTaxCounted),
      typedTax: taxOnForm - Math.max(0, whole(foreignTax)),
      credited,
      unused: Math.max(0, taxOnForm - credited),
    };
  });
}

/** Whether the form and the tax computation count other tax: a shekel apart is of rounding */
export const taxDiffers = ({ taxOnForm, taxCounted }: ForeignTaxCreditRow) =>
  Math.abs(taxOnForm - taxCounted) > 1;

export const incomeDiffers = ({ income, incomeCounted }: ForeignTaxCreditRow) =>
  Math.abs(income - incomeCounted) > 1;
