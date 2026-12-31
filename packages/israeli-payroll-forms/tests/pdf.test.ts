import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  exampleForm101,
  exampleForm102,
  exampleForm106,
  exampleForm126,
  examplePayslip,
} from '../scripts/example-data.js';
import { buildForm101 } from '../src/forms/form101.js';
import { buildForm102 } from '../src/forms/form102.js';
import { buildForm106 } from '../src/forms/form106.js';
import { buildForm126Summary } from '../src/forms/form126-summary.js';
import { buildPayslip } from '../src/forms/payslip.js';
import {
  form102Totals,
  form106DeductionLines,
  form106PaymentLines,
  PayrollFormValidationError,
  payslipTotalDeductions,
  renderForm101,
  renderForm102,
  renderForm102Reports,
  renderForm106,
  renderForm126Summary,
  renderPayslip,
  validateForm106,
  type Form106Data,
  type PayslipData,
} from '../src/index.js';

const creationDate = new Date('2027-01-15T08:00:00Z');

async function parse(bytes: Uint8Array) {
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  return PDFDocument.load(bytes, { updateMetadata: false });
}

async function texts(build: Promise<{ trace: { text: string }[] }>): Promise<string[]> {
  return (await build).trace.map(entry => entry.text);
}

/** The labels of the ticked boxes. */
const ticked = (drawn: string[]) => drawn.filter((_, i) => drawn[i - 1] === '☒');

function errorOf(fn: () => unknown): PayrollFormValidationError {
  try {
    fn();
  } catch (error) {
    if (error instanceof PayrollFormValidationError) return error;
    throw error;
  }
  throw new Error('expected a PayrollFormValidationError');
}

async function rejection(promise: Promise<unknown>): Promise<PayrollFormValidationError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PayrollFormValidationError) return error;
    throw error;
  }
  throw new Error('expected a PayrollFormValidationError');
}

