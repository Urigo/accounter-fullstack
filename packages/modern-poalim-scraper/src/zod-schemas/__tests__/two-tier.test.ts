import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  issueLines,
  MAX_ISSUE_LINES,
  parseTwoTier,
  summariseLines,
  validateTwoTier,
} from '../two-tier.js';

const describeIssues = (issues: Parameters<typeof issueLines>[0], prefix?: PropertyKey[]) =>
  summariseLines(issueLines(issues, prefix));

const strict = z.strictObject({
  Rows: z.array(z.strictObject({ Key: z.string(), Price: z.number(), Note: z.string() })),
});
const core = z.looseObject({
  Rows: z.array(z.looseObject({ Key: z.string(), Price: z.number() })),
});

const row = { Key: '99000001', Price: 100, Note: 'demo' };

describe('issueLines', () => {
  describe('with the parsed value, a closed-set field says what was received', () => {
    const schema = z.object({
      eventActivityTypeCode: z.union([z.literal(1), z.literal(2)]),
      lines: z.array(z.object({ swiftTransferAttributeCode: z.enum([':20:']) })),
      statusDesc: z.literal('בוצעה'),
      accountNumber: z.union([z.literal(1), z.literal(2)]),
      free: z.enum(['A']),
      currentBalance: z.literal(0),
      validityDate: z.literal(0),
      reasonCode: z.literal(0),
      noteType: z.enum(['A']),
      balanceInteger: z.object({ currentBalance: z.literal(0), exchangeRateCode: z.literal(0) }),
      notACode: z.object({ originalEventKey: z.literal(0) }),
    });
    const raw = {
      eventActivityTypeCode: 3,
      lines: [{ swiftTransferAttributeCode: ':56A:' }],
      statusDesc: 'סטטוס חדש לגמרי',
      accountNumber: 600_100_000,
      free: 'some free text',
      currentBalance: 4321.5,
      validityDate: 20_261_211,
      reasonCode: 123_456,
      noteType: '2026-12-11',
      balanceInteger: { currentBalance: 4000, exchangeRateCode: 4000 },
      notACode: { originalEventKey: 123 },
    };
    const lines = (root?: unknown) => {
      const result = schema.safeParse(raw);
      return result.success ? [] : issueLines(result.error.issues, [], root);
    };

    it('appends a received code and SWIFT tag', () => {
      expect(lines(raw)).toEqual(
        expect.arrayContaining([
          'eventActivityTypeCode: Invalid input (got 3)',
          'lines[0].swiftTransferAttributeCode: Invalid input: expected ":20:" (got ":56A:")',
        ]),
      );
    });

    it('never appends free text or the value of a field that identifies an account', () => {
      const text = lines(raw).join('\n');

      expect(text).not.toContain('סטטוס');
      expect(text).not.toContain('600100000');
      expect(text).not.toContain('some free text');
    });

    it('never appends an amount or a date, even where a schema pins it to a literal', () => {
      const shown = lines(raw);

      expect(shown).toEqual(
        expect.arrayContaining([
          'currentBalance: Invalid input: expected 0',
          'validityDate: Invalid input: expected 0',
        ]),
      );
      expect(shown.join('\n')).not.toContain('4321');
      expect(shown.join('\n')).not.toContain('20261211');
    });

    // Each guard on its own: a value that reads as a code, on a field one guard alone stops
    it('never appends a value on a field named as an amount, even a small integer', () => {
      // `exchangeRateCode` is named as a code: only the hidden-name list stops it
      expect(lines(raw)).toEqual(
        expect.arrayContaining([
          'balanceInteger.currentBalance: Invalid input: expected 0',
          'balanceInteger.exchangeRateCode: Invalid input: expected 0',
        ]),
      );
    });

    it('never appends a value on a field not named as a code, even a small integer', () => {
      // `originalEventKey` is named as nothing hidden: only the code-name gate stops it
      expect(lines(raw)).toContain('notACode.originalEventKey: Invalid input: expected 0');
    });

    it('appends only a value that reads as a code, on a field named as a code', () => {
      const shown = lines(raw);

      expect(shown).toEqual(
        expect.arrayContaining([
          'reasonCode: Invalid input: expected 0',
          'noteType: Invalid input: expected "A"',
          'free: Invalid input: expected "A"',
        ]),
      );
    });

    it('appends nothing without the parsed value', () => {
      expect(lines()).toContain('eventActivityTypeCode: Invalid input');
    });
  });

  it('writes the path the way a reader would, with the message', () => {
    const result = strict.safeParse({ Rows: [row, { ...row, Price: '100' }] });
    expect(result.success).toBe(false);
    expect(describeIssues(result.error!.issues)).toEqual([
      'Rows[1].Price: Invalid input: expected number, received string',
    ]);
  });

  it('names each unknown key in the path', () => {
    const result = strict.safeParse({ Rows: [{ ...row, NewField: 1, Other: 2 }] });
    expect(describeIssues(result.error!.issues)).toEqual([
      'Rows[0].NewField: unrecognized key',
      'Rows[0].Other: unrecognized key',
    ]);
  });

  it('marks an issue at the top of the response', () => {
    const result = strict.safeParse('not an object');
    expect(describeIssues(result.error!.issues)).toEqual([
      '(response): Invalid input: expected object, received string',
    ]);
  });
});

