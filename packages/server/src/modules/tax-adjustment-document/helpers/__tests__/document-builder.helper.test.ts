import { describe, expect, it } from 'vitest';
import { buildDocument, rateText, type DocumentModel } from '../document-builder.helper.js';
import { AMOUNTS, documentInput, NO_AMOUNTS, readySettings } from './document-fixture.js';

const printed = (model: DocumentModel) =>
  model.table.rows.map(row => [row.key, row.kind, row.figure?.text ?? null]);
const check = (model: DocumentModel, key: string) => model.checks.find(c => c.key === key)!;
const failing = (model: DocumentModel) =>
  model.checks.filter(c => c.status === 'FAIL').map(c => c.key);

describe('buildDocument: the table', () => {
  it('prints the profit, the two groups with their subtotals, the taxable income and its split', () => {
    const model = buildDocument(documentInput());
    expect(printed(model)).toEqual([
      ['profit', 'opening', '1,000,000'],
      ['addHeading', 'heading', null],
      ['rndByRecords', 'item', '300,000'],
      ['fines', 'item', '1,500'],
      ['businessTripsExcess', 'item', '2,500'],
      ['addTotal', 'subtotal', '304,000'],
      ['deductHeading', 'heading', null],
      // a deduction prints as the amount deducted
      ['rndForTax', 'item', '200,000'],
      ['reserves', 'item', '4,000'],
      ['deductTotal', 'subtotal', '204,000'],
      ['taxableIncome', 'total', '1,100,000'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '1,060,000'],
      ['incomeAtSpecialTaxRate', 'split', '40,000'],
    ]);
    expect(failing(model)).toEqual([]);
  });

  it('keeps the exact amount beside the whole shekels', () => {
    const model = buildDocument(documentInput());
    const trips = model.table.rows.find(row => row.key === 'businessTripsExcess')!;
    expect(trips.figure).toEqual({ exact: 2500.4, shown: 2500, text: '2,500' });
    const reserves = model.table.rows.find(row => row.key === 'reserves')!;
    expect(reserves.figure).toEqual({ exact: 4000.4, shown: 4000, text: '4,000' });
  });

  it('places an adjustment by its sign: reserves that grew are added', () => {
    const model = buildDocument(
      documentInput({
        amounts: { ...NO_AMOUNTS, profitBeforeTax: 100, reserves: 50, taxableIncome: 150 },
      }),
    );
    expect(printed(model)).toEqual([
      ['profit', 'opening', '100'],
      ['addHeading', 'heading', null],
      ['reserves', 'item', '50'],
      ['addTotal', 'subtotal', '50'],
      ['taxableIncome', 'total', '150'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '150'],
    ]);
  });

  it('prints no zero row, no empty group and no zero part of the split', () => {
    const model = buildDocument(
      documentInput({
        amounts: { ...NO_AMOUNTS, profitBeforeTax: 5000, fines: 0.3, taxableIncome: 5000.3 },
      }),
    );
    // 0.30 of fines rounds to nothing: no row, and so no group
    expect(printed(model)).toEqual([
      ['profit', 'opening', '5,000'],
      ['taxableIncome', 'total', '5,000'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '5,000'],
    ]);
    expect(check(model, 'adds-up').status).toBe('PASS');
  });

  it('names a loss as one, in brackets', () => {
    const model = buildDocument(
      documentInput({
        amounts: { ...NO_AMOUNTS, profitBeforeTax: -8000, fines: 500, taxableIncome: -7500 },
      }),
    );
    const [profit] = model.table.rows;
    expect(profit?.label).toBe('הפסד לפי דוח רווח והפסד');
    expect(profit?.figure?.text).toBe('(8,000)');
    const total = model.table.rows.find(row => row.key === 'taxableIncome')!;
    expect(total.label).toBe('הפסד לצורכי מס');
    expect(total.figure?.text).toBe('(7,500)');
  });

  it('names each rate in the split, and takes the captions the settings give', () => {
    const settings = readySettings();
    settings.table.labels = {
      incomeAtTaxRate: 'הכנסה ממפעל לדוגמה ({{rate}}%)',
      fines: 'קנסות ועיצומים',
    };
    settings.table.title = 'דוח התאמה למס לשנת {{year}}';
    const model = buildDocument(documentInput({ settings }));
    const label = (key: string) => model.table.rows.find(row => row.key === key)?.label;
    expect(label('incomeAtTaxRate')).toBe('הכנסה ממפעל לדוגמה (7.5%)');
    expect(label('incomeAtSpecialTaxRate')).toBe('הכנסה חייבת בשיעור מס של 23%');
    expect(label('fines')).toBe('קנסות ועיצומים');
    expect(model.table.title).toBe('דוח התאמה למס לשנת 2025');
    expect(model.table.subtitle).toBe('לשנה שהסתיימה ביום 31 בדצמבר 2025');
  });

  it('prints rates without a trailing zero', () => {
    expect(rateText(0.23)).toBe('23');
    expect(rateText(0.075)).toBe('7.5');
    expect(rateText(0.12)).toBe('12');
  });
});

describe('buildDocument: the letter', () => {
  it('fills the company, the year and the period end', () => {
    const model = buildDocument(documentInput());
    expect(model.letter.title).toBe('דוח התאמה לצורכי מס לשנת המס 2025');
    expect(model.letter.addressee).toEqual(['לכבוד', 'חברה לדוגמה בע"מ']);
    expect(model.letter.paragraphs).toHaveLength(3);
    expect(model.letter.paragraphs[0]).toContain('חברה לדוגמה בע"מ');
    expect(model.letter.paragraphs[0]).toContain('31 בדצמבר 2025');
    expect(model.letter.paragraphs.join(' ')).not.toContain('{{');
  });

  it('follows the year when the same text is used for the next one', () => {
    const next = buildDocument(documentInput({ year: 2026 }));
    expect(next.letter.paragraphs[0]).toContain('31 בדצמבר 2026');
    expect(next.letter.paragraphs[0]).not.toContain('2025');
  });
});