describe('renderForm101', () => {
  it('renders a valid A4 PDF with metadata', async () => {
    const pdf = await parse(await renderForm101(exampleForm101, { creationDate }));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    const { width, height } = pdf.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
    expect(pdf.getTitle()).toBe('טופס 101 – 2026 – דנה ישראלי');
    expect(pdf.getSubject()).toBe('Form 101 2026');
    expect(pdf.getKeywords()).toContain('000000018');
    expect(pdf.getCreationDate()?.toISOString()).toBe(creationDate.toISOString());
  });

  it('shows every section and the 16 requests of section ח', async () => {
    const drawn = await texts(buildForm101(exampleForm101));
    for (const section of [
      'א. פרטי המעסיק',
      'ב. פרטי העובד/ת',
      'ג.',
      'ד.',
      'ה.',
      'ו.',
      'ז.',
      'ח.',
      'ט.',
      'י. הצהרה',
    ]) {
      expect(drawn.some(text => text.startsWith(section))).toBe(true);
    }
    for (let item = 1; item <= 16; item++) {
      expect(drawn.some(text => text.startsWith(`${item}. `))).toBe(true);
    }
    expect(drawn).toContain('000000018');
    expect(drawn).toContain('נועה');
    expect(drawn.some(text => text.includes('גיל 1-2: 1'))).toBe(true);
  });

  it('leaves the name and the ID number of a child empty when they are not given', async () => {
    const drawn = await texts(
      buildForm101({
        ...exampleForm101,
        children: [{ birthDate: '2024-02-15', inCustody: true, receivesChildAllowance: false }],
      }),
    );
    const row = drawn.indexOf('15/02/2024');
    // the header before it, then only what is known of the child
    expect(drawn.slice(row - 1, row + 3)).toEqual([
      'מקבל/ת קצבת ילדים בגינו',
      '15/02/2024',
      'כן',
      'ד. פרטים על הכנסותיי ממעסיק זה',
    ]);

    const error = await rejection(
      renderForm101({
        ...exampleForm101,
        children: [
          { id: '123456789', birthDate: '', inCustody: true, receivesChildAllowance: true },
        ],
      }),
    );
    expect(error.issues.map(issue => issue.path)).toEqual([
      'children[0].id',
      'children[0].birthDate',
    ]);
  });

  it('says that there are no children only when that is known', async () => {
    const drawnWith = (children: (typeof exampleForm101)['children']) =>
      texts(buildForm101({ ...exampleForm101, children }));
    expect(await drawnWith([])).toContain('אין ילדים לדיווח');
    const unknown = await drawnWith(undefined);
    expect(unknown).not.toContain('אין ילדים לדיווח');
    expect(unknown.some(text => text.startsWith('אין במערכת פרטי ילדים'))).toBe(true);
  });

  it('leaves the health fund empty when it is not known', async () => {
    const drawnWith = async (healthFund: (typeof exampleForm101)['employee']['healthFund']) => {
      const employee = { ...exampleForm101.employee, healthFund };
      const drawn = await texts(buildForm101({ ...exampleForm101, employee }));
      const label = drawn.indexOf('חבר/ה בקופת חולים');
      return drawn.slice(label + 1, drawn.indexOf('דואר אלקטרוני'));
    };
    expect(await drawnWith(undefined)).toEqual([]);
    expect(await drawnWith({ member: false })).toEqual(['לא']);
    expect(await drawnWith({ member: true })).toEqual(['כן']);
    expect(await drawnWith({ member: true, name: 'קופה לדוגמה' })).toEqual(['כן – קופה לדוגמה']);
  });

  it('says that it is a draft and that the official form is the one to sign', async () => {
    const drawn = await texts(buildForm101(exampleForm101));
    expect(drawn.some(text => text.startsWith('טיוטה, לא הטופס הרשמי.'))).toBe(true);
    expect(drawn).toContain('יש לחתום על הטופס הרשמי');
  });

  it('names the earlier year that its facts are of', async () => {
    const note = (drawn: string[]) =>
      drawn.join(' ').match(/הפרטים של שנת המס (\d+), כי לשנת (\d+)/);
    const carried = await texts(buildForm101({ ...exampleForm101, factsFromYear: 2025 }));
    expect(note(carried)?.slice(1)).toEqual(['2025', '2026']);
    expect(note(await texts(buildForm101(exampleForm101)))).toBeNull();

    const error = await rejection(renderForm101({ ...exampleForm101, factsFromYear: 2026 }));
    expect(error.issues).toEqual([
      { path: 'factsFromYear', message: 'must be a whole number from 2000 to 2025' },
    ]);
  });

  it('ticks in section ה only what is known', async () => {
    const boxes = [
      'אין לי הכנסות אחרות לרבות מלגות',
      'יש לי הכנסות נוספות כמפורט להלן:',
      'משכורת חלקית',
      'אבקש לקבל נקודות זיכוי ומדרגות מס כנגד הכנסתי זו',
      'אני מקבל/ת נקודות זיכוי ומדרגות מס בהכנסה אחרת',
    ];
    const [none, some, partial, here, elsewhere] = boxes;
    const tickedWith = async (otherIncome: (typeof exampleForm101)['otherIncome']) =>
      ticked(await texts(buildForm101({ ...exampleForm101, otherIncome }))).filter(label =>
        boxes.includes(label),
      );

    expect(await tickedWith({})).toEqual([]);
    expect(await tickedWith({ hasOtherIncome: true })).toEqual([some]);
    expect(
      await tickedWith({
        hasOtherIncome: true,
        types: ['partial'],
        creditPointsAgainst: 'this-employer',
      }),
    ).toEqual([some, partial, here]);
    expect(await tickedWith({ hasOtherIncome: true, creditPointsAgainst: 'other-income' })).toEqual(
      [some, elsewhere],
    );
    // where the credit points go is a question for who has other income
    expect(
      await tickedWith({ hasOtherIncome: false, creditPointsAgainst: 'this-employer' }),
    ).toEqual([none]);
  });

  it('prints the requests of a new immigrant and of a sole parent', async () => {
    const drawn = await texts(
      buildForm101({
        ...exampleForm101,
        exemptions: {
          newImmigrant: { arrivalDate: '2025-08-01' },
          childrenInCustody: { age6To17: 1, age18: 1 },
          childrenNotInCustody: { age6To17: 1 },
          soleParent: true,
        },
      }),
    );
    expect(ticked(drawn).filter(label => /^\d+\. /.test(label))).toEqual([
      '4. עולה חדש/ה מתאריך 01/08/2025',
      '7. בגין ילדיי שבחזקתי – שנולדו בשנת המס: 0 · גיל 1-2: 0 · גיל 3: 0 · גיל 4-5: 0 · גיל 6-17: 1 · גיל 18: 1',
      '8. בגין ילדיי – שנולדו בשנת המס: 0 · גיל 1-2: 0 · גיל 3: 0 · גיל 4-5: 0 · גיל 6-17: 1',
      '9. אני הורה יחיד לילדיי שבחזקתי',
    ]);
  });

  it('leaves room to write a start of service that is not known', async () => {
    const request14 = async (dischargedSoldier: { serviceStart?: string; serviceEnd: string }) =>
      ticked(
        await texts(buildForm101({ ...exampleForm101, exemptions: { dischargedSoldier } })),
      ).find(label => label.startsWith('14. '));
    expect(await request14({ serviceStart: '2023-01-31', serviceEnd: '2025-01-31' })).toBe(
      '14. חייל/ת משוחרר/ת / שירות לאומי: מ-31/01/2023 עד 31/01/2025',
    );
    expect(await request14({ serviceEnd: '2025-01-31' })).toBe(
      '14. חייל/ת משוחרר/ת / שירות לאומי: מ-____________ עד 31/01/2025',
    );
    const error = await rejection(
      renderForm101({
        ...exampleForm101,
        exemptions: { dischargedSoldier: { serviceStart: '31/01/2023', serviceEnd: '2025-01-31' } },
      }),
    );
    expect(error.issues.map(issue => issue.path)).toEqual([
      'exemptions.dischargedSoldier.serviceStart',
    ]);
  });

  it('lists other payers for tax coordination', async () => {
    const drawn = await texts(
      buildForm101({
        ...exampleForm101,
        taxCoordination: {
          kind: 'other-income',
          payers: [
            {
              name: 'Other Employer Ltd',
              incomeType: 'work',
              monthlyIncome: 5_000,
              taxWithheld: 500,
              deductionFileNumber: '912345679',
            },
          ],
        },
      }),
    );
    expect(drawn).toContain('Other Employer Ltd');
    expect(drawn).toContain('5,000.00');
  });

  it('rejects an invalid ID and a missing birth date', async () => {
    const error = await rejection(
      renderForm101({
        ...exampleForm101,
        employee: { ...exampleForm101.employee, id: '123456789', birthDate: '' },
      }),
    );
    expect(error.issues.map(issue => issue.path)).toEqual(['employee.id', 'employee.birthDate']);
    expect(error.message).toContain('fails the Israeli ID check digit');
  });
});

