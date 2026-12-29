import { describe, expect, it } from 'vitest';
import { buildTaxAdjustmentEntries } from '../../../reports/helpers/shaam6111-computation.helper.js';
import { buildDocument, rateText, type DocumentModel } from '../document-builder.helper.js';
import { AMOUNTS, documentInput, form6111Of, NO_AMOUNTS, readySettings } from './document-fixture.js';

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

  it('prints one part when both incomes are taxed at the same rate', () => {
    const model = buildDocument(
      documentInput({
        amounts: {
          ...NO_AMOUNTS,
          profitBeforeTax: 1000,
          taxableIncome: 700,
          specialTaxableIncome: 300,
        },
      }),
    );
    const parts = model.table.rows.filter(row => row.key.startsWith('incomeAt'));
    expect(parts.map(row => [row.key, row.label, row.figure?.text])).toEqual([
      ['incomeAtTaxRate', 'הכנסה חייבת בשיעור מס של 23%', '1,000'],
    ]);
  });

  it('prints rates without a trailing zero', () => {
    expect(rateText(0.23)).toBe('23');
    expect(rateText(0.075)).toBe('7.5');
    expect(rateText(0.12)).toBe('12');
  });
});

describe('buildDocument: prior-period adjustments', () => {
  const rowsWith = (priorPeriodAdjustments: number) =>
    buildDocument(
      documentInput({
        amounts: {
          ...AMOUNTS,
          priorPeriodAdjustments,
          taxableIncome: AMOUNTS.taxableIncome + priorPeriodAdjustments,
        },
      }),
    ).table.rows;

  it('prints expenses of earlier years with the amounts added, and income with those deducted', () => {
    for (const [amount, heading] of [
      [700, 'addHeading'],
      [-700, 'deductHeading'],
    ] as const) {
      const rows = rowsWith(amount);
      const index = rows.findIndex(row => row.key === 'priorPeriodAdjustments');
      expect(rows[index]).toMatchObject({ label: 'התאמות בגין שנים קודמות' });
      expect(rows.slice(0, index).findLast(row => row.key.endsWith('Heading'))?.key).toBe(heading);
    }
  });

  it('prints no row in a year without any', () => {
    expect(rowsWith(0)).toEqual(buildDocument(documentInput({ amounts: AMOUNTS })).table.rows);
    expect(rowsWith(0).map(row => row.key)).not.toContain('priorPeriodAdjustments');
  });
});

