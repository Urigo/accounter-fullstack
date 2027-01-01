import { readdirSync } from 'node:fs';
import { generate1214, parse1214, validate1214 } from '../../src/index.js';
import { getLayout } from '../../src/layout/registry.js';
import type { RecordType } from '../../src/layout/types.js';
import type {
  CapitalGainsAppendix,
  Report1214Input,
  SecuritiesAppendix,
} from '../../src/model/input.js';
import { runPipeline } from '../../src/pipeline.js';
import type { Issue } from '../../src/validate/issue.js';
import {
  forcedVirtualCurrencyAppendix,
  improvements,
  minimalInput,
  noWithholding1322Appendix,
  otherTransactionsAppendix,
  reitAppendix,
  section6Appendix,
  securitiesAppendix,
} from '../fixtures/builders.js';
import { goldenText, tamper } from '../fixtures/files.js';

const OPTIONS = { today: () => '2024-06-30' };

/** The [ruleId, path, recordType, recordIndex] of every issue of `input` (errors and warnings). */
function issuesOf(input: Report1214Input) {
  const { errors, warnings } = validate1214(input, OPTIONS);
  return [...errors, ...warnings].map(issue => [
    issue.ruleId,
    issue.path,
    issue.recordType,
    issue.recordIndex,
  ]);
}

const RULE = 'cg.investmentFund.value';

/** The cg.investmentFund.value issues of minimalInput() with `appendices`. */
function fundIssuesOf(appendices: CapitalGainsAppendix[]): Issue[] {
  return runPipeline(minimalInput({ capitalGains: appendices }), OPTIONS).issues.filter(
    issue => issue.ruleId === RULE,
  );
}

describe('cg.investmentFund.value (SPEC §10.6)', () => {
  it('cg.investmentFund.value: 3060 allows only "no" (2) at 30xx@145 (p.43, SPEC §15 A-8)', () => {
    expect(fundIssuesOf([securitiesAppendix({ gainFromInvestmentFund: false })])).toEqual([]);
    expect(fundIssuesOf([securitiesAppendix({ gainFromInvestmentFund: undefined })])).toEqual([]);
    expect(
      fundIssuesOf([reitAppendix(), securitiesAppendix({ gainFromInvestmentFund: true })]),
    ).toEqual([
      expect.objectContaining({
        ruleId: RULE,
        severity: 'error',
        path: 'capitalGains[1].gainFromInvestmentFund',
        recordType: '3060',
        recordIndex: 0,
        field: expect.objectContaining({ position: 145, length: 1 }),
        value: true,
        expected: 'false (2) or absent',
        specRef: { page: 43 },
      }),
    ]);
  });

  it('cg.investmentFund.value: 3064 allows only "yes" (1) at 30xx@145 (p.48)', () => {
    expect(fundIssuesOf([reitAppendix({ gainFromInvestmentFund: true })])).toEqual([]);
    expect(fundIssuesOf([reitAppendix({ gainFromInvestmentFund: undefined })])).toEqual([]);
    expect(fundIssuesOf([reitAppendix({ gainFromInvestmentFund: false })])).toEqual([
      expect.objectContaining({
        ruleId: RULE,
        path: 'capitalGains[0].gainFromInvestmentFund',
        recordType: '3064',
        value: false,
        expected: 'true (1) or absent',
        specRef: { page: 48 },
      }),
    ]);
  });

  it('cg.investmentFund.value: 3065 allows only "no" (2) at 30xx@145 (p.50)', () => {
    expect(fundIssuesOf([noWithholding1322Appendix({ gainFromInvestmentFund: false })])).toEqual(
      [],
    );
    expect(
      fundIssuesOf([noWithholding1322Appendix({ gainFromInvestmentFund: undefined })]),
    ).toEqual([]);
    expect(fundIssuesOf([noWithholding1322Appendix({ gainFromInvestmentFund: true })])).toEqual([
      expect.objectContaining({
        ruleId: RULE,
        path: 'capitalGains[0].gainFromInvestmentFund',
        recordType: '3065',
        value: true,
        expected: 'false (2) or absent',
        specRef: { page: 50 },
      }),
    ]);
  });

  it('cg.investmentFund.value: also in a parsed file', () => {
    // cg-60 writes 3060@145 = 2 ("no"); "yes" is not allowed there.
    const text = goldenText('cg-60');
    const line = text.split('\r\n').findIndex(candidate => candidate.slice(4, 8) === '3060') + 1;
    expect(text.split('\r\n')[line - 1]?.slice(144, 145)).toBe('2');
    expect(
      parse1214(tamper(text, { line, position: 145, value: '1' })).issues.filter(
        issue => issue.ruleId === RULE,
      ),
    ).toEqual([
      expect.objectContaining({ path: 'capitalGains[0].gainFromInvestmentFund', value: true }),
    ]);
  });

  it('cg.investmentFund.value: every golden input complies', async () => {
    const dir = new URL('../fixtures/golden/', import.meta.url);
    const names = readdirSync(dir).filter(file => file.endsWith('.input.ts'));
    expect(names).toContain('cg-60.input.ts');
    for (const name of names) {
      const fixture = (await import(new URL(name, dir).href)) as { input: Report1214Input };
      const { errors, warnings } = validate1214(fixture.input, OPTIONS);
      expect([name, [...errors, ...warnings].filter(issue => issue.ruleId === RULE)]).toEqual([
        name,
        [],
      ]);
    }
  });
});