describe('renderForm106', () => {
  it('renders a valid PDF with metadata', async () => {
    const pdf = await parse(await renderForm106(exampleForm106, { creationDate }));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdf.getTitle()).toBe('טופס 106 – 2026 – דנה ישראלי');
    expect(pdf.getProducer()).toContain('@accounter/israeli-payroll-forms');
  });

  it('shows the official field codes next to the amounts', async () => {
    const drawn = await texts(buildForm106(exampleForm106));
    for (const code of ['158/172', '218/219', '248/249', '244/245', '042', '045/086', '037/237']) {
      expect(drawn).toContain(code);
    }
    expect(drawn).toContain('288,000.00');
    expect(drawn).toContain('41,250.50');
    expect(drawn).toContain('7.5% / 16,200.00');
    expect(drawn).toContain('5.25');
  });

  /** The lines from 8 on, and 1.9: number, label, code. */
  const linesFrom8 = (year: number) =>
    [...form106PaymentLines(year), ...form106DeductionLines(year)]
      .map(({ number, label, code, includedInLine1 }) =>
        [number, includedInLine1 ? `${label} *` : label, code].join(' | '),
      )
      .filter(line => /^(1\.9|[89]|1\d) /.test(line));

  it('has the lines of the 12.2026 edition from tax year 2026 on', async () => {
    const lines = [
      '1.9 | סעיף 102 – מסלול הוני: ההטבה החייבת כהכנסת עבודה * | ',
      '8 | הכנסה פטורה לפי סעיף 2(2) מישראל לעולה חדש / תושב חוזר ותיק | 039/047',
      '9 | תשלום אחר פטור ממס | 209',
      '14 | מס הכנסה שנוכה (כולל מס נוסף לפי סעיף 121ב) | 042',
      '15 | ניכויים שאושרו על ידי פקיד השומה | ',
      '16 | קופת גמל לקצבה כעמית עצמאי – ניכוי (סעיף 47) | 135/180',
    ];
    expect(linesFrom8(2026)).toEqual(lines);
    expect(linesFrom8(2027)).toEqual(lines);

    const drawn = await texts(buildForm106(exampleForm106));
    const days = drawn.indexOf('מספר ימי מילואים בשנה הקודמת');
    expect(drawn.slice(days, days + 3)).toEqual(['מספר ימי מילואים בשנה הקודמת', '003/027', '34']);
    expect(drawn).not.toContain('מחיר יום הבראה שהופחת מהשכר');
    expect(drawn).toContain('17. מספר נקודות זיכוי שניתנו');
    expect(drawn).toContain('19. זיכויים שאושרו על ידי פקיד השומה');
  });

  it('keeps the lines of an earlier year, which may be printed again', async () => {
    expect(linesFrom8(2025)).toEqual([
      '1.9 | סעיף 102 – מסלול הוני | ',
      '8 | תשלום אחר פטור ממס | 209',
      '13 | מס הכנסה שנוכה (כולל מס נוסף לפי סעיף 121ב) | 042',
      '14 | ניכויים שאושרו על ידי פקיד השומה | ',
      '15 | קופת גמל לקצבה כעמית עצמאי – ניכוי (סעיף 47) | 135/180',
    ]);

    const drawn = await texts(
      buildForm106({
        ...exampleForm106,
        taxYear: 2025,
        deductions: { incomeTaxWithheld: 41_250.5, recuperationReduction: 418 },
      }),
    );
    const day = drawn.indexOf('מחיר יום הבראה שהופחת מהשכר');
    expect(drawn.slice(day, day + 3)).toEqual(['מחיר יום הבראה שהופחת מהשכר', '011/012', '418.00']);
    for (const code of ['039/047', '003/027']) expect(drawn).not.toContain(code);
    expect(drawn).toContain('16. מספר נקודות זיכוי שניתנו');
    expect(drawn).toContain('18. זיכויים שאושרו על ידי פקיד השומה');
  });

  it('leaves the new lines empty when nothing is given for them', async () => {
    const { reserveDaysPreviousYear: _, ...deductions } = exampleForm106.deductions;
    const drawn = await texts(buildForm106({ ...exampleForm106, deductions }));
    // the next text is the next line
    expect(drawn[drawn.indexOf('039/047') + 1]).toBe('9');
    expect(drawn[drawn.indexOf('003/027') + 1]).toBe('הפחתת שכר בהוראת שעה');
  });

  it('refuses an amount that the form of the year has no line for', () => {
    const paths = (data: Partial<Form106Data>) =>
      errorOf(() => validateForm106({ ...exampleForm106, ...data })).issues.map(
        issue => `${issue.path} ${issue.message}`,
      );
    expect(
      paths({
        taxYear: 2025,
        payments: { exemptSection2_2: 90_000 },
        deductions: { incomeTaxWithheld: 0, reserveDaysPreviousYear: 34 },
      }),
    ).toEqual([
      'payments.exemptSection2_2 has no line on the form of 2025',
      'deductions.reserveDaysPreviousYear has no line on the form of 2025',
    ]);
    expect(
      paths({ previousYearDeductions: { recuperationReduction: 418, donations: 100 } }),
    ).toEqual(['previousYearDeductions.recuperationReduction has no line on the form of 2026']);
    // with no year there is no form to compare with
    expect(paths({ taxYear: undefined as never })).toEqual([
      'taxYear must be a year between 2000 and 2099',
    ]);

    // nothing goes missing with a zero
    expect(() =>
      validateForm106({
        ...exampleForm106,
        deductions: { incomeTaxWithheld: 0, recuperationReduction: 0 },
      }),
    ).not.toThrow();
  });

  it('takes a whole number of reserve days, up to a year of them', () => {
    for (const reserveDaysPreviousYear of [12.5, -1, 367]) {
      const { issues } = errorOf(() =>
        validateForm106({
          ...exampleForm106,
          deductions: { ...exampleForm106.deductions, reserveDaysPreviousYear },
        }),
      );
      expect(issues.map(issue => issue.path)).toEqual(['deductions.reserveDaysPreviousYear']);
    }
  });

  it('keeps the heading of the deductions on the page of their table', async () => {
    const { trace } = await buildForm106(exampleForm106);
    const pageOf = (text: string) => trace.find(entry => entry.text === text)?.page;
    expect(pageOf('ב. ניכויים')).toBe(pageOf('מס הכנסה שנוכה (כולל מס נוסף לפי סעיף 121ב)'));
  });

  it('rejects bad months and a negative amount', async () => {
    const error = await rejection(
      renderForm106({
        ...exampleForm106,
        monthsWorked: [1, 13, 1],
        payments: { ...exampleForm106.payments, taxableSalary: -1 },
      }),
    );
    expect(error.issues.map(issue => issue.path)).toEqual([
      'monthsWorked[1]',
      'monthsWorked',
      'payments.taxableSalary',
    ]);
  });
});

