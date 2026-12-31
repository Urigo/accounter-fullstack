/**
 * Every box is where the official form asks for its value. The boxes are looked up from the words
 * the blank PDF itself prints (a label above, an answer beside a tick box, a column's heading), so a
 * box that was measured wrong, or swapped with another, fails here. What a filled form shows cannot
 * tell: a value in the wrong box still reads back as itself.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { FormBox } from '@accounter/tax-form-pdf';
import { readText } from '@accounter/tax-form-pdf/read-back';
import { form1214Boxes } from '../../src/official-form/boxes.js';
import { official1214Years } from '../../src/official-form/index.js';
import { officialForm } from './templates.js';

interface Printed {
  page: number;
  /** In reading order, as `squeeze` leaves it */
  text: string;
  x0: number;
  x1: number;
  baseline: number;
}

const HEBREW = /[א-ת]/;
/** Without spaces, as the form spaces out the letters of some labels, and with one kind of quote */
const squeeze = (text: string): string => text.replaceAll(/\s/g, '').replaceAll(/[“”״]/g, '"');

async function printedText(template: Uint8Array): Promise<Printed[]> {
  return (await readText(pdfjs, template)).map(({ page, text, x, width, baseline }) => ({
    page,
    text: squeeze(HEBREW.test(text) ? [...text].reverse().join('') : text),
    x0: x,
    x1: x + width,
    baseline,
  }));
}

/** The label printed over the box: the words right above it, from right to left */
function labelAbove(printed: readonly Printed[], box: FormBox): string {
  return printed
    .filter(
      piece =>
        piece.page === box.page &&
        piece.baseline > box.top - 5 &&
        piece.baseline < box.top + 0.5 &&
        piece.x1 > box.x0 &&
        piece.x0 < box.x1,
    )
    .sort((a, b) => b.x0 - a.x0)
    .map(({ text }) => text)
    .join('');
}

/** A field's own box, by the label over it */
const LABELS: Readonly<Record<string, string>> = {
  'declarations.familyCompany.representativeFileNumber': 'מספר תיק הנישום המייצג',
  'company.fileNumber': 'מספר תיק',
  'company.registeredName': 'השם הרשום',
  'company.withholdingFileNumber': 'מספר תיק ניכויים',
  'company.vatFileNumber': 'מספר עוסק במע"מ',
  'company.occupationDescription': 'תיאור העיסוק של החברה',
  'company.mailingAddress': 'כתובת למשלוח דואר )כולל מיקוד(',
  'company.businessAddress': 'כתובת העסק',
  'company.booksAddress': 'כתובת בה מוחזקת מערכת החשבונות',
  'company.email': 'כתובת דואר אלקטרוני של מורשה חתימה',
  'company.phone.number': 'מספר טלפון נייד של מורשה חתימה',
  'company.fax.number': 'מספר טלפון/פקס',
  'preparer.officeName': 'שם המשרד המסייע',
  'preparer.contactName': 'שם איש קשר במשרד',
  'preparer.name': 'שם המסייע/ת',
  'preparer.profession': 'מקצוע',
  'preparer.licensedDealerNumber': 'מספר עוסק מורשה',
  'preparer.address': 'כתובת )כולל מיקוד(',
  'preparer.phone.number': 'מספר טלפון',
};

/** Labels the 2024 edition words otherwise */
const LABELS_2024: Readonly<Record<string, string>> = {
  ...LABELS,
  'company.email': 'כתובת דואר אלקטרוני',
  'company.phone.number': 'מספר טלפון',
};

/** An area code is written in the left end of the number's cell */
const PREFIXES: Readonly<Record<string, string>> = {
  'company.phone.prefix': 'company.phone.number',
  'company.fax.prefix': 'company.fax.number',
  'preparer.phone.prefix': 'preparer.phone.number',
};

/** Boxes with a word on their right, in the row of the words given with it */
const BESIDE: Readonly<Record<string, readonly [word: string, under: string]>> = {
  'otherTaxableIncome.source': ['מקור', 'הכנסה חייבת אחרת בארץ'],
  'otherTaxableIncome.amount': ['סכום', 'הכנסה חייבת אחרת בארץ'],
  'otherTaxableIncome.ratePercent': ['שיעור', 'הכנסה חייבת אחרת בארץ'],
  'attachments.donationReceiptsCount': ['מצורפים', 'תרומות לפי ס'],
  'attachments.withholdingCertificatesCount': ['מצורפים', 'מס הכנסה שנוכה במקור מהחברה'],
};

