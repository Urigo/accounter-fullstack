import { describe, expect, it } from 'vitest';
import {
  getLayout,
  supportedTaxYears,
  validate1214,
} from '@accounter/opcn1214-generator';
import { COUNTRY_CODE_TO_ALPHA2 } from '../../../../shared/helpers/country-codes.js';
import { booksOf, typedCells } from '../../../report-1323/helpers/__tests__/fixtures.js';
import {
  AMOUNT_FIELDS,
  COUNTRY_FIELDS,
  Form1323Cells,
} from '../../../report-1323/helpers/form-1323-cells.helper.js';
import { buildForm1323, type Form1323Books } from '../../../report-1323/helpers/form-1323.helper.js';
import { FILE_COUNTRY_CODES, fileCountryCode } from '../report-1214-country-codes.helper.js';
import { foreignAppendixOf } from '../report-1214-foreign-appendix.helper.js';

const YEAR = 2025;
const NO_REFUND = { 'answer:refundDeclared': 'false' };

/** The appendix of a form with these typed values, on made-up books */
function appendixOf(
  typed: Record<string, string>,
  { books = {}, isFinal = true }: { books?: Partial<Form1323Books>; isFinal?: boolean } = {},
) {
  const form = buildForm1323(booksOf(books), new Form1323Cells(typedCells(typed)));
  const { appendix, issues } = foreignAppendixOf(YEAR, { isFinal, form });
  return { appendix, issues, rules: issues.map(({ ruleId }) => ruleId.split('.').at(-1)) };
}

/** A report with nothing but what the generator insists on, and this appendix */
const reportWith = (foreignAppendix: ReturnType<typeof appendixOf>['appendix']) => ({
  taxYear: YEAR as 2025,
  company: {
    fileNumber: '514000009',
    registeredName: 'חברה לדוגמה בע"מ',
    mailingAddress: 'רחוב הרצל 1, תל אביב',
    businessAddress: 'רחוב הרצל 1, תל אביב',
    phone: { prefix: '03' as const, number: '1234567' },
  },
  foreignAppendix,
});

describe('the countries of the file', () => {
  it.each(supportedTaxYears())('has every country of ours in the list of %i', year => {
    const { countries } = getLayout(year);
    const missing = Object.values(COUNTRY_CODE_TO_ALPHA2).filter(
      country => !countries.has(FILE_COUNTRY_CODES[country]),
    );
    expect(missing).toEqual([]);
  });

  it('are the ISO numeric codes of the same countries, each used once', () => {
    for (const [country, code] of Object.entries(FILE_COUNTRY_CODES)) {
      // a locale with a numeric region is turned into the one with the letters
      expect([code, new Intl.Locale(`und-${code}`).region]).toEqual([code, country]);
    }
    expect(new Set(Object.values(FILE_COUNTRY_CODES)).size).toBe(
      Object.keys(FILE_COUNTRY_CODES).length,
    );
  });

  it('call a country that is not known -88', () => {
    expect([fileCountryCode('US'), fileCountryCode(null), fileCountryCode('ZZ')]).toEqual([
      '840',
      '-88',
      '-88',
    ]);
  });
});