describe('renderForm102', () => {
  it('renders a valid PDF', async () => {
    const pdf = await parse(await renderForm102(exampleForm102, { creationDate }));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getSubject()).toBe('Form 102 2026-03');
  });

  it('adds up the columns', async () => {
    expect(form102Totals(exampleForm102)).toEqual({
      nationalInsurance: 10_350.62,
      healthInsurance: 3_360.6,
      bituachLeumiTotal: 13_711.22,
      incomeTax: 14_320,
      total: 28_031.22,
    });
    const drawn = await texts(buildForm102(exampleForm102));
    expect(drawn).toContain('91,500.00');
    expect(drawn).toContain('28,031.22');
    expect(drawn).toContain('000000059');
  });

  it('renders a report of additional payments (code 03) without income tax', async () => {
    const additional = {
      ...exampleForm102,
      reportCode: '03' as const,
      controllingShareholders: undefined,
      nationalInsurance: {
        regular: {
          employees: 2,
          totalWages: 5034,
          reducedRateWages: 0,
          nationalInsurance: 383,
          healthInsurance: 604,
        },
      },
      incomeTax: undefined,
    };
    expect(form102Totals(additional)).toEqual({
      nationalInsurance: 383,
      healthInsurance: 604,
      bituachLeumiTotal: 987,
      incomeTax: 0,
      total: 987,
    });
    const drawn = await texts(buildForm102(additional));
    expect(drawn).toContain('דיווח על הפרשי שכר ותשלומים נוספים');
    expect(drawn).not.toContain('ניכויים במקור – מס הכנסה');
    expect(drawn).toContain('987.00');
  });

  it('still requires income tax on the regular report', async () => {
    const error = await rejection(renderForm102({ ...exampleForm102, incomeTax: undefined }));
    expect(error.issues[0].path).toBe('incomeTax');
  });

  it('renders the reports of a month in one PDF', async () => {
    const additional = {
      ...exampleForm102,
      reportCode: '03' as const,
      incomeTax: undefined,
    };
    const pdf = await parse(
      await renderForm102Reports([exampleForm102, additional], { creationDate }),
    );
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getSubject()).toBe('Form 102 2026-03');
  });

  it('rejects wages that do not add up', async () => {
    const error = await rejection(
      renderForm102({
        ...exampleForm102,
        nationalInsurance: {
          regular: { ...exampleForm102.nationalInsurance.regular, fullRateWages: 1 },
        },
      }),
    );
    expect(error.issues[0].path).toBe('nationalInsurance.regular.totalWages');
  });
});

