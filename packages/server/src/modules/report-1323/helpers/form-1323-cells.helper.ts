import { COUNTRY_CODE_TO_ALPHA2 } from '../../../shared/helpers/country-codes.js';
import {
  TypedCells,
  type CellKind,
  type TypedCell,
} from '../../reports/helpers/typed-cells.helper.js';

/*
 * The amounts of form 1323 and the ids of the cells a person may type over:
 * - `amount:<field>`: an amount, by the number printed beside it, or by a name where it has none;
 * - `country:<field>:<country>`: the part of an income that came from one country. The incomes the
 *   form asks a country for are typed by country, and the form's amount is their sum: the Tax
 *   Authority's file takes both, and they must agree;
 * - `carried:<field>`: what earlier years left, which joins this year's in the same cell: unused
 *   credit for foreign tax (note 4 of the form), or the capital loss from abroad;
 * - `text:otherIncomeDescription` and `answer:refundDeclared`.
 */

/** The rows of the form's first part: income at each tax rate, and the foreign tax on it */
export const INCOME_ROWS = [
  { income: '420', tax: '401' },
  { income: '423', tax: '403' },
  { income: '426', tax: '404' },
  { income: '427', tax: '405' },
  { income: '430', tax: '406' },
  { income: '431', tax: '407' },
  { income: '424', tax: '409' },
  { income: '432', tax: '410' },
  { income: '433', tax: '411' },
  { income: '461', tax: '462' },
  { income: '447', tax: '449' },
  { income: '450', tax: '452' },
  { income: '454', tax: '456' },
  { income: '458', tax: '460' },
] as const;

export const INTEREST_ROW = { income: '423', tax: '403' } as const;
export const DIVIDEND_ROW = { income: '426', tax: '404' } as const;
export const TRADED_SECURITIES_ROW = { income: '439', tax: '429' } as const;
const OTHER_ASSETS_ROW = { income: '438', tax: '428' } as const;
const FOREIGN_VOCATION_ROW = { income: '436', tax: '435' } as const;

export const OTHER_INCOME = 'otherIncome';
export const OTHER_INCOME_TAX = 'otherIncomeTax';
export const TOTAL_INCOME = 'totalIncome';
export const TOTAL_LOSS = 'totalLoss';
export const PARTICIPATION_EXEMPTION = 'participationExemption';
export const REFUND_AMOUNT = 'refundAmount';

/** The rows that have both an income and the foreign tax on it */
export const TAXED_ROWS: readonly { income: string; tax: string }[] = [
  ...INCOME_ROWS,
  { income: OTHER_INCOME, tax: OTHER_INCOME_TAX },
  OTHER_ASSETS_ROW,
  TRADED_SECURITIES_ROW,
  FOREIGN_VOCATION_ROW,
];

/** The fields the form, or the file, asks for by country */
export const COUNTRY_FIELDS: readonly string[] = [
  ...INCOME_ROWS.map(row => row.income),
  OTHER_ASSETS_ROW.income,
  TRADED_SECURITIES_ROW.income,
  '443',
  '416',
  '417',
  '442',
  FOREIGN_VOCATION_ROW.income,
  '437',
  '445',
];

/** The fields earlier years can add to */
export const CAPITAL_LOSS_FIELD = '425';
export const CARRIED_FIELDS: readonly string[] = [
  ...INCOME_ROWS.map(row => row.tax),
  OTHER_INCOME_TAX,
  CAPITAL_LOSS_FIELD,
];

/** The losses carried to the next year, which the total of the losses sums */
export const LOSS_FIELDS: readonly string[] = ['486', '480', '481', CAPITAL_LOSS_FIELD];

/** The fields with one amount, not split by country */
export const AMOUNT_FIELDS: readonly string[] = [
  ...TAXED_ROWS.map(row => row.tax),
  OTHER_INCOME,
  '415',
  '412',
  '418',
  '419',
  '440',
  '446',
  ...LOSS_FIELDS,
  '494',
  TOTAL_INCOME,
  TOTAL_LOSS,
  PARTICIPATION_EXEMPTION,
  REFUND_AMOUNT,
];

/** Income whose country is not known */
export const UNKNOWN_COUNTRY = 'UNKNOWN';

export const OTHER_INCOME_DESCRIPTION_CELL = 'text:otherIncomeDescription';
export const REFUND_DECLARED_CELL = 'answer:refundDeclared';

export const amountCellId = (field: string) => `amount:${field}`;
export const countryCellId = (field: string, country: string) => `country:${field}:${country}`;
export const carriedCellId = (field: string) => `carried:${field}`;

/** What a cell id names: the kind of cell, its field, and its country where it has one */
export function partsOfCellId(cellId: string): { scope: string; field: string; country: string } {
  const [scope = '', field = '', country = '', ...rest] = cellId.split(':');
  return rest.length > 0 ? { scope: '', field: '', country: '' } : { scope, field, country };
}

const COUNTRIES_ABROAD: ReadonlySet<string> = new Set(
  Object.values(COUNTRY_CODE_TO_ALPHA2).filter(country => country !== 'IL'),
);

/** A country income can come from (alpha-2), or `UNKNOWN_COUNTRY` for a code that names none */
export const countryAbroad = (country: string | null): string =>
  country != null && COUNTRIES_ABROAD.has(country) ? country : UNKNOWN_COUNTRY;

const isCountry = (country: string) => country === UNKNOWN_COUNTRY || COUNTRIES_ABROAD.has(country);

/** The kind of a cell by its id; null when the form has no such cell */
export function cellKind(cellId: string): CellKind | null {
  if (cellId === OTHER_INCOME_DESCRIPTION_CELL) {
    return 'TEXT';
  }
  if (cellId === REFUND_DECLARED_CELL) {
    return 'BOOLEAN';
  }
  const { scope, field, country } = partsOfCellId(cellId);
  const exists =
    (scope === 'amount' && country === '' && AMOUNT_FIELDS.includes(field)) ||
    (scope === 'carried' && country === '' && CARRIED_FIELDS.includes(field)) ||
    (scope === 'country' && isCountry(country) && COUNTRY_FIELDS.includes(field));
  return exists ? 'AMOUNT' : null;
}

/** The typed values of a year's form 1323 */
export class Form1323Cells extends TypedCells {
  constructor(values: Readonly<Record<string, TypedCell>> = {}) {
    super(cellKind, values);
  }
}