describe('cg.improvements.code50Amount (SPEC §10.6)', () => {
  it('warns about an improvement without code50Amount, at the improvement', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [
            section6Appendix(),
            otherTransactionsAppendix({
              improvements: [{ date: '2015-01-01' }, improvements(2)[1]!, { date: '2016-01-01' }],
            }),
          ],
        }),
      ),
    ).toEqual([
      ['cg.improvements.expense', 'capitalGains[1].improvements[0].expense', '3077', 0],
      ['cg.improvements.expense', 'capitalGains[1].improvements[2].expense', '3077', 0],
      ['cg.improvements.code50Amount', 'capitalGains[1].improvements[0].code50Amount', '3077', 0],
      ['cg.improvements.code50Amount', 'capitalGains[1].improvements[2].code50Amount', '3077', 0],
    ]);
  });

  it('counts a code50Amount of 0 as absent (code 50x is not zeroAllowed)', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [
            otherTransactionsAppendix({
              improvements: [{ expense: 1, date: '2015-01-01', code50Amount: 0 }],
            }),
          ],
        }),
      ),
    ).toEqual([
      ['cg.improvements.code50Amount', 'capitalGains[0].improvements[0].code50Amount', '3077', 0],
    ]);
  });

  it('warns about a code50Amount with neither expense nor accumulated depreciation', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [
            otherTransactionsAppendix(),
            otherTransactionsAppendix({
              improvements: [
                { date: '2015-01-01', code50Amount: 100 },
                { accumulatedDepreciation: 5, date: '2016-01-01', code50Amount: 100 },
                { expense: 5, date: '2017-01-01', code50Amount: 100 },
              ],
            }),
          ],
        }),
      ),
    ).toEqual([
      ['cg.improvements.expense', 'capitalGains[1].improvements[0].expense', '3077', 1],
      ['cg.improvements.expense', 'capitalGains[1].improvements[1].expense', '3077', 1],
      ['cg.improvements.code50Amount', 'capitalGains[1].improvements[0].code50Amount', '3077', 1],
    ]);
  });

  it('raises nothing for complete improvements or none', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [
            otherTransactionsAppendix({ improvements: improvements(5) }),
            otherTransactionsAppendix({ improvements: undefined }),
            otherTransactionsAppendix({ improvements: [] }),
          ],
        }),
      ),
    ).toEqual([]);
  });
});