describe('renderPayslip', () => {
  it('renders a one-page payslip', async () => {
    const pdf = await parse(await renderPayslip(examplePayslip, { creationDate }));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe('תלוש שכר – 2026-03 – דנה ישראלי');
  });

  it('shows the details section 24 requires', async () => {
    const drawn = await texts(buildPayslip(examplePayslip));
    for (const label of [
      'שם המעסיק',
      'מספר זהות',
      'תחילת עבודה',
      'היקף משרה',
      'ימים שעבד בפועל',
      'שעות שעבד בפועל',
      'ערך שעת עבודה רגילה',
      'סה"כ תשלומים (ברוטו)',
      'סה"כ ניכויים',
      'שכר נטו לתשלום',
      'הפרשות המעסיק (שאינן משולמות לעובד)',
      'נתונים מצטברים מתחילת השנה',
      'חופשה',
      'מחלה',
      'נקודות זיכוי',
      'שיעור מס שולי',
      'אמצעי תשלום',
      'שכר מינימום לתקופה',
    ]) {
      expect(drawn).toContain(label);
    }
    expect(drawn).toContain('13,596.00');
    expect(drawn).toContain('הפרשי שכר (עבור 02/2026)');
    expect(payslipTotalDeductions(examplePayslip)).toBe(10_603.45);
  });

  it('rejects a gross or net that does not add up', async () => {
    const data: PayslipData = { ...examplePayslip, grossPay: 1, netPay: 2 };
    const error = await rejection(renderPayslip(data));
    expect(error.issues.map(issue => issue.path)).toEqual(['grossPay', 'netPay']);
  });
});

describe('renderForm126Summary', () => {
  it('renders a valid PDF with the file totals', async () => {
    const pdf = await parse(await renderForm126Summary(exampleForm126, { creationDate }));
    expect(pdf.getPageCount()).toBe(1);
    const drawn = await texts(buildForm126Summary(exampleForm126));
    expect(drawn).toContain('399,450');
    expect(drawn).toContain('42,660');
  });
});

describe('errors', () => {
  it('collects every issue with its path', () => {
    const error = errorOf(() => {
      throw new PayrollFormValidationError('test', [
        { path: 'a', message: 'is required' },
        { path: 'b', message: 'must be YYYY-MM' },
      ]);
    });
    expect(error.message).toBe(
      'Invalid test input (2 issues):\n- a: is required\n- b: must be YYYY-MM',
    );
  });
});
