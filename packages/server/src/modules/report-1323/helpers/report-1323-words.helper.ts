import {
  describeTypedChange,
  type ReplacedValue,
  type TypedCell,
} from '../../reports/helpers/typed-cells.helper.js';
import type { ForeignTaxCreditRow } from './foreign-tax-credit.helper.js';
import {
  OTHER_INCOME,
  OTHER_INCOME_TAX,
  PARTICIPATION_EXEMPTION,
  partsOfCellId,
  REFUND_AMOUNT,
  TOTAL_INCOME,
  TOTAL_LOSS,
  UNKNOWN_COUNTRY,
} from './form-1323-cells.helper.js';

/*
 * How the checks of form 1323 name a field and its values. The functions that return words start
 * with `describe`, by which the client's test finds them and asks for their Hebrew.
 */

/** A field of the form, by its number or by what it is */
export function describeField(field: string): string {
  switch (field) {
    case OTHER_INCOME:
      return 'Other income';
    case OTHER_INCOME_TAX:
      return 'Tax on other income';
    case TOTAL_INCOME:
      return 'Total income from abroad';
    case TOTAL_LOSS:
      return 'Total loss from abroad';
    case PARTICIPATION_EXEMPTION:
      return 'Participation exemption';
    case REFUND_AMOUNT:
      return 'Refund of foreign tax';
    default:
      return `Field ${field}`;
  }
}

export const describeUnknownCell = (cellId: string) => `Form 1323 has no cell "${cellId}"`;

/** Foreign tax on a field with no income beside it */
export const describeTaxAlone = (tax: string, income: string) =>
  `${describeField(tax)} has foreign tax, and ${describeField(income)} has no income`;

export const describeCountryCount = (field: string, count: number) =>
  `${describeField(field)}: ${count} countries`;

export const describeUnknownCountry = (field: string, amount: number) =>
  `${describeField(field)}: ${amount} with no country`;

/** Which income of the books the form states otherwise */
export const describeSalesDifference = (field: string, onForm: number, on1322: number) =>
  `${describeField(field)} is ${onForm}, and forms 1322 of assets abroad come to ${on1322}`;

/** What a person typed by country, against the income of the books */
export const describeBooksDifference = (field: string, onForm: number, inBooks: number) =>
  `${describeField(field)} is ${onForm}, and the books come to ${inBooks}`;

function describeKind(kind: ForeignTaxCreditRow['kind']): string {
  switch (kind) {
    case 'DIVIDEND':
      return 'Dividends';
    case 'INTEREST':
      return 'Interest';
  }
}

export const describeIncomeDifference = ({ kind, income, incomeCounted }: ForeignTaxCreditRow) =>
  `${describeKind(kind)}: the form is computed from ${income}, and the tax computation counts ${incomeCounted}`;

const describeTaxCounted = (kind: string, taxOnForm: number, taxCounted: number) =>
  `${kind}: the form has foreign tax of ${taxOnForm}, and the tax computation counts ${taxCounted}`;

const describeIsraeliTax = (kind: string, tax: number) =>
  `${kind}: the tax computation counts Israeli tax of ${tax} as foreign tax`;

const describeOtherTax = (kind: string, tax: number) =>
  `${kind}: ${tax} is booked on the withholding tax category with no such income, for example tax withheld on a redemption`;

const describeTypedTax = (kind: string, tax: number) =>
  `${kind}: ${tax} was typed on the form beyond the tax in the books, and the tax computation does not have it`;

/** What the tax of the form and the tax of the tax computation come to, and each cause apart */
export function taxDifferenceDetails(row: ForeignTaxCreditRow): string[] {
  const kind = describeKind(row.kind);
  return [
    describeTaxCounted(kind, row.taxOnForm, row.taxCounted),
    ...(row.israeliTax === 0 ? [] : [describeIsraeliTax(kind, row.israeliTax)]),
    ...(row.otherTax === 0 ? [] : [describeOtherTax(kind, row.otherTax)]),
    ...(row.typedTax === 0 ? [] : [describeTypedTax(kind, row.typedTax)]),
  ];
}

export const describeUnusedCredit = ({ kind, taxOnForm, credited, unused }: ForeignTaxCreditRow) =>
  `${describeKind(kind)}: ${unused} of ${taxOnForm} is not used, and ${credited} is credited`;

/** What was typed over: the whole amount, or a country's part of it */
function describePart(cellId: string): string {
  const { scope, country } = partsOfCellId(cellId);
  if (scope !== 'country') {
    return 'the amount';
  }
  return country === UNKNOWN_COUNTRY ? 'the amount with no country' : `the amount from ${country}`;
}

/** A typed value whose cell comes to something else than when it was typed */
export const describeChange = (change: {
  cellId: string;
  typed: TypedCell;
  now: ReplacedValue;
}): string =>
  describeTypedChange(
    describeField(partsOfCellId(change.cellId).field),
    describePart(change.cellId),
    change,
  );