describe('validateTwoTier', () => {
  it('returns the data with no errors when both schemas pass', () => {
    expect(validateTwoTier({ Rows: [row] }, strict, core)).toEqual({
      data: { Rows: [row] },
      isValid: true,
      errors: null,
    });
  });

  it('returns the core data, flagged invalid, when only the strict schema fails', () => {
    const raw = { Rows: [{ ...row, NewField: 1 }] };
    expect(validateTwoTier(raw, strict, core)).toEqual({
      data: raw,
      isValid: false,
      errors: ['Rows[0].NewField: unrecognized key'],
    });
  });

  it('returns no data when a core field fails, and reports every strict issue', () => {
    const raw = { Rows: [{ ...row, Price: '100', NewField: 1 }] };
    expect(validateTwoTier(raw, strict, core)).toEqual({
      data: null,
      isValid: false,
      errors: [
        'Rows[0].Price: Invalid input: expected number, received string',
        'Rows[0].NewField: unrecognized key',
      ],
    });
  });

  it('leaves the lines unsummarised in parseTwoTier', () => {
    const raw = { Rows: [row, row].map(r => ({ ...r, NewField: 1 })) };
    expect(parseTwoTier(raw, strict, core)).toEqual({
      data: raw,
      isValid: false,
      lines: ['Rows[0].NewField: unrecognized key', 'Rows[1].NewField: unrecognized key'],
    });
  });

  it('lists an issue both schemas report once, in parseTwoTier', () => {
    const raw = { Rows: [{ Key: '99000001', Price: 'x', Note: 'demo' }] };
    expect(parseTwoTier(raw, strict, core)).toEqual({
      data: null,
      isValid: false,
      lines: ['Rows[0].Price: Invalid input: expected number, received string'],
    });
  });

  it('adds the core issues should the strict schema miss them', () => {
    const lenient = z.unknown();
    expect(validateTwoTier({ Rows: 'x' }, lenient, core)).toEqual({
      data: null,
      isValid: false,
      errors: ['Rows: Invalid input: expected array, received string'],
    });
  });
});

describe('summariseLines', () => {
  it('collapses lines that differ only in their indices, keeping up to five, and counts them', () => {
    const result = strict.safeParse({
      Rows: [row, row, row].map(r => ({ ...r, NewField: 1 })),
    });
    expect(describeIssues(result.error!.issues)).toEqual([
      'Rows[0,1,2].NewField: unrecognized key (×3)',
    ]);
  });

  it('says [*] at a position with more than five indices', () => {
    const lines = Array.from({ length: 6 }, (_, i) => `Rows[${i}].NewField: unrecognized key`);
    expect(summariseLines(lines)).toEqual(['Rows[*].NewField: unrecognized key (×6)']);
  });

  it('keeps a shared index and lists the one position that varies', () => {
    expect(summariseLines(['A[0].B[3]: x', 'A[0].B[4]: x'])).toEqual(['A[0].B[3,4]: x (×2)']);
  });

  it('says [*] at every varying position when more than one varies, never mispairing them', () => {
    expect(summariseLines(['A[0].B[1]: x', 'A[1].B[0]: x'])).toEqual(['A[*].B[*]: x (×2)']);
    expect(summariseLines(['A[0].B[3].C[5]: x', 'A[1].B[3].C[6]: x'])).toEqual([
      'A[*].B[3].C[*]: x (×2)',
    ]);
  });

  it('keeps a line that occurs once as it is, and drops exact repeats', () => {
    expect(summariseLines(['A[1].B: x', 'A[1].B: x', 'C: y'])).toEqual(['A[1].B: x', 'C: y']);
  });

  it(`cuts the list at ${MAX_ISSUE_LINES} lines and says how many more lines and issues there were`, () => {
    const lines = [
      ...Array.from({ length: MAX_ISSUE_LINES + 6 }, (_, i) => `Field${i}: missing`),
      'Rows[0].X: missing',
      'Rows[1].X: missing',
    ];
    const summary = summariseLines(lines);
    expect(summary).toHaveLength(MAX_ISSUE_LINES + 1);
    expect(summary.at(-1)).toBe('…and 7 more lines (8 issues)');
  });

  it('cuts at a smaller limit, for callers that reserve lines of their own', () => {
    expect(summariseLines(['A: x', 'B: x', 'C: x'], 2)).toEqual([
      'A: x',
      'B: x',
      '…and 1 more line (1 issue)',
    ]);
  });

  it('does not throw on a line that already says [*], and keeps its text', () => {
    expect(summariseLines(['A[*].B[0]: x', 'A[*].B[1]: x'])).toEqual(['A[*].B[0,1]: x (×2)']);
    expect(summariseLines(['A[0]: matches /[*]/', 'A[1]: matches /[*]/'])).toEqual([
      'A[0,1]: matches /[*]/ (×2)',
    ]);
  });

  it('puts a prefix in front of every path', () => {
    const result = strict.safeParse({ Rows: [{ ...row, Price: 'x' }] });
    expect(describeIssues(result.error!.issues, ['View', 'Account'])).toEqual([
      'View.Account.Rows[0].Price: Invalid input: expected number, received string',
    ]);
  });
});