/** Boxes on a line of underscores: the words before the line, and those after it */
const ON_A_LINE: Readonly<Record<string, readonly [string, string | null]>> = {
  'qualifyingCompany.israeliPurchaseAmount': ['בחברה ישראלית', 'בחברה זרה'],
  'qualifyingCompany.foreignPurchaseAmount': ['בחברה זרה', null],
  'qualifyingCompany.amortizationAmount': ['סכום ההפחתה', null],
};

const REPORTED_POSITION = 'declarations.reportablePositions[0]';

/** A question with a box for yes and one for no: words of the question, in either edition */
const QUESTIONS: Readonly<Record<string, string>> = {
  'declarations.form6111Obligation': 'המחזור מכלל העסקים',
  'declarations.hasTaxPlanningAction': 'קיימת פעולה שהיא תכנון מס',
  'declarations.partOfMultinationalGroup': 'חלק מקבוצה רב לאומית',
  'declarations.directorsReceivedOpinion': 'החברה קיבלה',
  'declarations.tookReportablePosition': 'החברה נקטה בעמדה',
  'declarations.hadRelatedPartyTransactions': 'עסקאות עם צדדים קשורים',
  'declarations.controlsBodyOfPersons': 'החברה בעלת שליטה בחבר בני אדם',
  'declarations.holdsRightsInBodyOfPersons': 'החברה בעלת זכויות בחבר בני אדם',
  'declarations.appliesAccountingStandards': 'תקני דיווח בינלאומיים',
  'declarations.requestsAdvancePayments': 'החברה דורשת מקדמות',
  'declarations.hasBuildingIncome': 'חברה שיש לה הכנסות מבנין',
  'declarations.fewMembersCompany62A': 'חברת מעטים',
  'declarations.undistributedProfitsSection6Applies': 'רווחים לא מחולקים',
  'qualifyingCompany.purchased': 'רכישה של ”חברה מזכה“ בהתאם',
  'qualifyingCompany.amortizationClaimed': 'החברה הפחיתה בגין רכישה',
};

/** A statement with a box beside it, by the value that ticks it: words of its first line */
const STATEMENTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'declarations.financialStatementsAttached': { 1: 'צורפו לדוח דוחות כספיים' },
  'declarations.familyCompany.isFamilyCompany': { 1: 'החברה היא חברה משפחתית' },
  'declarations.isHouseCompany': { 1: 'החברה היא "חברת בית"' },
  'declarations.fewMembersCompany62A': { 1: 'חברת מעטים' },
  'declarations.form1343Attached': { 1: 'הוגש טופס 1343' },
  'declarations.form1344Attached': { 1: 'הוגש טופס 1344' },
  'declarations.consolidatedReport': {
    1: 'זה מאוחד לפי סעיף',
    2: 'החברה מאחדת את הדו"ח עם חברת האם',
  },
  'declarations.claimsCapitalInvestmentLawBenefits': { 1: 'נתבעות הטבות לפי חוק לעידוד השקעות' },
  'declarations.dividendDistributed': { 1: 'חולק דיבידנד בשנת המס' },
  'declarations.specialYear.marked': { 1: 'אושרה לחברה שנת מס מיוחדת' },
  'declarations.foreignInvestors': { 1: 'החברה היא חברת משקיעי חוץ' },
  'declarations.partnerInPartnership': { 1: 'התאגיד שותף בשותפות' },
  'declarations.isKibbutz': { 1: 'קיבוץ - יש לצרף טופס' },
  'declarations.isTrustBeneficiary': { 1: 'החברה היא נהנה בנאמנות' },
  'declarations.nonDeductibleSalaryExpenses': { 1: 'קיימות הוצאות שכר שלא מותרות' },
};

/** Words of the row a date is written in, between the two slashes it prints */
const DATES: Readonly<Record<string, string>> = {
  'declarations.beneficiaryEnterprise.noticeDate': 'מודיעה בזאת/הודיעה ביום',
  'declarations.specialYear.balanceSheetDate': 'תאריך המאזן:',
};