describe('foreignAppendixOf', () => {
  it.each(supportedTaxYears())('has a code of record 2000 for every field, in %i', year => {
    const { codes } = getLayout(year).records['2000'];
    const codesWhere = (perCountry: boolean) =>
      codes.filter(code => !!code.perCountryBreakdown === perCountry).map(({ code }) => code);
    const numbered = (fields: readonly string[]) => fields.filter(field => /^\d+$/.test(field));
    expect([...COUNTRY_FIELDS].sort()).toEqual(codesWhere(true).sort());
    expect(numbered(AMOUNT_FIELDS).sort()).toEqual(codesWhere(false).sort());
  });

  it('states the amounts, the totals and the incomes by country', () => {
    const { appendix, issues } = appendixOf(
      {
        'answer:refundDeclared': 'true',
        'amount:refundAmount': '15',
        'amount:otherIncome': '60',
        'amount:otherIncomeTax': '6',
        'text:otherIncomeDescription': ' הכנסה לדוגמה ',
        'amount:participationExemption': '9',
        'country:420:FR': '30',
        // typed as none: not in the file
        'country:420:DE': '0',
      },
      {
        books: {
          dividends: { gross: new Map([['US', 100]]), foreignTax: new Map([['US', 25]]) },
          sales: { total: 500, turnover: new Map([['UNKNOWN', 500]]), foreignTax: 0 },
          capitalLoss: 40,
        },
      },
    );
    expect(issues).toEqual([]);
    expect(appendix).toEqual({
      otherTaxableIncomeDescription: 'הכנסה לדוגמה',
      otherTaxableIncome: 60,
      foreignTaxPaidOnOtherIncome: 6,
      totalForeignTaxableIncome: 165,
      totalForeignLoss: 40,
      participationExemptionHoldingCompany: 9,
      taxRefundDeclaration: true,
      taxRefundDeclarationAmount: 15,
      amounts: { '404': 25, '420': 30, '425': 40, '426': 75, '439': 500 },
      countryBreakdown: {
        '420': { countries: [{ country: '250', income: 30 }] },
        '426': { countries: [{ country: '840', income: 75 }] },
        '439': { countries: [{ country: '-88', income: 500 }] },
      },
    });
    const foreignErrors = validate1214(reportWith(appendix)).errors.filter(({ path }) =>
      path?.startsWith('foreignAppendix'),
    );
    expect(foreignErrors).toEqual([]);
  });

  it('is none for a form that says nothing, and for no form', () => {
    const nothing = { appendix: undefined, issues: [] };
    expect(foreignAppendixOf(YEAR, null)).toEqual(nothing);
    expect(appendixOf({}, { isFinal: false })).toMatchObject(nothing);
    expect(appendixOf(NO_REFUND, { isFinal: false })).toMatchObject(nothing);
  });

  it('is there for a refund alone', () => {
    const { appendix } = appendixOf({
      'answer:refundDeclared': 'true',
      'amount:refundAmount': '15',
    });
    expect(appendix).toMatchObject({ taxRefundDeclarationAmount: 15, amounts: {} });
    expect(appendix).not.toHaveProperty('countryBreakdown');
  });

  it('warns of a form that is not final', () => {
    const { appendix, issues, rules } = appendixOf(
      { ...NO_REFUND, 'country:420:FR': '30' },
      { isFinal: false },
    );
    expect(appendix).toBeDefined();
    expect(rules).toEqual(['notFinal']);
    expect(issues[0]!.severity).toBe('warning');
  });

  const elevenCountries = Object.fromEntries(
    ['FR', 'DE', 'US', 'GB', 'IT', 'ES', 'NL', 'BE', 'CH', 'AT', 'SE'].map(country => [
      `country:420:${country}`,
      '10',
    ]),
  );
  it.each([
    ['the refund question is not answered', { 'country:420:FR': '30' }, 'refundUnanswered'],
    ['a country is not known', { ...NO_REFUND, 'country:420:UNKNOWN': '30' }, 'countryUnknown'],
    ['there are too many countries', { ...NO_REFUND, ...elevenCountries }, 'tooManyCountries'],
    ['a refund has no amount', { 'answer:refundDeclared': 'true' }, 'incomplete'],
    ['other income is not described', { ...NO_REFUND, 'amount:otherIncome': '5' }, 'incomplete'],
    [
      'the description is too long',
      { ...NO_REFUND, 'amount:otherIncome': '5', 'text:otherIncomeDescription': 'א'.repeat(51) },
      'incomplete',
    ],
  ])('is left out with a warning of its own when %s', (_, typed, rule) => {
    const { appendix, issues, rules } = appendixOf(typed);
    expect(appendix).toBeUndefined();
    expect(rules).toEqual([rule]);
    expect(issues[0]).toMatchObject({ severity: 'warning', path: 'foreignAppendix' });
    expect(issues[0]!.message).toContain(
      'Form 1323 of 2025 is missing from the file of form 1214, as ',
    );
  });

  it.each([-1, 0.5, 1_000_000_000_000])('is left out when an amount is %d', amount => {
    const form = buildForm1323(booksOf(), new Form1323Cells(typedCells(NO_REFUND)));
    const amounts = form.amounts.map(one =>
      one.field === '494' ? { ...one, amount } : one.field === '404' ? { ...one, amount: 1 } : one,
    );
    const { appendix, issues } = foreignAppendixOf(YEAR, {
      isFinal: true,
      form: { ...form, amounts },
    });
    expect(appendix).toBeUndefined();
    expect(issues).toMatchObject([{ ruleId: 'accounter.foreignAppendix.incomplete' }]);
    expect(issues[0]!.message).toContain('the amount of field 494 is negative');
  });

  it('names every problem at once', () => {
    const { rules } = appendixOf({ ...elevenCountries, 'country:423:UNKNOWN': '1' });
    expect(rules.sort()).toEqual(['countryUnknown', 'refundUnanswered', 'tooManyCountries']);
  });
});
