import { describe, expect, it } from 'vitest';
import { Form1323Cells, cellKind, countryAbroad } from '../form-1323-cells.helper.js';
import {
  amountOfForm,
  buildForm1323,
  hasContent,
  roundedByCountry,
  type Form1323Books,
} from '../form-1323.helper.js';
import { booksOf, typedCells } from './fixtures.js';

/** Made-up books: dividends of two countries, interest, sales and a loss */
const books = booksOf({
  dividends: {
    gross: new Map([
      ['US', 1000.4],
      ['IE', 500.3],
    ]),
    foreignTax: new Map([['US', 150.2]]),
  },
  interest: { gross: new Map([['US', 300]]), foreignTax: 30 },
  sales: { total: 4001, turnover: new Map([['US', 3000.6], ['UNKNOWN', 1000.2]]), foreignTax: 12.4 },
  capitalLoss: 700,
});

const build = (from: Form1323Books = books, typed: Record<string, string> = {}) =>
  buildForm1323(from, new Form1323Cells(typedCells(typed)));
const amountsOf = (form: ReturnType<typeof build>, ...fields: string[]) =>
  fields.map(field => amountOfForm(form, field));
const rowOf = (form: ReturnType<typeof build>, field: string) =>
  form.amounts.find(amount => amount.field === field)!;

describe('cellKind', () => {
  it('knows the cells of the form', () => {
    expect(cellKind('amount:403')).toBe('AMOUNT');
    expect(cellKind('amount:totalIncome')).toBe('AMOUNT');
    expect(cellKind('country:426:US')).toBe('AMOUNT');
    expect(cellKind('country:426:UNKNOWN')).toBe('AMOUNT');
    expect(cellKind('carried:404')).toBe('AMOUNT');
    expect(cellKind('text:otherIncomeDescription')).toBe('TEXT');
    expect(cellKind('answer:refundDeclared')).toBe('BOOLEAN');
  });

  it.each([
    // an income by country is typed by country only, or the parts would not add up
    'amount:426',
    'country:403:US',
    'country:426:IL',
    'country:426:ZZ',
    'country:426:us',
    'country:426',
    'country:426:US:1',
    'carried:426',
    'carried:429',
    'amount:999',
    'amount:403:US',
    '',
  ])('has no cell "%s"', cellId => {
    expect(cellKind(cellId)).toBeNull();
  });
});

describe('countryAbroad', () => {
  it('takes a code that is no country abroad as unknown', () => {
    expect(['US', 'IL', 'XS', null].map(countryAbroad)).toEqual([
      'US',
      'UNKNOWN',
      'UNKNOWN',
      'UNKNOWN',
    ]);
  });
});

describe('roundedByCountry', () => {
  it('comes to the total exactly', () => {
    const parts = roundedByCountry(new Map([['US', 1.5], ['GB', 1.5], ['FR', 1.5]]), 5);
    expect([...parts.values()].reduce((sum, part) => sum + part, 0)).toBe(5);
  });

  it('lowers the other countries by one whose income was reversed', () => {
    expect(roundedByCountry(new Map([['US', 100], ['GB', -40]]), 60)).toEqual(new Map([['US', 60]]));
  });

  it('gives a total with no parts to no country, and nothing for no total', () => {
    expect(roundedByCountry(new Map(), 7)).toEqual(new Map([['UNKNOWN', 7]]));
    expect(roundedByCountry(new Map([['US', -5]]), -5)).toEqual(new Map());
  });
});

describe('buildForm1323', () => {
  it('states dividends after the foreign tax, and interest before it', () => {
    const form = build();
    // 1501 less 150: the two fields come to the gross dividends
    expect(amountsOf(form, '426', '404', '423', '403')).toEqual([1351, 150, 300, 30]);
    expect(rowOf(form, '426').countries).toMatchObject([
      { country: 'US', cellId: 'country:426:US', amount: 851, typed: false },
      { country: 'IE', amount: 500 },
    ]);
  });

  it('states the sales, their countries and the loss of forms 1322', () => {
    const form = build();
    expect(amountsOf(form, '439', '429', '425')).toEqual([4001, 12, 700]);
    expect(rowOf(form, '439').countries.map(({ country }) => country)).toEqual(['US', null]);
  });

  it('totals the income without the sales, and the losses', () => {
    expect(amountsOf(build(), 'totalIncome', 'totalLoss')).toEqual([1651, 700]);
    const typed = build(books, {
      'country:420:FR': '100',
      'amount:otherIncome': '10',
      'country:443:CY': '1',
      'country:442:CY': '2',
      'country:436:CY': '4',
      'country:437:CY': '1000',
      'country:438:FR': '1000',
      'amount:486': '5',
      'amount:480': '6',
      'amount:481': '7',
    });
    expect(amountsOf(typed, 'totalIncome', 'totalLoss')).toEqual([1651 + 117, 718]);
  });

  it('leaves the rows it does not know empty, and a form with nothing has no content', () => {
    const form = build(booksOf());
    expect(form.amounts.every(({ amount }) => amount == null)).toBe(true);
    expect(hasContent(form)).toBe(false);
    expect(hasContent(build())).toBe(true);
  });

  it('adds what earlier years left to the amount of the year', () => {
    const form = build(books, { 'carried:404': '20', 'carried:425': '300' });
    expect(rowOf(form, '404')).toMatchObject({ amount: 170, carried: 20, typed: false });
    expect(amountsOf(form, '425', 'totalLoss')).toEqual([1000, 1000]);
  });

  it('types over the part of one country, and moves an unknown part to a country', () => {
    const form = build(books, { 'country:439:UNKNOWN': '0', 'country:439:GB': '1000' });
    expect(rowOf(form, '439')).toMatchObject({ amount: 4001, typed: true });
    expect(rowOf(form, '439').countries).toMatchObject([
      { country: 'US', amount: 3001, typed: false },
      { country: 'GB', amount: 1000, typed: true },
      { country: null, amount: 0, typed: true },
    ]);
  });

  it('works out 419 by the formula of the form', () => {
    const dividend = { 'country:416:CY': '1000', 'country:417:CY': '400', 'amount:412': '150' };
    expect(amountsOf(build(books, dividend), '419')).toEqual([60]);
    expect(amountsOf(build(books, { ...dividend, 'country:417:CY': '5000' }), '419')).toEqual([150]);
    expect(amountsOf(build(books, { ...dividend, 'amount:419': '7' }), '419')).toEqual([7]);
    expect(amountsOf(build(books, { 'amount:412': '150' }), '419')).toEqual([null]);
  });

  it('takes a typed total, a description and the answer about refunds', () => {
    const form = build(books, {
      'amount:totalIncome': '9',
      'text:otherIncomeDescription': 'Made-up royalties',
      'answer:refundDeclared': 'false',
    });
    expect(amountsOf(form, 'totalIncome')).toEqual([9]);
    expect(form).toMatchObject({
      otherIncomeDescription: 'Made-up royalties',
      refundDeclared: false,
    });
  });
});