/** The headings of parts ג and ד, by column: a word printed over that column and no other */
const RELATED_COMPANY_COLUMNS: Readonly<Record<string, string>> = {
  companyName: 'החברה',
  companyFileNumber: 'מספר תיק החברה',
  relationType: 'סוג הקשר',
  assessingOfficeCode: 'משרד השומה בו מתנהל תיק החברה',
};
const SHAREHOLDER_COLUMNS: Readonly<Record<string, string>> = {
  idNumber: 'מספר זהות/תיק',
  fullName: 'שם מלא',
  isControllingShareholder: 'שליטה',
  dividendRightsPercent: 'לדיבידנד',
  votingRightsPercent: 'הצבעה',
  otherRightsPercent: 'אחרות',
  isMaterialShareholder: 'מהותי',
  salaryMonths1To9: 'ינואר-ספטמבר',
  salaryMonths10To12: 'אוקטובר-דצמבר',
  otherPayments: 'תשלומים אחרים',
};

const sorted = (keys: Iterable<string>): string[] => [...keys].sort();

for (const year of official1214Years()) {
  const printed = await printedText(await officialForm(year));
  const boxes = form1214Boxes(year)!;

  it(`${year}: every box of the map is looked up below`, () => {
    expect(sorted(Object.keys(boxes.fields))).toEqual(
      sorted([
        ...Object.keys(LABELS),
        ...Object.keys(PREFIXES),
        ...Object.keys(BESIDE),
        ...Object.keys(ON_A_LINE),
        REPORTED_POSITION,
      ]),
    );
    for (const [key, ticks] of Object.entries(boxes.ticks)) {
      expect(key in QUESTIONS || key in STATEMENTS, key).toBe(true);
      expect(ticks.length, key).toBeGreaterThan(0);
    }
    expect(sorted(Object.keys(boxes.dates))).toEqual(sorted(Object.keys(DATES)));
    for (const row of boxes.relatedCompanyRows) {
      expect(sorted(Object.keys(row))).toEqual(sorted(Object.keys(RELATED_COMPANY_COLUMNS)));
    }
    for (const row of boxes.shareholderRows) {
      expect(sorted(Object.keys(row))).toEqual(sorted(Object.keys(SHAREHOLDER_COLUMNS)));
    }
  });

  describe(`the boxes of ${year}, by what the official form prints`, () => {
    /** The only piece of a page with these words */
    const find = (page: number, words: string): Printed => {
      const found = printed.filter(
        piece => piece.page === page && piece.text.includes(squeeze(words)),
      );
      expect(found.length, `"${words}" is printed once on page ${page}`).toBe(1);
      return found[0]!;
    };
    /** The words that start right after a box, reading from right to left */
    const after = (box: FormBox, baseline: number): Printed[] =>
      printed.filter(
        piece =>
          piece.page === box.page &&
          Math.abs(piece.baseline - baseline) < 3 &&
          piece.x1 < box.x0 + 2 &&
          piece.x1 > box.x0 - 8,
      );

    /** The rest of a line of page 1 from its first words on, within their column */
    const lineFrom = (first: Printed): string =>
      printed
        .filter(
          piece =>
            piece.page === 1 &&
            Math.abs(piece.baseline - first.baseline) < 1 &&
            piece.x1 <= first.x1 &&
            piece.x0 > (first.x1 > 250 ? 250 : 0),
        )
        .sort((a, b) => b.x0 - a.x0)
        .map(({ text }) => text)
        .join('');

    it.each(Object.entries(year === 2024 ? LABELS_2024 : LABELS))(
      '%s is under its label',
      (key, label) => {
        expect(labelAbove(printed, boxes.fields[key]!)).toBe(squeeze(label));
      },
    );

    it('the withholding file number continues the 9 that the form prints', () => {
      const box = boxes.fields['company.withholdingFileNumber']!;
      const nine = printed.filter(
        ({ page, text, baseline }) =>
          page === 1 && text === '9' && baseline > box.top && baseline < box.bottom,
      );
      expect(nine).toHaveLength(1);
      expect(box.x0 - nine[0]!.x1).toBeGreaterThan(0);
      expect(box.x0 - nine[0]!.x1).toBeLessThan(8);
    });

    it.each(Object.entries(PREFIXES))('%s is left of its number', (key, number) => {
      const prefix = boxes.fields[key]!;
      const rest = boxes.fields[number]!;
      expect([prefix.top, prefix.bottom]).toEqual([rest.top, rest.bottom]);
      expect(prefix.x1).toBeLessThanOrEqual(rest.x0);
      expect(rest.x0 - prefix.x1).toBeLessThan(2);
    });

    it('the bank account is in the cells of its three labels', () => {
      expect(labelAbove(printed, boxes.codes['277']!)).toBe('מספרחשבון');
      expect(labelAbove(printed, boxes.branch)).toBe('סמלסניף');
      expect(labelAbove(printed, boxes.bank)).toBe('סמלבנק');
    });

    it.each(Object.entries(BESIDE))('%s is beside its word', (key, [word, under]) => {
      const box = boxes.fields[key]!;
      const row = find(2, under);
      const beside = printed.filter(
        ({ page, text, x0, baseline }) =>
          page === 2 &&
          text.endsWith(word) &&
          x0 > box.x1 - 1 &&
          x0 - box.x1 < 6 &&
          baseline > box.top &&
          baseline < box.bottom + 1.5,
      );
      expect(beside, word).toHaveLength(1);
      expect(beside[0]!.baseline).toBeGreaterThan(row.baseline - 1);
      expect(beside[0]!.baseline - row.baseline).toBeLessThan(20);
    });

    it.each(Object.entries(ON_A_LINE))('%s is on its line', (key, [before, next]) => {
      const box = boxes.fields[key]!;
      const { text, x0, x1, baseline } = find(1, before);
      // an even share of the piece's width for each character is near enough to tell lines apart
      const at = (index: number) => x1 - ((x1 - x0) * index) / text.length;
      const start = at(text.indexOf(squeeze(before)) + squeeze(before).length);
      const end = next === null ? x0 : at(text.indexOf(squeeze(next)));
      const middle = (box.x0 + box.x1) / 2;
      expect(middle).toBeLessThan(start);
      expect(middle).toBeGreaterThan(end);
      expect(baseline).toBeGreaterThan(box.top);
      expect(baseline).toBeLessThan(box.bottom);
    });

    it('the reported position is beside its label', () => {
      const box = boxes.fields[REPORTED_POSITION]!;
      const label = find(box.page, 'מס’ עמדה');
      expect(label.x0 - box.x1).toBeGreaterThan(-1);
      expect(label.x0 - box.x1).toBeLessThan(8);
      expect(label.baseline).toBeGreaterThan(box.top);
      expect(label.baseline).toBeLessThan(box.bottom + 1);
    });

    it.each(Object.entries(boxes.ticks))('%s ticks beside its words', (key, ticks) => {
      const questions = Object.entries(QUESTIONS)
        .filter(([question]) => boxes.ticks[question]?.length === 2)
        .map(([, words]) => find(1, words));
      for (const { value, box } of ticks) {
        const beside = after(box, box.top + 6.8);
        expect(beside, `${key}=${value}: words right after the box`).toHaveLength(1);
        const [words] = beside;
        const isQuestion = ticks.length === 2 && key in QUESTIONS;
        if (!isQuestion) {
          expect(lineFrom(words!), `${key}=${value}`).toContain(squeeze(STATEMENTS[key]![value]!));
          continue;
        }
        // the answer, and the question it answers: the last one printed above it in its column
        expect(words!.text, `${key}=${value}`).toMatch(value === '1' ? /^(כן|חייב)/ : /^לא/);
        const question = questions
          .filter(piece => piece.x1 > 250 === box.x0 > 250 && piece.baseline < words!.baseline + 1)
          .sort((a, b) => b.baseline - a.baseline)[0]!;
        expect(question.text, `${key}=${value}`).toContain(squeeze(QUESTIONS[key]!));
      }
    });

    it('an item that also asks yes or no has its own box beside its number', () => {
      const items = Object.entries(boxes.ticks).flatMap(([key, ticks]) =>
        ticks.flatMap(({ value, item }) => (item ? [{ key, value, item }] : [])),
      );
      expect(items.map(({ key, value }) => [key, value])).toEqual(
        year === 2024
          ? []
          : [
              ['declarations.fewMembersCompany62A', '1'],
              ['declarations.undistributedProfitsSection6Applies', '1'],
            ],
      );
      for (const { key, item } of items) {
        const words = after(item, item.top + 6.8);
        expect(words, key).toHaveLength(1);
        expect(lineFrom(words[0]!), key).toContain(squeeze(QUESTIONS[key]!));
      }
    });

    it.each(Object.entries(DATES))('%s is around the slashes of its row', (key, words) => {
      const { day, month, year: yearBox } = boxes.dates[key]!;
      const row = find(1, words);
      const slashes = printed
        .filter(
          ({ page, text, baseline }) =>
            page === 1 && text === '/' && Math.abs(baseline - row.baseline) < 1,
        )
        .sort((a, b) => a.x0 - b.x0);
      expect(slashes).toHaveLength(2);
      const [first, second] = slashes as [Printed, Printed];
      const centre = ({ x0, x1 }: FormBox) => (x0 + x1) / 2;
      expect(centre(day)).toBeLessThan(first.x0);
      expect(centre(month)).toBeGreaterThan(first.x1);
      expect(centre(month)).toBeLessThan(second.x0);
      expect(centre(yearBox)).toBeGreaterThan(second.x1);
      for (const box of [day, month, yearBox]) {
        expect(row.baseline).toBeGreaterThan(box.top);
        expect(row.baseline).toBeLessThan(box.bottom);
      }
    });

    it.each([
      [
        'ג',
        boxes.relatedCompanyRows,
        RELATED_COMPANY_COLUMNS,
        'משרד השומה בו מתנהל',
        'ד. פרטים על בעלי מניות',
      ],
      [
        'ד',
        boxes.shareholderRows,
        SHAREHOLDER_COLUMNS,
        'אוקטובר-דצמבר',
        'נא לרשום קודם את בעלי המניות',
      ],
    ] as const)(
      'part %s: rows between its heading and what follows',
      (_, rows, columns, head, next) => {
        const heading = find(1, head).baseline;
        const end = find(1, next).baseline;
        for (const [column, words] of Object.entries(columns)) {
          const box = rows[0]![column]!;
          const over = printed
            .filter(
              ({ page, x0, x1, baseline }) =>
                page === 1 &&
                baseline > heading - 14 &&
                baseline < heading + 2 &&
                (x0 + x1) / 2 > box.x0 &&
                (x0 + x1) / 2 < box.x1,
            )
            .sort((a, b) => a.baseline - b.baseline || b.x0 - a.x0)
            .map(({ text }) => text)
            .join('');
          expect(over, column).toContain(squeeze(words));
          for (const row of rows) {
            expect([row[column]!.x0, row[column]!.x1], column).toEqual([box.x0, box.x1]);
          }
        }
        // the rows fill the space: a row more, a row less or half a row off would not
        const first = Object.values(rows[0]!)[0]!;
        const last = Object.values(rows.at(-1)!)[0]!;
        expect(first.top).toBeGreaterThan(heading);
        expect(first.top - heading).toBeLessThan(8);
        expect(last.bottom).toBeLessThan(end - 4);
        expect(end - last.bottom).toBeLessThan(10);
        for (const [index, row] of rows.entries()) {
          const tops = new Set(Object.values(row).map(({ top }) => top));
          expect(tops.size).toBe(1);
          if (index > 0) {
            const step = [...tops][0]! - Object.values(rows[index - 1]!)[0]!.top;
            expect(step).toBeGreaterThan(16);
            expect(step).toBeLessThan(18);
          }
        }
      },
    );

    it('the first signatory is over the words "full name"', () => {
      const under = printed.filter(
        ({ page, text, baseline }) =>
          page === 1 && text === 'שםמלא' && baseline > boxes.signatory.bottom,
      );
      expect(under).toHaveLength(1);
      const [name] = under;
      expect(name!.baseline - boxes.signatory.bottom).toBeLessThan(10);
      expect(name!.x0).toBeGreaterThan(boxes.signatory.x0);
      expect(name!.x1).toBeLessThan(boxes.signatory.x1);
    });

    it.each(boxes.pageFileNumbers.map(box => [box.page, box] as const))(
      'the file number on page %i is beside its label',
      (page, box) => {
        const beside = printed.filter(
          ({ page: on, text, x0, baseline }) =>
            on === page &&
            /תיק:?$/.test(text) &&
            x0 > box.x1 - 1 &&
            x0 - box.x1 < 8 &&
            baseline > box.top &&
            baseline < box.bottom + 1,
        );
        expect(beside).toHaveLength(1);
      },
    );

    it.each(Object.keys(boxes.codes))('code %s is printed right next to its box', code => {
      const box = boxes.codes[code]!;
      const beside = printed.filter(
        ({ page, text, x0, baseline }) =>
          page === box.page &&
          text.startsWith(code) &&
          Math.abs(x0 - box.x1) < 12 &&
          baseline > box.top - 3 &&
          baseline < box.bottom + 3,
      );
      expect(beside).toHaveLength(1);
    });
  });
}