describe('buildDocument: the checks', () => {
  it('passes a document that is reviewed, signed and dated', () => {
    const model = buildDocument(documentInput());
    expect(model.checks.map(c => [c.key, c.status])).toEqual([
      ['letter-reviewed', 'PASS'],
      ['letter-text', 'PASS'],
      ['stale-dates', 'PASS'],
      ['signing', 'PASS'],
      ['company', 'PASS'],
      ['report-warnings', 'PASS'],
      ['adds-up', 'PASS'],
      ['shown-sums', 'PASS'],
    ]);
  });

  it('fails a letter nobody reviewed this year', () => {
    const settings = readySettings();
    settings.letter.reviewed = false;
    const model = buildDocument(documentInput({ settings }));
    expect(failing(model)).toEqual(['letter-reviewed']);
    expect(check(model, 'letter-reviewed').details).toEqual([
      'The covering letter is not marked as reviewed for 2025.',
    ]);
  });

  it('names what is missing to sign', () => {
    const settings = readySettings();
    settings.letter.signerName = ' ';
    settings.letter.signerTitle = '';
    settings.letter.date = null;
    settings.signature = { date: null, signatories: [] };
    const model = buildDocument(documentInput({ settings }));
    expect(check(model, 'signing')).toMatchObject({
      status: 'FAIL',
      details: [
        'The name of who signs the covering letter is missing.',
        'The title of who signs the covering letter is missing.',
        'The date of the covering letter is missing.',
        'The date of the signature under the table is missing.',
        'Nobody is set to sign under the table.',
      ],
    });
  });

  it('refuses a date that is not after the year, and a signatory with no role', () => {
    const settings = readySettings();
    settings.letter.date = '2025-03-15';
    settings.signature = {
      date: '2025-12-31',
      signatories: [
        { name: 'Dana Example', title: '' },
        { name: '', title: 'מנהל' },
      ],
    };
    const model = buildDocument(documentInput({ settings }));
    expect(check(model, 'signing').details).toEqual([
      'The date of the covering letter (2025-03-15) is not after the end of the year it reports on (2025-12-31).',
      'The date of the signature under the table (2025-12-31) is not after the end of the year it reports on (2025-12-31).',
      'The signatory "Dana Example" has no role.',
      'A signatory with the role "מנהל" has no name.',
    ]);
  });

  it('flags a year typed into a copied text', () => {
    const settings = readySettings(2025);
    settings.letter.body = 'בדקנו את הדוח של {{company}} לשנה שהסתיימה ביום 31 בדצמבר 2024.';
    settings.table.labels = { taxableIncome: 'הכנסה חייבת 31.12.24' };
    const model = buildDocument(documentInput({ settings }));
    expect(check(model, 'stale-dates')).toMatchObject({
      status: 'FAIL',
      details: [
        `The text names "31.12.24", which is not of the report's year 2025; write {{year}} or {{periodEnd}} instead, so the text follows the year.`,
        `The text names "2024", which is not of the report's year 2025; write {{year}} or {{periodEnd}} instead, so the text follows the year.`,
      ],
    });
  });

  it('fails an empty letter, an unknown variable and a variable with no value', () => {
    const settings = readySettings();
    settings.letter.body = '  ';
    settings.letter.title = 'מכתב מיום {{letterDate}} אל {{nobody}}';
    settings.letter.date = null;
    const model = buildDocument(documentInput({ settings }));
    expect(check(model, 'letter-text').details).toEqual([
      'The covering letter has no text.',
      'The document uses {{letterDate}}, which has no value.',
      'The document uses {{nobody}}, which has no value.',
    ]);
  });

  it('fails when the company has no name', () => {
    const model = buildDocument(
      documentInput({ company: { name: '', registrationNumber: null } }),
    );
    expect(failing(model)).toEqual(['letter-text', 'company']);
  });

  it("fails on the tax report's own warnings", () => {
    const warning = 'The excess expenses of 2025 may be too low.';
    const model = buildDocument(documentInput({ warnings: [warning] }));
    expect(check(model, 'report-warnings')).toMatchObject({ status: 'FAIL', details: [warning] });
  });

  it('fails when the tax report has an adjustment the table does not print', () => {
    // the report's taxable income holds 700 the rows do not explain
    const model = buildDocument(
      documentInput({ amounts: { ...AMOUNTS, taxableIncome: AMOUNTS.taxableIncome + 700 } }),
    );
    expect(check(model, 'adds-up')).toMatchObject({
      status: 'FAIL',
      details: [
        "The profit with the adjustments printed here differs from the tax report's taxable income by -700.00: the tax report has an adjustment this document does not print.",
      ],
    });
  });

  it('says, for information, where rounded rows do not add up to the rounded total', () => {
    const model = buildDocument(
      documentInput({
        amounts: {
          ...NO_AMOUNTS,
          profitBeforeTax: 1000,
          fines: 10.4,
          untaxableGifts: 10.4,
          salaryExcess: 10.4,
          taxableIncome: 1031.2,
        },
      }),
    );
    // 10 + 10 + 10 printed, and a subtotal of 31.20 that prints as 31
    expect(check(model, 'shown-sums')).toMatchObject({
      status: 'INFO',
      details: [
        '"סך הכול הוסף": the printed rows add up to 30 and the printed figure is 31, a difference of 1.',
      ],
    });
    expect(failing(model)).toEqual([]);
  });
});