describe('cg.improvements.expense (SPEC §10.6, §15 A-32)', () => {
  it('reports an improvement without an expense or with an expense of 0, at its expense', () => {
    const { errors } = validate1214(
      minimalInput({
        capitalGains: [
          otherTransactionsAppendix(),
          otherTransactionsAppendix({
            improvements: [
              improvements(1)[0]!,
              { accumulatedDepreciation: 3000.5, date: '2010-10-10', code50Amount: 2999.5 },
              { expense: 0, date: '2011-01-01', code50Amount: 100 },
            ],
          }),
        ],
      }),
      OPTIONS,
    );
    expect(errors).toEqual([
      expect.objectContaining({
        ruleId: 'cg.improvements.expense',
        severity: 'error',
        message:
          'Improvement 2 has no expense; SHAAM counts an improvement (3077@245) only when it has an expense greater than 0.',
        path: 'capitalGains[1].improvements[1].expense',
        recordType: '3077',
        recordIndex: 1,
        expected: 'an expense greater than 0',
      }),
      expect.objectContaining({
        ruleId: 'cg.improvements.expense',
        message:
          'Improvement 3 has no expense; SHAAM counts an improvement (3077@245) only when it has an expense greater than 0.',
        path: 'capitalGains[1].improvements[2].expense',
      }),
    ]);
  });

  it('reports an accumulated depreciation above the expense, at the depreciation', () => {
    const { errors } = validate1214(
      minimalInput({
        capitalGains: [
          otherTransactionsAppendix({
            improvements: [
              {
                expense: 1000,
                accumulatedDepreciation: 1000.01,
                date: '2015-01-01',
                code50Amount: 1,
              },
            ],
          }),
        ],
      }),
      OPTIONS,
    );
    expect(errors).toEqual([
      expect.objectContaining({
        ruleId: 'cg.improvements.expense',
        severity: 'error',
        message:
          'Improvement 1 has an accumulated depreciation (1000.01) above its expense (1000).',
        path: 'capitalGains[0].improvements[0].accumulatedDepreciation',
        recordType: '3077',
        recordIndex: 0,
        value: 1000.01,
        expected: 'at most 1000',
      }),
    ]);
  });

  it('accepts a depreciation equal to the expense, no depreciation, or no improvements', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [
            otherTransactionsAppendix({
              improvements: [
                { expense: 500, accumulatedDepreciation: 500, date: '2015-01-01', code50Amount: 1 },
                { expense: 0.01, date: '2016-01-01', code50Amount: 0.01 },
                {
                  // Float residue: 14.46 + 49.59 + 35.95 is 100.00000000000001, written as 100.
                  expense: 100,
                  accumulatedDepreciation: 14.46 + 49.59 + 35.95,
                  date: '2017-01-01',
                  code50Amount: 1,
                },
              ],
            }),
            otherTransactionsAppendix({ improvements: undefined }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('is reported on parsed files too', () => {
    // 3077@281–292: the expense of improvement 2 (slot 1), blanked to zeros.
    const { text } = generate1214(
      minimalInput({ capitalGains: [otherTransactionsAppendix()] }),
      OPTIONS,
    );
    const edited = tamper(text, { line: 3, position: 281, value: '0'.repeat(12) });
    expect(
      parse1214(edited).issues.filter(issue => issue.ruleId === 'cg.improvements.expense'),
    ).toEqual([expect.objectContaining({ path: 'capitalGains[0].improvements[1].expense' })]);
  });
});

describe('cg.virtualCurrency.wallet (SPEC §10.6)', () => {
  it('requires a wallet address in a 3077 with code 071 = 1', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [
            otherTransactionsAppendix(),
            otherTransactionsAppendix({ walletAddresses: undefined }),
          ],
        }),
      ),
    ).toEqual([['cg.virtualCurrency.wallet', 'capitalGains[1].walletAddresses', '3077', 1]]);
  });

  it('counts a blank address as no address, and requires the first slot (489, p.57)', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [
            otherTransactionsAppendix({ walletAddresses: [' '] }),
            otherTransactionsAppendix({ walletAddresses: ['', '0x2'] }),
            otherTransactionsAppendix({ walletAddresses: ['0x1', '0x2'] }),
          ],
        }),
      ),
    ).toEqual([
      ['cg.virtualCurrency.wallet', 'capitalGains[0].walletAddresses', '3077', 0],
      ['cg.virtualCurrency.wallet', 'capitalGains[1].walletAddresses', '3077', 1],
    ]);
  });

  it('requires nothing without code 071 or in a 3051 appendix', () => {
    const { walletAddresses: _walletAddresses, ...withoutWallet } = otherTransactionsAppendix({
      amounts: { '071': undefined },
    });
    const { walletAddresses: _forced, ...forcedWithoutWallet } = forcedVirtualCurrencyAppendix();
    expect(issuesOf(minimalInput({ capitalGains: [withoutWallet, forcedWithoutWallet] }))).toEqual(
      [],
    );
  });
});

/**
 * Amounts for every code of `record` (3060 or 3065, which share their 21 codes), 7 each and 0 for
 * the codes in `zero`.
 */
function everyCode(
  record: Extract<RecordType, '3060' | '3065'>,
  zero: readonly string[] = [],
): SecuritiesAppendix['amounts'] {
  return Object.fromEntries(
    getLayout(2024).records[record].codes.map(def => [def.code, zero.includes(def.code) ? 0 : 7]),
  );
}

describe('cg.codePairs.max (SPEC §10.6, §15 A-30)', () => {
  it('reports a 3060 or 3065 appendix with all 21 codes written, at its amounts', () => {
    const { errors } = validate1214(
      minimalInput({
        capitalGains: [
          securitiesAppendix({ amounts: everyCode('3060') }),
          noWithholding1322Appendix({ amounts: everyCode('3065') }),
        ],
      }),
      OPTIONS,
    );
    expect(errors).toEqual([
      expect.objectContaining({
        ruleId: 'cg.codePairs.max',
        severity: 'error',
        path: 'capitalGains[0].amounts',
        recordType: '3060',
        recordIndex: 0,
        value: 21,
        expected: 'at most 20',
      }),
      expect.objectContaining({
        ruleId: 'cg.codePairs.max',
        path: 'capitalGains[1].amounts',
        recordType: '3065',
        value: 21,
      }),
    ]);
  });

  it('counts the codes written: an omitted zero code does not count', () => {
    expect(
      issuesOf(
        minimalInput({
          capitalGains: [securitiesAppendix({ amounts: everyCode('3060', ['099']) })],
        }),
      ),
    ).toEqual([]);
  });

  it('is reported on parsed files too', () => {
    // 20 codes written; append a 21st pair (code 099) after them in the section at 1161.
    const input = minimalInput({
      capitalGains: [securitiesAppendix({ amounts: everyCode('3060', ['099']) })],
    });
    const { text } = generate1214(input, OPTIONS);
    const edited = tamper(text, { line: 3, position: 1161 + 20 * 13, value: '0990000000007' });
    expect(parse1214(edited).issues.filter(issue => issue.ruleId === 'cg.codePairs.max')).toEqual([
      expect.objectContaining({ path: 'capitalGains[0].amounts', value: 21 }),
    ]);
  });
});
