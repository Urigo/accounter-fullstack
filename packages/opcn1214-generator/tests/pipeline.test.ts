import { runPipeline } from '../src/pipeline.js';
import { minimalInput, minimalInput2025, section6Appendices } from './fixtures/builders.js';

const OPTIONS = { today: () => '2024-06-30' };

describe('runPipeline', () => {
  it('returns the normalized report and no issues for a valid input', () => {
    const { report, issues } = runPipeline(minimalInput(), OPTIONS);
    expect(issues).toEqual([]);
    expect(report?.taxYear).toBe(2024);
    expect(report?.records.map(record => record.recordType)).toEqual(['1000', '1020']);
  });

  it('uses the layout of the tax year', () => {
    expect(runPipeline(minimalInput2025(), OPTIONS).report?.layout.taxYear).toBe(2025);
  });

  describe('year stage (struct.taxYear.unsupported)', () => {
    it('stops on an unsupported year with exactly that issue, without throwing', () => {
      // A second defect proves that nothing runs after the year stage.
      const input = { ...minimalInput({ company: { registeredName: undefined } }), taxYear: 2023 };
      expect(runPipeline(input, OPTIONS)).toEqual({
        issues: [
          {
            ruleId: 'struct.taxYear.unsupported',
            severity: 'error',
            message: 'Tax year 2023 is not supported (supported: 2024, 2025).',
            path: 'taxYear',
            value: 2023,
            expected: 'one of 2024, 2025',
          },
        ],
      });
    });

    it.each([
      ['a missing tax year', { company: {} }, 'Tax year undefined'],
      ['a string tax year', { taxYear: '2024' }, 'Tax year "2024"'],
      ['a non-object input', null, 'Tax year undefined'],
      ['a non-object input', 'report', 'Tax year undefined'],
    ])('reports %s', (_, input, shown) => {
      const { report, issues } = runPipeline(input, OPTIONS);
      expect(report).toBeUndefined();
      expect(issues).toEqual([
        expect.objectContaining({
          ruleId: 'struct.taxYear.unsupported',
          path: 'taxYear',
          message: `${shown} is not supported (supported: 2024, 2025).`,
        }),
      ]);
    });
  });

  describe('year-specific layout (SPEC §14)', () => {
    it('validates a 2025 report on the 2025 layout, without issues', () => {
      const { report, issues } = runPipeline(minimalInput2025(), OPTIONS);
      expect(report).toBeDefined();
      expect(issues).toEqual([]);
    });

    it('requires 1000@1032 as a yes/no from 2025, and not in 2024', () => {
      const declarations = { fewMembersCompany62A: undefined };
      expect(
        runPipeline(minimalInput2025({ declarations }), OPTIONS).issues.map(issue => [
          issue.ruleId,
          issue.path,
        ]),
      ).toEqual([['field.required', 'declarations.fewMembersCompany62A']]);
      expect(runPipeline(minimalInput({ declarations }), OPTIONS).issues).toEqual([]);
    });

    it('accepts 1000@1103 and the new codes in 2025 and rejects them in 2024', () => {
      const overrides = {
        declarations: { undistributedProfitsSection6Applies: false },
        amounts: { '073': 0, '175': 12 },
      } as const;
      const { report, issues } = runPipeline(minimalInput2025(overrides), OPTIONS);
      expect(issues).toEqual([]);
      const main = report?.records[0];
      expect(main?.values['declarations.undistributedProfitsSection6Applies']).toBe(false);
      expect(main?.codes.get('073')).toBe(0);
      expect(main?.codes.get('175')).toBe(12);

      const in2024 = runPipeline(minimalInput(overrides), OPTIONS);
      expect(in2024.report).toBeUndefined();
      expect(in2024.issues.map(issue => [issue.ruleId, issue.path])).toEqual([
        ['input.shape', 'declarations.undistributedProfitsSection6Applies'],
        ['input.unknownCode', 'amounts["073"]'],
        ['input.unknownCode', 'amounts["175"]'],
      ]);
    });
  });

  describe('shape stage (input.shape)', () => {
    it('stops after the shape stage with only its issues', () => {
      // Two shape defects and a field defect: the field rules must not run.
      const base = minimalInput({ company: { registeredName: '' } });
      const input = { ...base, meta: null, company: { ...base.company, faxx: '1' } };
      expect(runPipeline(input, OPTIONS)).toEqual({
        issues: [
          expect.objectContaining({ ruleId: 'input.shape', severity: 'error', path: 'meta' }),
          expect.objectContaining({ ruleId: 'input.shape', path: 'company.faxx' }),
        ],
      });
    });

    it('stops on unknown and derived code keys, which are not reported again as input.shape', () => {
      // A field defect proves that normalization and the rules do not run.
      const base = minimalInput({ company: { registeredName: '' } });
      const input = { ...base, amounts: { ...base.amounts, '999': 1, '273': 9 } };
      expect(runPipeline(input, OPTIONS)).toEqual({
        issues: [
          expect.objectContaining({ ruleId: 'input.derivedCode', path: 'amounts["273"]' }),
          expect.objectContaining({ ruleId: 'input.unknownCode', path: 'amounts["999"]' }),
        ],
      });
    });

    it('runs after the year stage', () => {
      const input = { ...minimalInput(), taxYear: 2023, faxx: 1 };
      expect(runPipeline(input, OPTIONS).issues.map(issue => issue.ruleId)).toEqual([
        'struct.taxYear.unsupported',
      ]);
    });

    it.each([
      ['null', null],
      ['an array', []],
      ['a string', 'x'],
      ['a number', 42],
      ['an empty object', {}],
      ['an object with only a tax year', { taxYear: 2024 }],
      ['wrongly typed members', { taxYear: 2024, company: [], amounts: 'x', shareholders: [null] }],
    ])('never throws for %s', (_, input) => {
      const result = runPipeline(input, OPTIONS);
      expect(result.report).toBeUndefined();
      expect(result.issues.length).toBeGreaterThan(0);
    });
  });

  it.each([
    [2.5, 'field.integer'],
    [100, 'field.length'],
  ])(
    'reports a bad untransmittedCount %s once, at its input path (not again via code 028)',
    (untransmittedCount, ruleId) => {
      const { issues } = runPipeline(
        minimalInput({ capitalGainsSummary: { untransmittedCount } }),
        OPTIONS,
      );
      expect(
        issues.filter(issue => issue.severity === 'error').map(i => [i.ruleId, i.path]),
      ).toEqual([[ruleId, 'capitalGainsSummary.untransmittedCount']]);
    },
  );

  it('reports code 028 above 99 (appendices + untransmittedCount) once, at untransmittedCount', () => {
    const input = (untransmittedCount: number) =>
      minimalInput({
        capitalGains: section6Appendices(2),
        capitalGainsSummary: { untransmittedCount, reasons: { lossOrNoGain: true } },
      });
    const errors = runPipeline(input(98), OPTIONS).issues.filter(
      issue => issue.severity === 'error',
    );
    expect(errors).toEqual([
      expect.objectContaining({
        ruleId: 'field.length',
        path: 'capitalGainsSummary.untransmittedCount',
        recordType: '1000',
        code: '028',
        value: 100,
        expected: 'at most 99',
      }),
    ]);
    expect(errors[0]?.message).toContain('code 028');
    const fits = runPipeline(input(97), OPTIONS);
    expect(fits.issues.filter(issue => issue.severity === 'error')).toEqual([]);
    expect(fits.report?.records[0]?.codes.get('028')).toBe(99);
  });
});