describe('buildDocument: donations', () => {
  // the tax report's taxable income includes them, as line 500 of form 6111 does
  const DONATIONS = { ...AMOUNTS, donations: 700, taxableIncome: AMOUNTS.taxableIncome + 700 };

  it('prints a row for them, in the taxable income and in the part at the company rate', () => {
    const model = buildDocument(
      documentInput({
        amounts: DONATIONS,
        form6111: { profit: 1_000_000, taxableIncome: 1_100_700 },
      }),
    );
    expect(printed(model)).toEqual([
      ['profit', 'opening', '1,000,000'],
      ['addHeading', 'heading', null],
      ['rndByRecords', 'item', '300,000'],
      ['fines', 'item', '1,500'],
      ['businessTripsExcess', 'item', '2,500'],
      ['donations', 'item', '700'],
      ['addTotal', 'subtotal', '304,700'],
      ['deductHeading', 'heading', null],
      ['rndForTax', 'item', '200,000'],
      ['reserves', 'item', '4,000'],
      ['deductTotal', 'subtotal', '204,000'],
      ['taxableIncome', 'total', '1,100,700'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '1,060,700'],
      ['incomeAtSpecialTaxRate', 'split', '40,000'],
    ]);
    expect(model.table.rows.find(row => row.key === 'donations')?.label).toBe('הוצאות בגין תרומות');
    expect(failing(model)).toEqual([]);
  });

  it('adds up in whole shekels when they have agorot', () => {
    const model = buildDocument(
      documentInput({ amounts: { ...AMOUNTS, donations: 700.3, taxableIncome: AMOUNTS.taxableIncome + 700.3 } }),
    );
    expect(check(model, 'adds-up').status).toBe('PASS');
    expect(check(model, 'shown-sums').status).toBe('PASS');
  });

  it.each([
    ['donations', 700],
    ['donations with agorot', 700.3],
    ['a net refund', -200],
    ['no donations', 0],
  ])("prints the taxable income of form 6111's own lines: %s", (_, donations) => {
    // Whole shekels but for the donations: the form rounds its lines 150 and 190 apart, which can
    // move line 500 by a shekel whether or not there are donations
    const amounts = { ...AMOUNTS, businessTripsExcess: 2500, reserves: -4000, donations, taxableIncome: AMOUNTS.taxableIncome + donations };
    // the lines as `getShaam6111Data` builds them from the tax report's amounts
    const lines = buildTaxAdjustmentEntries({
      profitBeforeTax: amounts.profitBeforeTax,
      researchAndDevelopmentAddBack: amounts.researchAndDevelopmentAddBack,
      researchAndDevelopmentForTax: amounts.researchAndDevelopmentForTax,
      fines: amounts.fines,
      untaxableGifts: amounts.untaxableGifts,
      businessTripsExcessExpenses: amounts.businessTripsExcess,
      salaryExcessExpenses: amounts.salaryExcess,
      reserves: amounts.reserves,
      nontaxableLinkage: amounts.nontaxableLinkage,
      securitiesFairValue: amounts.securitiesFairValue,
      donations,
      taxableIncome: amounts.taxableIncome,
      hasPreferredTaxRate: true,
    });
    const line = (code: number) => lines.find(entry => entry.code === code)?.amount ?? 0;
    const model = buildDocument(
      documentInput({
        amounts,
        form6111: { profit: line(100), taxableIncome: line(500) },
      }),
    );
    expect(failing(model)).toEqual([]);
    const shown = (key: string) => model.table.rows.find(row => row.key === key)?.figure?.shown;
    expect(shown('incomeAtTaxRate')).toBe(line(510));
  });

  it('prints no row in a year without them', () => {
    const model = buildDocument(documentInput());
    expect(model.table.rows.map(row => row.key)).not.toContain('donations');
  });

  it('takes the caption the settings give', () => {
    const settings = readySettings();
    settings.table.labels = { donations: 'תרומות למוסדות' };
    const model = buildDocument(documentInput({ amounts: DONATIONS, settings }));
    expect(model.table.rows.find(row => row.key === 'donations')?.label).toBe('תרומות למוסדות');
  });

  it('still fails when form 6111 differs for another reason, with the two amounts alone', () => {
    const model = buildDocument(
      documentInput({
        amounts: DONATIONS,
        form6111: { profit: 1_000_000, taxableIncome: 1_100_950 },
      }),
    );
    expect(failing(model)).toEqual(['form-6111']);
    expect(check(model, 'form-6111').details).toEqual([
      'The taxable income printed here is 1,100,700.00 and line 500 of form 6111 is 1,100,950.00.',
    ]);
  });

  it('deducts a net refund, as line 200 of form 6111 does', () => {
    const model = buildDocument(
      documentInput({
        amounts: { ...NO_AMOUNTS, profitBeforeTax: 1000, donations: -200, taxableIncome: 800 },
      }),
    );
    expect(printed(model)).toEqual([
      ['profit', 'opening', '1,000'],
      ['deductHeading', 'heading', null],
      ['donations', 'item', '200'],
      ['deductTotal', 'subtotal', '200'],
      ['taxableIncome', 'total', '800'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '800'],
    ]);
    expect(failing(model)).toEqual([]);
  });

  it('reduces the loss of a loss year', () => {
    const model = buildDocument(
      documentInput({
        amounts: { ...NO_AMOUNTS, profitBeforeTax: -8000, donations: 500, taxableIncome: -7500 },
      }),
    );
    expect(printed(model)).toEqual([
      ['profit', 'opening', '(8,000)'],
      ['addHeading', 'heading', null],
      ['donations', 'item', '500'],
      ['addTotal', 'subtotal', '500'],
      ['taxableIncome', 'total', '(7,500)'],
      ['splitHeading', 'heading', null],
      ['incomeAtTaxRate', 'split', '(7,500)'],
    ]);
    expect(model.table.rows.find(row => row.key === 'taxableIncome')?.label).toBe('הפסד לצורכי מס');
    expect(failing(model)).toEqual([]);
  });

  it("prints a taxable income when they exceed the year's loss", () => {
    const model = buildDocument(
      documentInput({
        amounts: { ...NO_AMOUNTS, profitBeforeTax: -300, donations: 500, taxableIncome: 200 },
      }),
    );
    const total = model.table.rows.find(row => row.key === 'taxableIncome');
    expect([total?.label, total?.figure?.text]).toEqual(['הכנסה חייבת', '200']);
    expect(failing(model)).toEqual([]);
  });

  it('decides the loss check on the income after them, the one the tax is computed on', () => {
    const lossCheck = (donations: number) =>
      check(
        buildDocument(
          documentInput({
            amounts: {
              ...NO_AMOUNTS,
              profitBeforeTax: 500,
              donations,
              taxableIncome: -500 + donations,
              taxRate: 0.075,
              specialTaxableIncome: 1000,
            },
          }),
        ),
        'loss-presentation',
      );
    expect(lossCheck(600).status).toBe('PASS');
    expect(lossCheck(200)).toMatchObject({
      status: 'FAIL',
      details: [
        'The income at one tax rate is a loss (-300.00) while the income at the other is a profit (1,000.00).',
      ],
    });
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
      ['loss-presentation', 'PASS'],
      ['form-6111', 'PASS'],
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
      'The covering letter and the captions of the table are not marked as reviewed for 2025.',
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

  describe('losses the tax is not computed together with', () => {
    const lossCheck = (amounts: Partial<typeof NO_AMOUNTS>) =>
      check(
        buildDocument(documentInput({ amounts: { ...NO_AMOUNTS, ...amounts } })),
        'loss-presentation',
      );

    it('fails on a capital loss, at one rate as well', () => {
      expect(
        lossCheck({
          profitBeforeTax: 500,
          taxableIncome: 1000,
          specialTaxableIncome: -500,
          capitalResult: -500,
        }),
      ).toMatchObject({
        status: 'FAIL',
        message:
          'The taxable income printed here nets a loss against income the tax is not computed together with; the accountant has to decide how the losses are presented on this page.',
        details: [
          'The year has a capital loss of 500.00, which is set off against capital gains and securities income only.',
        ],
      });
    });

    it('fails on a loss at one rate beside income at the other', () => {
      expect(
        lossCheck({
          profitBeforeTax: 500,
          taxableIncome: -500,
          taxRate: 0.075,
          specialTaxableIncome: 1000,
        }),
      ).toMatchObject({
        status: 'FAIL',
        details: [
          'The income at one tax rate is a loss (-500.00) while the income at the other is a profit (1,000.00).',
        ],
      });
    });

    it('passes a loss beside income at the same rate, a capital gain, and losses at both rates', () => {
      expect(
        lossCheck({ profitBeforeTax: 500, taxableIncome: -500, specialTaxableIncome: 1000 }).status,
      ).toBe('PASS');
      expect(
        lossCheck({
          profitBeforeTax: 1500,
          taxableIncome: 1000,
          specialTaxableIncome: 500,
          capitalResult: 500,
        }).status,
      ).toBe('PASS');
      expect(
        lossCheck({
          profitBeforeTax: -1500,
          taxableIncome: -1000,
          taxRate: 0.075,
          specialTaxableIncome: -500,
        }).status,
      ).toBe('PASS');
    });
  });

  describe('the same figures as form 6111', () => {
    const amounts = { ...NO_AMOUNTS, profitBeforeTax: 1000.4, fines: 0.4, taxableIncome: 1000.8 };

    it('fails with both amounts when form 6111 reports another shekel', () => {
      const model = buildDocument(
        documentInput({ amounts, form6111: { profit: 1002, taxableIncome: 1000 } }),
      );
      expect(check(model, 'form-6111')).toEqual({
        key: 'form-6111',
        status: 'FAIL',
        message:
          'The profit or the taxable income printed here is not what form 6111 reports for the year.',
        details: [
          'The profit printed here is 1,000.00 and line 100 of form 6111 is 1,002.00.',
          'The taxable income printed here is 1,001.00 and line 500 of form 6111 is 1,000.00.',
        ],
      });
    });

    it('passes when the two agree', () => {
      const model = buildDocument(
        documentInput({ amounts, form6111: { profit: 1000, taxableIncome: 1001 } }),
      );
      expect(check(model, 'form-6111').status).toBe('PASS');
    });

    it('fails when form 6111 could not be computed', () => {
      const model = buildDocument(documentInput({ amounts, form6111: null }));
      expect(check(model, 'form-6111')).toMatchObject({
        status: 'FAIL',
        details: [
          'Form 6111 could not be computed for the year, so the figures printed here were not compared with it.',
        ],
      });
    });
  });

  it('decides a loss on whole shekels', () => {
    const model = buildDocument(
      documentInput({
        amounts: {
          ...NO_AMOUNTS,
          profitBeforeTax: 1000,
          taxableIncome: -0.3,
          taxRate: 0.075,
          specialTaxableIncome: 1000.3,
        },
      }),
    );
    expect(check(model, 'loss-presentation').status).toBe('PASS');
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

  describe('whole shekels that add up', () => {
    const rowsOf = (amounts: Partial<typeof NO_AMOUNTS>) =>
      buildDocument(documentInput({ amounts: { ...NO_AMOUNTS, ...amounts } }));
    const shownOf = (model: ReturnType<typeof buildDocument>) =>
      Object.fromEntries(
        model.table.rows.filter(row => row.figure).map(row => [row.key, row.figure!.shown]),
      );

    it('gives the shekel left over to the row with the largest remainder', () => {
      const model = rowsOf({
        profitBeforeTax: 1000,
        fines: 10.3,
        untaxableGifts: 10.5,
        salaryExcess: 10.4,
        taxableIncome: 1031.2,
      });
      // each rounded on its own would print 10 + 11 + 10 = 31 as well; here by the remainder
      expect(shownOf(model)).toMatchObject({
        profit: 1000,
        fines: 10,
        untaxableGifts: 11,
        salaryExcess: 10,
        addTotal: 31,
        taxableIncome: 1031,
      });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('gives it to the earlier row when two remainders are equal', () => {
      const model = rowsOf({
        profitBeforeTax: 1000,
        fines: 10.4,
        untaxableGifts: 10.4,
        salaryExcess: 10.4,
        taxableIncome: 1031.2,
      });
      // 31.20 prints as 31: on their own the rows would print 10 + 10 + 10
      expect(shownOf(model)).toMatchObject({
        fines: 11,
        untaxableGifts: 10,
        salaryExcess: 10,
        addTotal: 31,
      });
      expect(failing(model)).toEqual([]);
    });

    it('never gives a shekel to an amount of whole shekels', () => {
      const model = rowsOf({
        profitBeforeTax: 1000.4,
        fines: 500,
        untaxableGifts: 10.2,
        taxableIncome: 1510.6,
      });
      // 1,000 + added = 1,511, so the added print 511: the shekel goes to the 10.20, not the 500
      expect(shownOf(model)).toMatchObject({
        profit: 1000,
        fines: 500,
        untaxableGifts: 11,
        addTotal: 511,
        taxableIncome: 1511,
      });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('keeps the profit and the taxable income as they round on their own', () => {
      const model = rowsOf({
        profitBeforeTax: 99_999.5,
        fines: 0.6,
        reserves: -0.7,
        taxableIncome: 99_999.4,
      });
      const shown = shownOf(model);
      expect(shown['profit']).toBe(100_000);
      expect(shown['taxableIncome']).toBe(99_999);
      // 100,000 + added - deducted = 99,999: the groups take the difference
      expect((shown['addTotal'] ?? 0) - (shown['deductTotal'] ?? 0)).toBe(-1);
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('makes the amounts deducted add up to their total as well', () => {
      const model = rowsOf({
        profitBeforeTax: 5000,
        researchAndDevelopmentForTax: -100.5,
        reserves: -200.5,
        nontaxableLinkage: -50,
        taxableIncome: 4649,
      });
      expect(shownOf(model)).toMatchObject({
        rndForTax: 101,
        reserves: 200,
        nontaxableLinkage: 50,
        deductTotal: 351,
        taxableIncome: 4649,
      });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('makes the parts of the split add up to the taxable income', () => {
      const model = rowsOf({
        profitBeforeTax: 1001,
        taxableIncome: 600.5,
        taxRate: 0.075,
        specialTaxableIncome: 400.5,
      });
      // on their own the parts would print 601 + 401 = 1,002
      expect(shownOf(model)).toMatchObject({
        taxableIncome: 1001,
        incomeAtTaxRate: 601,
        incomeAtSpecialTaxRate: 400,
      });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('shares out a loss the same way', () => {
      const model = rowsOf({ profitBeforeTax: -2000.6, fines: 0.2, taxableIncome: -2000.4 });
      // -2,001 + added = -2,000: the 0.20 of fines prints as 1
      expect(shownOf(model)).toMatchObject({
        profit: -2001,
        fines: 1,
        addTotal: 1,
        taxableIncome: -2000,
        incomeAtTaxRate: -2000,
      });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('shares out a split whose parts have opposite signs', () => {
      const model = rowsOf({
        profitBeforeTax: 799.6,
        taxableIncome: 1000.4,
        taxRate: 0.075,
        specialTaxableIncome: -200.8,
      });
      // on their own the parts would print 1,000 and (201), which is 799 against 800
      expect(shownOf(model)).toMatchObject({
        taxableIncome: 800,
        incomeAtTaxRate: 1001,
        incomeAtSpecialTaxRate: -201,
      });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('rounds a half below zero up, as form 6111 does', () => {
      const model = rowsOf({ profitBeforeTax: -100.5, taxableIncome: -100.5 });
      expect(shownOf(model)).toMatchObject({ profit: -100, taxableIncome: -100 });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it.each([
      // a half that floating point left a hair short
      [2000.6 - 1000.4 + 0.3, 1001],
      [-100.500_000_000_1, -100],
      [-0.500_000_000_1, 0],
    ])('prints one figure for a profit of %d that is also the taxable income', (amount, shown) => {
      const amounts = { ...NO_AMOUNTS, profitBeforeTax: amount, taxableIncome: amount };
      const form6111 = form6111Of(amounts);
      expect(form6111).toMatchObject({ profit: shown, taxableIncome: shown });
      const model = buildDocument(documentInput({ amounts, form6111 }));
      const figures = model.table.rows.filter(row => row.figure).map(row => row.figure!.shown);
      expect(new Set(figures)).toEqual(new Set([shown]));
      expect(check(model, 'shown-sums').status).toBe('PASS');
      expect(check(model, 'form-6111').status).toBe('PASS');
    });

    it('adds up when the profit and the taxable income have opposite signs', () => {
      const model = rowsOf({
        profitBeforeTax: 100.5,
        securitiesFairValue: -201,
        taxableIncome: -100.5,
      });
      // 101 less 201 is -100, the way form 6111 rounds -100.50
      expect(shownOf(model)).toMatchObject({ profit: 101, deductTotal: 201, taxableIncome: -100 });
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('prints no negative zero', () => {
      const model = rowsOf({ profitBeforeTax: -0.4, fines: 10, taxableIncome: 9.6 });
      expect(Object.is(shownOf(model).profit, -0)).toBe(false);
      expect(check(model, 'shown-sums').status).toBe('PASS');
    });

    it('fails, naming the total, when the amounts themselves do not add up', () => {
      const model = rowsOf({ profitBeforeTax: 1000, fines: 10.4, taxableIncome: 1500 });
      expect(check(model, 'adds-up').status).toBe('FAIL');
      expect(check(model, 'shown-sums')).toMatchObject({
        status: 'FAIL',
        details: [
          '"הכנסה חייבת": the printed rows add up to 1,010 and the printed figure is 1,500, a difference of 490.',
        ],
      });
    });
  });
});
