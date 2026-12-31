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
import type { Report1214SecuritiesFormsSource } from '../report-1214-securities-forms.helper.js';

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

const foreignErrorsOf = (appendix: ReturnType<typeof appendixOf>['appendix']) =>
  validate1214(reportWith(appendix)).errors.filter(({ path }) =>
    path?.startsWith('foreignAppendix'),
  );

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
    expect(foreignErrorsOf(appendix)).toEqual([]);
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
  it.each<[string, Record<string, string>, string]>([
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
    ...['Café', 'הכנסה 😀', 'שורה\nשורה'].map(
      text =>
        [
          `the description is ${JSON.stringify(text)}`,
          { ...NO_REFUND, 'amount:otherIncome': '5', 'text:otherIncomeDescription': text },
          'incomplete',
        ] satisfies [string, Record<string, string>, string],
    ),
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

  it('takes a description whose quotes and dashes the file writes in its own way', () => {
    const { appendix, issues } = appendixOf({
      ...NO_REFUND,
      'amount:otherIncome': '5',
      'text:otherIncomeDescription': '“תמלוגים” – חו״ל',
    });
    expect(issues).toEqual([]);
    expect(appendix!.otherTaxableIncomeDescription).toBe('"תמלוגים" - חו״ל');
    const errors = validate1214(reportWith(appendix)).errors.map(({ ruleId }) => ruleId);
    expect(errors).not.toContain('field.charset');
  });

  it('says how to fix a form that is not final, and not to change one that is', () => {
    const messageOf = (isFinal: boolean) =>
      appendixOf({ 'country:420:FR': '30' }, { isFinal }).issues[0]!.message;
    expect(messageOf(false)).toContain('Answer the question on form 1323');
    expect(messageOf(true)).toContain('final and can no longer be changed');
    expect(messageOf(true)).not.toContain('Answer');
  });

  it('keeps a typed 0 in field 442, the one the file takes a 0 for', () => {
    const { appendix, issues } = appendixOf({
      ...NO_REFUND,
      'country:420:FR': '30',
      'country:442:FR': '0',
      'country:443:FR': '0',
    });
    expect(issues).toEqual([]);
    expect(appendix!.amounts).toEqual({ '420': 30, '442': 0 });
    expect(Object.keys(appendix!.countryBreakdown!)).toEqual(['420']);
    expect(foreignErrorsOf(appendix)).toEqual([]);
  });

  describe('beside the forms 1322 of the file', () => {
    const sales = { total: 500, turnover: new Map([['US', 500]]), foreignTax: 0 };
    const rulesBeside = (salesAbroad: number, typed: Record<string, string> = {}) => {
      const cells = new Form1323Cells(typedCells({ ...NO_REFUND, ...typed }));
      const forms1322 = {
        isFinal: true,
        forms: [
          { foreignAsset: true, salesTotal: salesAbroad },
          { foreignAsset: false, salesTotal: 70 },
        ],
        salesTotal: salesAbroad + 70,
        failedChecks: 0,
      } as unknown as Report1214SecuritiesFormsSource;
      const form = buildForm1323(booksOf({ sales }), cells);
      const { appendix, issues } = foreignAppendixOf(YEAR, { isFinal: true, form }, forms1322);
      expect(appendix).toBeDefined();
      return issues.map(({ ruleId, severity }) => [ruleId, severity]);
    };

    it('warns when the two state other sales of assets abroad', () => {
      expect(rulesBeside(500)).toEqual([]);
      expect(rulesBeside(400)).toEqual([['accounter.foreignAppendix.salesDiffer', 'warning']]);
    });

    it('does not compare sales that were typed by hand', () => {
      expect(rulesBeside(400, { 'country:439:US': '450' })).toEqual([]);
    });
  });

  it('names every problem at once', () => {
    const { rules } = appendixOf({ ...elevenCountries, 'country:423:UNKNOWN': '1' });
    expect(rules.sort()).toEqual(['countryUnknown', 'refundUnanswered', 'tooManyCountries']);
  });
});
