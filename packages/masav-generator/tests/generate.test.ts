import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  generateMasavCreditFile,
  isValidIsraeliId,
  MasavValidationError,
  type MasavCreditFileInput,
  type MasavPayment,
  type MasavTextEncoding,
} from '../src/index.js';

// Every name, ID, account and code here is made up. The repo is public: never put real ones in.
const institution = { institutionCode: '12345678', senderCode: '12345', name: 'ACME PAYROLL LTD' };

/** The input behind `fixtures/salary-run.msv`, given out of the spec's sort order on purpose. */
const salaryRun: MasavCreditFileInput = {
  institution,
  paymentDate: '2027-01-10',
  creationDate: '2027-01-07',
  payments: [
    {
      beneficiaryName: 'Dana Levi',
      beneficiaryId: '18',
      bankCode: '12',
      branchCode: '600',
      accountNumber: '123456',
      amountAgorot: 1_234_567,
      reference: '1001',
      periodFrom: '2026-12',
      periodTo: '2026-12',
    },
    {
      beneficiaryName: 'Noa Mizrahi-Shapiro',
      beneficiaryId: '000000034',
      bankCode: '20',
      branchCode: '4',
      accountNumber: '98765',
      amountAgorot: 99,
    },
    {
      beneficiaryName: 'Avi Cohen',
      beneficiaryId: '26',
      bankCode: '10',
      branchCode: '912',
      accountNumber: '7654321',
      amountAgorot: 850_000,
      reference: '1002',
      periodFrom: '2026-12',
      periodTo: '2026-12',
    },
  ],
};

const fixture = readFileSync(new URL('./fixtures/salary-run.msv', import.meta.url));

/** 1-based START and LENGTH, as the spec tables give them. */
const field = (line: string, start: number, length: number) =>
  line.slice(start - 1, start - 1 + length);

function withPayment(overrides: Partial<MasavPayment>): MasavCreditFileInput {
  return { ...salaryRun, payments: [{ ...salaryRun.payments[0]!, ...overrides }] };
}

function issuesOf(input: MasavCreditFileInput) {
  try {
    generateMasavCreditFile(input);
  } catch (error) {
    expect(error).toBeInstanceOf(MasavValidationError);
    return (error as MasavValidationError).issues;
  }
  throw new Error('expected a MasavValidationError');
}

describe('generateMasavCreditFile', () => {
  it('writes the fixture byte for byte', () => {
    const file = generateMasavCreditFile(salaryRun);
    expect(Buffer.from(file.bytes).equals(fixture)).toBe(true);
    expect(file.paymentCount).toBe(3);
    expect(file.totalAgorot).toBe(2_084_666);
    expect(file.warnings).toEqual([]);
  });

  it('is deterministic', () => {
    expect(generateMasavCreditFile(salaryRun).bytes).toEqual(
      generateMasavCreditFile(salaryRun).bytes,
    );
  });

  describe('the fixture, read by the spec positions', () => {
    const lines = fixture.toString('latin1').split('\r\n');
    const [header, avi, dana, noa, total, end, afterLast] = lines as [string, ...string[]];

    it('has 128-character records, each followed by CR LF', () => {
      expect(fixture.length).toBe(6 * 130);
      expect(afterLast).toBe('');
      for (const line of lines.slice(0, 6)) {
        expect(line).toHaveLength(128);
      }
    });

    it('header record (3.1)', () => {
      expect(field(header, 1, 1)).toBe('K');
      expect(field(header, 2, 8)).toBe('12345678');
      expect(field(header, 10, 2)).toBe('00');
      expect(field(header, 12, 6)).toBe('270110');
      expect(field(header, 18, 1)).toBe('0');
      expect(field(header, 19, 3)).toBe('001');
      expect(field(header, 22, 1)).toBe('0');
      expect(field(header, 23, 6)).toBe('270107');
      expect(field(header, 29, 5)).toBe('12345');
      expect(field(header, 34, 6)).toBe('000000');
      expect(field(header, 40, 30)).toBe('ACME PAYROLL LTD'.padStart(30));
      expect(field(header, 70, 56).trim()).toBe('');
      expect(field(header, 126, 3)).toBe('KOT');
    });

    it('movement records (3.2), sorted by bank, branch and account (2.2)', () => {
      expect([avi, dana, noa].map(line => field(line!, 18, 2))).toEqual(['10', '12', '20']);
      const line = dana!;
      expect(field(line, 1, 1)).toBe('1');
      expect(field(line, 2, 8)).toBe('12345678');
      expect(field(line, 10, 2)).toBe('00');
      expect(field(line, 12, 6)).toBe('000000');
      expect(field(line, 18, 2)).toBe('12');
      expect(field(line, 20, 3)).toBe('600');
      expect(field(line, 23, 4)).toBe('0000');
      expect(field(line, 27, 9)).toBe('000123456');
      expect(field(line, 36, 1)).toBe('0');
      expect(field(line, 37, 9)).toBe('000000018');
      expect(field(line, 46, 16)).toBe('Dana Levi       ');
      expect(field(line, 62, 13)).toBe('0000001234567');
      expect(field(line, 75, 20)).toBe('00000000000000001001');
      expect(field(line, 95, 8)).toBe('26122612');
      expect(field(line, 103, 3)).toBe('000');
      expect(field(line, 106, 3)).toBe('006');
      expect(field(line, 109, 18)).toBe('0'.repeat(18));
      expect(field(line, 127, 2)).toBe('  ');

      expect(field(noa!, 20, 3)).toBe('004');
      expect(field(noa!, 46, 16)).toBe('Noa Mizrahi-Shap');
      expect(field(noa!, 62, 13)).toBe('0000000000099');
      expect(field(noa!, 75, 20)).toBe('0'.repeat(20));
      expect(field(noa!, 95, 8)).toBe('00000000');
    });

    it('total record (3.3) balances the movements (2.3)', () => {
      expect(field(total!, 1, 1)).toBe('5');
      expect(field(total!, 2, 8)).toBe('12345678');
      expect(field(total!, 10, 2)).toBe('00');
      expect(field(total!, 12, 6)).toBe('270110');
      expect(field(total!, 18, 1)).toBe('0');
      expect(field(total!, 19, 3)).toBe('001');
      const sum = [avi, dana, noa].reduce((acc, line) => acc + Number(field(line!, 62, 13)), 0);
      expect(Number(field(total!, 22, 15))).toBe(sum);
      expect(field(total!, 37, 15)).toBe('0'.repeat(15));
      expect(Number(field(total!, 52, 7))).toBe(3);
      expect(field(total!, 59, 7)).toBe('0'.repeat(7));
      expect(field(total!, 66, 63).trim()).toBe('');
    });

    it('closes with a record of nines (2.4.2)', () => {
      expect(end).toBe('9'.repeat(128));
    });
  });

  describe('Hebrew', () => {
    const hebrew = generateMasavCreditFile({
      ...salaryRun,
      institution: { ...institution, name: 'חברה לדוגמה בע"מ' },
      payments: [{ ...salaryRun.payments[0]!, beneficiaryName: 'דנה לוי' }],
    });

    it('stores names in visual order', () => {
      expect(field(hebrew.records[1]!, 46, 16)).toBe('יול הנד         ');
      expect(field(hebrew.records[0]!, 40, 30)).toBe('מ"עב המגודל הרבח'.padStart(30));
    });

    it('encodes Hebrew letters as CP862 (א = 0x80 … ת = 0x9A)', () => {
      const nameStart = 130 + 45; // second record, field 11
      expect([...hebrew.bytes.slice(nameStart, nameStart + 7)]).toEqual([
        0x89, // י
        0x85, // ו
        0x8c, // ל
        0x20,
        0x84, // ה
        0x90, // נ
        0x83, // ד
      ]);
      expect(hebrew.bytes.length).toBe(4 * 130);
    });

    it('keeps digits and Latin runs in their own order', () => {
      const file = generateMasavCreditFile(withPayment({ beneficiaryName: 'כהן ACME 12' }));
      expect(field(file.records[1]!, 46, 16).trimEnd()).toBe('12 ACME ןהכ');
    });

    it('strips points and maps geresh, gershayim and maqaf to ASCII', () => {
      const file = generateMasavCreditFile(withPayment({ beneficiaryName: 'שָׁ׳לוֹם־בַּר' }));
      expect(field(file.records[1]!, 46, 16).trimEnd()).toBe("רב-םול'ש");
    });

    it('cuts long names to 16 characters before reordering them', () => {
      const file = generateMasavCreditFile(withPayment({ beneficiaryName: 'אבגדהוזחטיכלמנסעפצ' }));
      expect(field(file.records[1]!, 46, 16)).toBe('עסנמלכיטחזוהדגבא');
    });
  });

  describe('the text encoding', () => {
    const nameStart = 130 + 45; // second record, field 11
    const written = (beneficiaryName: string, textEncoding: MasavTextEncoding) => {
      const file = generateMasavCreditFile({ ...withPayment({ beneficiaryName }), textEncoding });
      return {
        file,
        name: Buffer.from(file.bytes.slice(nameStart, nameStart + 16)).toString('latin1'),
      };
    };

    // Both names are as NetSuite's Israeli localization writes them, with its default encoding.
    it('writes the old 7-bit code reversed, with the blanks before the name', () => {
      expect(written('אבגדהוזחטיךכלםמן', 'MASAV_7BIT').name).toBe('ONMLKJIHGFEDCBA&');
      expect(written('נסעףפץצקרשת', 'MASAV_7BIT').name).toBe('     ZYXWVUTSRQP');
    });

    it('writes Windows-1255 in reading order, with the blanks before the name', () => {
      const { file, name } = written('קפה 12', 'WINDOWS_1255');
      expect(name).toBe(`${' '.repeat(10)}\u00f7\u00f4\u00e4 12`);
      expect(new TextDecoder('windows-1255').decode(file.bytes)).toBe(
        file.records.map(record => `${record}\r\n`).join(''),
      );
      expect(file.bytes).toHaveLength(4 * 130);
    });

    it('writes UTF-8 in reading order, where a Hebrew letter takes two bytes', () => {
      const { file } = written('קפה 12', 'UTF_8');
      expect(field(file.records[1]!, 46, 16)).toBe('קפה 12'.padStart(16));
      expect(new TextDecoder().decode(file.bytes)).toBe(
        file.records.map(record => `${record}\r\n`).join(''),
      );
      expect(file.bytes).toHaveLength(4 * 130 + 3);
    });

    it('arranges the name of the institution the same way', () => {
      const header = (textEncoding: MasavTextEncoding) =>
        field(
          generateMasavCreditFile({
            ...salaryRun,
            institution: { ...institution, name: 'חברה 12' },
            textEncoding,
          }).records[0]!,
          40,
          30,
        );
      expect(header('MASAV_7BIT')).toBe('12 הרבח'.padStart(30));
      expect(header('WINDOWS_1255')).toBe('חברה 12'.padStart(30));
    });

    it('changes nothing but the names', () => {
      const [first, ...others] = (['CP862', 'MASAV_7BIT', 'WINDOWS_1255', 'UTF_8'] as const).map(
        encoding =>
          written('דנה', encoding).file.records.map(record => record.replaceAll(/[א-ת ]/g, '')),
      );
      for (const other of others) {
        expect(other).toEqual(first);
      }
    });

    it('is CP862 when none is chosen', () => {
      const input = withPayment({ beneficiaryName: 'דנה לוי' });
      expect(generateMasavCreditFile(input).bytes).toEqual(written('דנה לוי', 'CP862').file.bytes);
    });
  });

  describe('validation', () => {
    it('reports every problem at once, with its path', () => {
      const issues = issuesOf({
        institution: { institutionCode: '1234', senderCode: 'abcde', name: '' },
        paymentDate: '2027-02-30',
        creationDate: '27-01-01',
        serialNumber: 0,
        payments: [
          {
            beneficiaryName: 'Name €',
            beneficiaryId: '123456789',
            bankCode: '123',
            branchCode: '1234',
            accountNumber: '12-345',
            amountAgorot: 12.5,
            reference: 'EMP-1',
            periodFrom: '2026-13',
          },
        ],
      });
      expect(issues.map(issue => issue.path)).toEqual([
        'institution.institutionCode',
        'institution.senderCode',
        'institution.name',
        'paymentDate',
        'creationDate',
        'serialNumber',
        'payments[0].beneficiaryName',
        'payments[0].beneficiaryId',
        'payments[0].amountAgorot',
        'payments[0].reference',
        'payments[0].periodTo',
        'payments[0].bankCode',
        'payments[0].branchCode',
        'payments[0].accountNumber',
      ]);
    });

    it.each([
      ['zero', 0],
      ['negative', -100],
      ['more than 13 digits', 10 ** 13],
      ['not an integer', 100.5],
    ])('rejects an amount that is %s', (_, amountAgorot) => {
      expect(issuesOf(withPayment({ amountAgorot })).map(issue => issue.path)).toEqual([
        'payments[0].amountAgorot',
      ]);
    });

    it('accepts the largest 13-digit amount', () => {
      const file = generateMasavCreditFile(withPayment({ amountAgorot: 10 ** 13 - 1 }));
      expect(field(file.records[1]!, 62, 13)).toBe('9'.repeat(13));
    });

    it('rejects a payment period that ends before it starts', () => {
      expect(issuesOf(withPayment({ periodFrom: '2026-12', periodTo: '2026-11' }))).toEqual([
        { path: 'payments[0].periodTo', message: 'must not be before periodFrom' },
      ]);
    });

    it('rejects a creation date after the payment date', () => {
      expect(
        issuesOf({ ...salaryRun, paymentDate: '2027-01-10', creationDate: '2027-01-11' }),
      ).toEqual([{ path: 'creationDate', message: 'must not be after paymentDate' }]);
    });

    it('rejects an institution name longer than 30 characters', () => {
      expect(
        issuesOf({ ...salaryRun, institution: { ...institution, name: 'X'.repeat(31) } }),
      ).toEqual([{ path: 'institution.name', message: 'must be at most 30 characters, got 31' }]);
    });

    it('rejects an empty payment list', () => {
      expect(issuesOf({ ...salaryRun, payments: [] })).toEqual([
        { path: 'payments', message: 'must hold at least one payment' },
      ]);
    });

    it('warns about two payments to the same account', () => {
      const file = generateMasavCreditFile({
        ...salaryRun,
        payments: [salaryRun.payments[0]!, { ...salaryRun.payments[0]!, reference: '1003' }],
      });
      expect(file.warnings).toEqual([
        { path: 'payments[1]', message: 'pays the same account as payments[0]' },
      ]);
    });

    it('writes a custom serial number in the header and total records', () => {
      const file = generateMasavCreditFile({ ...salaryRun, serialNumber: 7 });
      expect(field(file.records[0]!, 19, 3)).toBe('007');
      expect(field(file.records.at(-2)!, 19, 3)).toBe('007');
    });
  });
});

describe('isValidIsraeliId', () => {
  it.each(['18', '000000018', '26', '34', '123456782'])('accepts %s', id => {
    expect(isValidIsraeliId(id)).toBe(true);
  });

  it.each(['19', '123456789', '000000000', '1234567890', '12a'])('rejects %s', id => {
    expect(isValidIsraeliId(id)).toBe(false);
  });
});
